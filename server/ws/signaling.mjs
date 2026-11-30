import crypto from 'node:crypto';
import { roomsRepo } from '../db/rooms.repo.mjs';
import { collabRepo } from '../db/collab.repo.mjs';
import { usersRepo } from '../db/users.repo.mjs';
import { allowWsMessage, clearWsBucket } from '../security/room-guard.mjs';

const liveRooms = new Map();
const PING_FRAME = Buffer.from([0x89, 0x00]);
const MAX_WS_FRAME_BYTES = 64 * 1024; // 64 KB anti-DoS cap

function encodeWsFrame(text, opcode = 0x81) {
  const payload = Buffer.isBuffer(text) ? text : Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function createFrameDecoder(onMessage, onPing, onClose) {
  let buffer = Buffer.alloc(0);
  return (chunk) => {
    buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
    if (buffer.length > MAX_WS_FRAME_BYTES * 2) {
      onClose();
      return;
    }
    while (buffer.length >= 2) {
      const opcode = buffer[0] & 0x0f;
      const isMasked = Boolean(buffer[1] & 0x80);
      let payloadLen = buffer[1] & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (buffer.length < 4) return;
        payloadLen = buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buffer.length < 10) return;
        payloadLen = Number(buffer.readBigUInt64BE(2));
        offset = 10;
      }

      if (payloadLen > MAX_WS_FRAME_BYTES) {
        onClose();
        return;
      }

      const maskLen = isMasked ? 4 : 0;
      const frameEnd = offset + maskLen + payloadLen;
      if (buffer.length < frameEnd) return;

      const payload = Buffer.from(buffer.subarray(offset + maskLen, frameEnd));
      if (isMasked) {
        const mask = buffer.subarray(offset, offset + 4);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      }
      buffer = buffer.subarray(frameEnd);

      if (opcode === 0x8) {
        onClose();
        return;
      }
      if (opcode === 0x9) {
        onPing(payload);
      } else if (opcode === 0x1) {
        onMessage(payload.toString('utf8'));
      }
    }
  };
}

/**
 * Redacts active room details for unapproved waiting-room peers so they cannot inspect DevTools
 */
function buildWaitingSafeRoomView(fullRoom, waitingUserId) {
  if (!fullRoom) return null;
  const stillWaiting = (fullRoom.waiting_list || []).filter((w) => w.key === waitingUserId || w.user_id === waitingUserId);
  const nowApproved = (fullRoom.participants || []).some((p) => p.key === waitingUserId || p.user_id === waitingUserId);
  if (nowApproved) return fullRoom;
  return {
    room_code: fullRoom.room_code,
    title: fullRoom.title,
    host_id: fullRoom.host_id,
    has_passcode: fullRoom.has_passcode,
    is_locked: fullRoom.is_locked,
    require_approval: fullRoom.require_approval,
    status: fullRoom.status,
    elapsed_seconds: 0,
    notes: '',
    participants: [],
    waiting_list: stillWaiting,
  };
}

