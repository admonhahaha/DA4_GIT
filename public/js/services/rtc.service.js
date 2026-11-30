// =====================================================================
// WEBSOCKET SIGNALING & WEBRTC P2P MESH SERVICE (AUTO-RECONNECT)
// =====================================================================

import { getActiveToken, state, toast } from '../state.js';

let iceConfig = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};

let iceLoaded = false;
async function ensureIceConfig() {
  if (iceLoaded || !location.host) return;
  iceLoaded = true;
  try {
    const res = await fetch('/api/rtc-config');
    if (res.ok) {
      const cfg = await res.json();
      if (Array.isArray(cfg?.iceServers) && cfg.iceServers.length) {
        iceConfig = { iceServers: cfg.iceServers };
      }
    }
  } catch {}
}

let ws = null;
let activeRoomCode = '';
let manualClose = false;
let reconnectTimer = 0;
const peerConnections = new Map();
let handlers = {};

function activeOutgoingVideoTrack() {
  return state.screenStream?.getVideoTracks?.()[0] || (state.camEnabled ? state.videoTrack : null);
}

export const rtcService = {
  setHandlers(h) {
    handlers = h;
  },

  connectRoom(roomCode) {
    this.disconnect();
    if (!location.host || !roomCode) return;
    manualClose = false;
    activeRoomCode = roomCode;
    ensureIceConfig();
    this.openSocket(roomCode);
  },

  openSocket(roomCode) {
    clearTimeout(reconnectTimer);
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const tok = encodeURIComponent(getActiveToken());
    const rtk = encodeURIComponent(state.roomTickets[roomCode] || '');
    const sock = new WebSocket(`${proto}//${location.host}/ws/${encodeURIComponent(roomCode)}?token=${tok}&rtk=${rtk}`);
    ws = sock;

    sock.onopen = () => {
      const u = state.currentUser;
      this.send({
        type: 'join',
        user_id: u.id,
        name: u.full_name,
        role: u.mssv || u.job_title || 'Thành viên',
        mic_on: state.micEnabled,
        cam_on: state.camEnabled,
        color: u.avatar_color,
        avatar_data: u.avatar_data,
      });
    };

    sock.onclose = () => {
      if (ws === sock) ws = null;
      if (!manualClose && state.currentView === 'room' && activeRoomCode === roomCode) {
        reconnectTimer = setTimeout(() => this.openSocket(roomCode), 1800);
      }
    };

    sock.onmessage = async (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }

      switch (msg.type) {
        case 'joined': {
          for (const p of msg.peers || []) {
            if (p.user_id) state.peerUserMap[p.peer_id] = p.user_id;
            await this.initiateOffer(p.peer_id, p.user_id);
          }
          if (msg.strokes?.length) handlers.onWhiteboardSync?.(msg.strokes);
          handlers.onRoomUpdated?.();
          break;
        }

        case 'peer_joined': {
          const p = msg.peer;
          if (p.user_id) state.peerUserMap[p.peer_id] = p.user_id;
          this.ensurePeerConnection(p.peer_id, p.user_id);
          toast(`${p.name} đã kết nối trực tiếp`);
          handlers.onRoomUpdated?.();
          break;
        }

        case 'peer_left': {
          const uid = msg.user_id || state.peerUserMap[msg.peer_id];
          peerConnections.get(msg.peer_id)?.close();
          peerConnections.delete(msg.peer_id);
          delete state.remoteStreams[msg.peer_id];
          if (uid) delete state.remoteStreams[uid];
          delete state.peerUserMap[msg.peer_id];
          handlers.onRoomUpdated?.();
          break;
        }

        case 'signal': {
          if (msg.from_user_id) state.peerUserMap[msg.from_peer_id] = msg.from_user_id;
          const pc = this.ensurePeerConnection(msg.from_peer_id, msg.from_user_id);
          try {
            if (msg.data?.sdp) {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.data.sdp));
              if (msg.data.sdp.type === 'offer') {
                const ans = await pc.createAnswer();
                await pc.setLocalDescription(ans);
                this.send({ type: 'signal', target_peer_id: msg.from_peer_id, data: { sdp: pc.localDescription } });
              }
            } else if (msg.data?.candidate) {
              await pc.addIceCandidate(new RTCIceCandidate(msg.data.candidate));
            }
          } catch {}
          break;
        }

        case 'room_sync':
          handlers.onDbRoomSync?.(msg.room);
          break;

        case 'chat':
          handlers.onNewChat?.(msg.message);
          break;

        case 'media_state': {
          const m = state.members.find((x) => x.dbKey === msg.user_id || x.id === msg.peer_id);
          if (m) {
            m.mic = msg.mic;
            m.cam = msg.cam;
            m.hand = msg.hand;
            handlers.onRoomUpdated?.();
          }
          break;
        }

        case 'reaction':
          handlers.onReaction?.(msg.emoji, msg.label, msg.sender_name);
          break;

        case 'whiteboard_draw':
          if (Array.isArray(msg.strokes)) handlers.onWhiteboardBatch?.(msg.strokes);
          else if (msg.stroke) handlers.onWhiteboardStroke?.(msg.stroke);
          break;

        case 'whiteboard_clear':
          handlers.onWhiteboardClear?.();
          break;

        case 'poll_updated':
          handlers.onPollsUpdated?.();
          break;

        case 'force_muted':
          handlers.onForceMuted?.();
          break;

        case 'kicked':
          toast('Bạn đã được Chủ trì mời rời khỏi phòng họp.');
          handlers.onForceLeave?.();
          break;

        case 'meeting_ended':
          toast('Chủ trì đã kết thúc phiên họp.');
          handlers.onForceLeave?.();
          break;
      }
    };
  },

  ensurePeerConnection(peerId, userId = '') {
    if (peerConnections.has(peerId)) return peerConnections.get(peerId);
    const pc = new RTCPeerConnection(iceConfig);
    peerConnections.set(peerId, pc);

    const vTrack = activeOutgoingVideoTrack();
    const localTracks = [state.audioTrack, vTrack].filter(Boolean);
    if (localTracks.length) {
      const stream = new MediaStream(localTracks);
      localTracks.forEach((t) => pc.addTrack(t, stream));
    }

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        this.send({ type: 'signal', target_peer_id: peerId, data: { candidate: e.candidate } });
      }
    };

    pc.ontrack = (e) => {
      const stream = e.streams?.[0];
      if (stream) {
        state.remoteStreams[peerId] = stream;
        const mappedUid = userId || state.peerUserMap[peerId];
        if (mappedUid) state.remoteStreams[mappedUid] = stream;
        handlers.onRoomUpdated?.();
      }
    };

    return pc;
  },

  async initiateOffer(peerId, userId = '') {
    const pc = this.ensurePeerConnection(peerId, userId);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    this.send({ type: 'signal', target_peer_id: peerId, data: { sdp: pc.localDescription } });
  },

  syncLocalTracks() {
    const vTrack = activeOutgoingVideoTrack();
    for (const [peerId, pc] of peerConnections.entries()) {
      const senders = pc.getSenders();
      const vSender = senders.find((s) => s.track?.kind === 'video');
      if (vTrack) {
        if (vSender) vSender.replaceTrack(vTrack).catch(() => {});
        else {
          pc.addTrack(vTrack, new MediaStream([vTrack]));
          this.initiateOffer(peerId).catch(() => {});
        }
      } else if (vSender) {
        vSender.replaceTrack(null).catch(() => {});
      }

      if (state.audioTrack) {
        const aSender = senders.find((s) => s.track?.kind === 'audio');
        if (aSender) aSender.replaceTrack(state.audioTrack).catch(() => {});
        else {
          pc.addTrack(state.audioTrack, new MediaStream([state.audioTrack]));
          this.initiateOffer(peerId).catch(() => {});
        }
      }
    }
  },

  send(payload) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  },

  disconnect() {
    manualClose = true;
    activeRoomCode = '';
    clearTimeout(reconnectTimer);
    if (ws) {
      ws.close();
      ws = null;
    }
    peerConnections.forEach((pc) => pc.close());
    peerConnections.clear();
    state.remoteStreams = {};
    state.peerUserMap = {};
  },
};