export function attachWebSocketSignaling(server) {
  const heartbeat = setInterval(() => {
    for (const roomMem of liveRooms.values()) {
      for (const peer of roomMem.peers.values()) {
        peer.rawWrite(PING_FRAME);
      }
    }
  }, 25000);
  heartbeat.unref?.();

  server.on('upgrade', (req, socket) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const match = url.pathname.match(/^\/ws\/([^/]+)$/);
    const key = req.headers['sec-websocket-key'];
    if (!match || !key) {
      socket.destroy();
      return;
    }

    const roomCode = decodeURIComponent(match[1]);
    const token = url.searchParams.get('token') || '';
    const rtk = url.searchParams.get('rtk') || '';
    const authedUser = token ? usersRepo.getUserByToken(token) : null;

    // Require valid authenticated session & room ticket / non-kicked status
    if (!authedUser) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    try {
      roomsRepo.canAccessRoom(roomCode, authedUser.id, rtk);
    } catch {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    socket.setNoDelay(true);
    const accept = crypto
      .createHash('sha1')
      .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
      .digest('base64');

    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );

    const peerId = 'p-' + crypto.randomUUID().slice(0, 8);
    const rawWrite = (buf) => {
      if (!socket.destroyed && socket.writable) socket.write(buf);
    };
    const send = (obj) => rawWrite(encodeWsFrame(JSON.stringify(obj)));

    let roomMem = liveRooms.get(roomCode);
    if (!roomMem) {
      roomMem = { peers: new Map() };
      liveRooms.set(roomCode, roomMem);
    }

    // Isolated broadcast: ONLY approved peers receive room events (chat/wb/signal/polls)
    const broadcastApproved = (obj, exceptId = null) => {
      const frame = encodeWsFrame(JSON.stringify(obj));
      for (const [id, p] of roomMem.peers.entries()) {
        if (id !== exceptId && !p.isWaiting) p.rawWrite(frame);
      }
    };

    // Room sync sends full state to approved peers and redacted state to waiting peers
    const broadcastRoomSync = (fullRoom, exceptId = null) => {
      const fullFrame = encodeWsFrame(JSON.stringify({ type: 'room_sync', room: fullRoom }));
      for (const [id, p] of roomMem.peers.entries()) {
        if (id === exceptId) continue;
        if (!p.isWaiting) {
          p.rawWrite(fullFrame);
        } else {
          const safeView = buildWaitingSafeRoomView(fullRoom, p.info.user_id);
          if ( (fullRoom.participants || []).some((x) => x.key === p.info.user_id) ) {
            p.isWaiting = false;
          }
          p.send({ type: 'room_sync', room: safeView });
        }
      }
    };

    const sendToUser = (targetUserId, obj) => {
      if (!targetUserId) return;
      const frame = encodeWsFrame(JSON.stringify(obj));
      for (const p of roomMem.peers.values()) {
        if (p.info.user_id === targetUserId || p.info.peer_id === targetUserId) {
          p.rawWrite(frame);
        }
      }
    };

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      clearWsBucket(peerId);
      const removed = roomMem.peers.get(peerId);
      if (roomMem.peers.delete(peerId) && removed && !removed.isWaiting) {
        broadcastApproved({ type: 'peer_left', peer_id: peerId, user_id: removed.info.user_id });
      }
      if (roomMem.peers.size === 0) {
        liveRooms.delete(roomCode);
      }
      if (!socket.destroyed) socket.destroy();
    };

    const handleText = (raw) => {
      if (!allowWsMessage(peerId)) return; // Silent O(1) flood drop
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }

      const selfEntry = roomMem.peers.get(peerId);

      switch (msg.type) {
        case 'join': {
          const dbRoom = roomsRepo.ensureRoom(roomCode, authedUser.id, authedUser.full_name);
          const isHost = dbRoom.host_id === authedUser.id;
          // Bind identity strictly to server-verified SQLite user (anti-spoofing)
          const info = {
            peer_id: peerId,
            user_id: authedUser.id,
            name: authedUser.full_name,
            role: isHost ? 'Chủ trì (Host)' : (authedUser.mssv || authedUser.job_title || 'Thành viên'),
            is_host: isHost,
            mic: Boolean(msg.mic_on),
            cam: Boolean(msg.cam_on),
            hand: false,
            color: authedUser.avatar_color || '#2563eb',
            avatarData: authedUser.avatar_data || null,
          };

          let updatedRoom;
          try {
            updatedRoom = roomsRepo.upsertParticipant(roomCode, {
              participant_key: authedUser.id,
              user_id: authedUser.id,
              user_name: authedUser.full_name,
              role_label: info.role,
              is_host: isHost,
              status: (!isHost && dbRoom.require_approval) ? 'waiting' : 'joined',
              mic_on: info.mic,
              cam_on: info.cam,
              avatar_color: info.color,
              avatar_data: info.avatarData,
            });
          } catch {
            cleanup();
            return;
          }

          const isWaiting = updatedRoom.waiting_list.some((w) => w.key === authedUser.id);
          const existingPeers = [];
          for (const p of roomMem.peers.values()) {
            if (!p.isWaiting) existingPeers.push(p.info);
          }
          roomMem.peers.set(peerId, { info, isWaiting, send, rawWrite });

          if (isWaiting) {
            send({ type: 'room_sync', room: buildWaitingSafeRoomView(updatedRoom, authedUser.id) });
            broadcastApproved({ type: 'room_sync', room: updatedRoom }, peerId);
            return;
          }

          send({
            type: 'joined',
            peer_id: peerId,
            is_host: isHost,
            peers: existingPeers,
            strokes: collabRepo.listWhiteboardStrokes(roomCode),
          });
          broadcastApproved({ type: 'peer_joined', peer: info }, peerId);
          broadcastRoomSync(updatedRoom, peerId);
          break;
        }

        case 'rejoin_after_approval': {
          if (!selfEntry) break;
          const curRoom = roomsRepo.getRoom(roomCode);
          const approvedInDb = curRoom?.participants?.some((p) => p.key === authedUser.id);
          if (!approvedInDb) break; // Cannot self-approve without DB approval!

          selfEntry.isWaiting = false;
          const existingPeers = [];
          for (const [id, p] of roomMem.peers.entries()) {
            if (id !== peerId && !p.isWaiting) existingPeers.push(p.info);
          }
          send({
            type: 'joined',
            peer_id: peerId,
            is_host: selfEntry.info.is_host,
            peers: existingPeers,
            strokes: collabRepo.listWhiteboardStrokes(roomCode),
          });
          broadcastApproved({ type: 'peer_joined', peer: selfEntry.info }, peerId);
          break;
        }

        case 'signal': {
          if (!selfEntry || selfEntry.isWaiting) break;
          const target = roomMem.peers.get(msg.target_peer_id);
          if (target && !target.isWaiting) {
            target.send({ type: 'signal', from_peer_id: peerId, from_user_id: authedUser.id, data: msg.data });
          }
          break;
        }

        case 'media_state': {
          if (!selfEntry || selfEntry.isWaiting) break;
          selfEntry.info.mic = Boolean(msg.mic);
          selfEntry.info.cam = Boolean(msg.cam);
          selfEntry.info.hand = Boolean(msg.hand);
          broadcastApproved({
            type: 'media_state',
            peer_id: peerId,
            user_id: authedUser.id,
            mic: selfEntry.info.mic,
            cam: selfEntry.info.cam,
            hand: selfEntry.info.hand,
          }, peerId);
          break;
        }

        case 'room_sync':
          if (!selfEntry || selfEntry.isWaiting) break;
          broadcastRoomSync(roomsRepo.getRoom(roomCode), peerId);
          break;

        case 'chat_broadcast':
          if (!selfEntry || selfEntry.isWaiting) break;
          broadcastApproved({ type: 'chat', message: msg.message }, peerId);
          break;

        case 'reaction':
          if (!selfEntry || selfEntry.isWaiting) break;
          broadcastApproved({
            type: 'reaction',
            emoji: String(msg.emoji || '').slice(0, 8),
            label: String(msg.label || '').slice(0, 30),
            sender_name: authedUser.full_name,
          }, peerId);
          break;

        case 'whiteboard_draw':
          if (!selfEntry || selfEntry.isWaiting) break;
          if (Array.isArray(msg.strokes)) {
            const safeStrokes = msg.strokes.slice(0, 200);
            collabRepo.addWhiteboardStrokes(roomCode, safeStrokes);
            broadcastApproved({ type: 'whiteboard_draw', strokes: safeStrokes }, peerId);
          } else if (msg.stroke) {
            collabRepo.addWhiteboardStroke(roomCode, msg.stroke);
            broadcastApproved({ type: 'whiteboard_draw', stroke: msg.stroke }, peerId);
          }
          break;

        case 'whiteboard_clear':
          if (!selfEntry || selfEntry.isWaiting) break;
          collabRepo.clearWhiteboard(roomCode);
          broadcastApproved({ type: 'whiteboard_clear' }, peerId);
          break;

        case 'poll_updated':
          if (!selfEntry || selfEntry.isWaiting) break;
          broadcastApproved({ type: 'poll_updated' }, peerId);
          break;

        case 'host_action': {
          // Strict Server-Side Host RBAC check
          if (!roomsRepo.isRoomHost(roomCode, authedUser.id)) break;

          if (msg.action === 'end_meeting') {
            for (const [id, p] of roomMem.peers.entries()) {
              if (id !== peerId) p.send({ type: 'meeting_ended' });
            }
          } else if (msg.action === 'mute' && msg.target_key) {
            sendToUser(msg.target_key, { type: 'force_muted' });
            broadcastRoomSync(roomsRepo.getRoom(roomCode), peerId);
          } else if (msg.action === 'mute_all') {
            broadcastApproved({ type: 'force_muted' }, peerId);
            broadcastRoomSync(roomsRepo.getRoom(roomCode), peerId);
          } else if (msg.action === 'kick' && msg.target_key) {
            sendToUser(msg.target_key, { type: 'kicked' });
            broadcastRoomSync(roomsRepo.getRoom(roomCode), peerId);
          } else {
            broadcastRoomSync(roomsRepo.getRoom(roomCode), peerId);
          }
          break;
        }
      }
    };

    const decode = createFrameDecoder(
      handleText,
      (pingPayload) => rawWrite(encodeWsFrame(pingPayload, 0x8a)),
      cleanup,
    );
    socket.on('data', decode);
    socket.on('close', cleanup);
    socket.on('error', cleanup);
  });
}
