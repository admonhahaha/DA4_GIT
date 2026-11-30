import crypto from 'node:crypto';
import { checkpointDb, inTransaction, stmt } from './connection.mjs';
import {
  checkPasscodeRateLimit,
  generateSecureRoomCode,
  hashRoomPasscode,
  issueRoomTicket,
  recordPasscodeResult,
  verifyHashedPasscode,
  verifyRoomTicket,
} from '../security/room-guard.mjs';

function mapParticipant(p) {
  return {
    key: p.participant_key,
    user_id: p.user_id,
    name: p.user_name,
    role: p.is_host ? 'Chủ trì (Host)' : (p.role_label || 'Thành viên'),
    isHost: Boolean(p.is_host),
    status: p.status,
    mic: Boolean(p.mic_on),
    cam: Boolean(p.cam_on),
    hand: Boolean(p.hand_raised),
    color: p.avatar_color || '#2563eb',
    avatarData: p.avatar_data || null,
  };
}

export const roomsRepo = {
  createRoom({ title, host_id, host_name, passcode = null, require_approval = true, avatar_color = '#2563eb', avatar_data = null }) {
    const room_code = generateSecureRoomCode();
    const now = new Date().toISOString();
    const cleanTitle = (title || '').trim() || 'Cuộc họp trực tuyến mới';
    const hashedPass = hashRoomPasscode(room_code, passcode);

    inTransaction(() => {
      stmt(`
        INSERT INTO rooms (room_code, title, host_id, host_name, passcode, is_locked, require_approval, status, started_at, elapsed_seconds, duration_minutes, notes)
        VALUES (?, ?, ?, ?, ?, 0, ?, 'active', ?, 0, 1, '')
      `).run(room_code, cleanTitle, host_id, host_name, hashedPass, require_approval ? 1 : 0, now);

      stmt(`
        INSERT INTO room_participants
        (room_code, participant_key, user_id, user_name, role_label, is_host, status, mic_on, cam_on, hand_raised, avatar_color, avatar_data, joined_at)
        VALUES (?, ?, ?, ?, 'Chủ trì (Host)', 1, 'joined', 0, 0, 0, ?, ?, ?)
      `).run(room_code, host_id, host_id, host_name, avatar_color, avatar_data, now);
    });
    checkpointDb();
    return {
      ...this.getRoom(room_code),
      room_ticket: issueRoomTicket(room_code, host_id),
    };
  },

  ensureRoom(room_code, host_id = 'u-doanh', host_name = 'Chủ trì') {
    const existing = this.getRoom(room_code);
    if (existing) return existing;
    stmt(`
      INSERT OR IGNORE INTO rooms (room_code, title, host_id, host_name, is_locked, require_approval, status, started_at, elapsed_seconds, duration_minutes, notes)
      VALUES (?, ?, ?, ?, 0, 1, 'active', ?, 0, 1, '')
    `).run(room_code, `Phòng họp ${room_code}`, host_id, host_name, new Date().toISOString());
    checkpointDb();
    return this.getRoom(room_code);
  },

  isRoomHost(room_code, user_id) {
    if (!room_code || !user_id) return false;
    const r = stmt('SELECT host_id FROM rooms WHERE room_code = ?').get(room_code);
    return Boolean(r && r.host_id === user_id);
  },

  isParticipantKicked(room_code, user_id) {
    if (!room_code || !user_id) return false;
    const k = stmt("SELECT 1 FROM room_participants WHERE room_code = ? AND (participant_key = ? OR user_id = ?) AND status = 'kicked'").get(room_code, user_id, user_id);
    return Boolean(k);
  },

  canAccessRoom(room_code, user_id = '', roomTicket = '') {
    if (user_id && this.isParticipantKicked(room_code, user_id)) {
      throw new Error('Bạn đã bị Chủ trì mời ra khỏi phòng họp này.');
    }
    const r = stmt('SELECT host_id, passcode, status FROM rooms WHERE room_code = ?').get(room_code);
    if (!r) return true;
    if (r.host_id === user_id) return true;
    if (r.passcode) {
      if (verifyRoomTicket(roomTicket, room_code, user_id)) return true;
      const member = user_id
        ? stmt("SELECT 1 FROM room_participants WHERE room_code = ? AND user_id = ? AND status IN ('joined', 'waiting')").get(room_code, user_id)
        : null;
      if (!member) {
        throw new Error('Phòng họp được bảo vệ bằng mật khẩu — yêu cầu xác thực vé truy cập.');
      }
    }
    return true;
  },

  verifyPasscode(room_code, passcode, user_id = '', clientKey = '') {
    if (user_id && this.isParticipantKicked(room_code, user_id)) {
      throw new Error('Bạn đã bị Chủ trì mời ra và không thể tham gia lại phòng họp này.');
    }
    const r = stmt('SELECT host_id, passcode, is_locked, status FROM rooms WHERE room_code = ?').get(room_code);
    if (!r) return { ok: true, room_ticket: issueRoomTicket(room_code, user_id || 'guest') };
    if (r.status === 'ended') {
      throw new Error('Phiên họp này đã kết thúc. Vui lòng tạo hoặc tham gia phòng họp mới.');
    }
    if (r.host_id === user_id) {
      return { ok: true, room_ticket: issueRoomTicket(room_code, user_id) };
    }
    if (r.is_locked) throw new Error('Phòng họp hiện đang khóa bởi Chủ trì.');

    if (r.passcode) {
      const rateId = `${clientKey || 'local'}:${user_id}:${room_code}`;
      checkPasscodeRateLimit(rateId);
      const valid = verifyHashedPasscode(room_code, r.passcode, passcode);
      recordPasscodeResult(rateId, valid);
      if (!valid) {
        throw new Error('Mật khẩu phòng họp không chính xác.');
      }
    }
    return { ok: true, room_ticket: issueRoomTicket(room_code, user_id || 'guest') };
  },

  getRoom(room_code) {
    const r = stmt('SELECT * FROM rooms WHERE room_code = ?').get(room_code);
    if (!r) return null;
    const rows = stmt('SELECT * FROM room_participants WHERE room_code = ? ORDER BY is_host DESC, id ASC').all(room_code);
    const joined = [];
    const waiting = [];
    for (const p of rows) {
      if (p.status === 'joined') joined.push(mapParticipant(p));
      else if (p.status === 'waiting') waiting.push(mapParticipant(p));
    }

    return {
      room_code: r.room_code,
      title: r.title,
      host_id: r.host_id,
      host_name: r.host_name,
      has_passcode: Boolean(r.passcode),
      is_locked: Boolean(r.is_locked),
      require_approval: Boolean(r.require_approval),
      status: r.status,
      started_at: r.started_at,
      ended_at: r.ended_at,
      elapsed_seconds: r.elapsed_seconds || 0,
      duration_minutes: r.duration_minutes || 1,
      notes: r.notes || '',
      participants: joined,
      waiting_list: waiting,
    };
  },

  deleteRoom(room_code) {
    stmt('DELETE FROM rooms WHERE room_code = ?').run(room_code);
    checkpointDb();
    return true;
  },

  upsertParticipant(room_code, {
    participant_key,
    user_id = 'guest',
    user_name = 'Khách mời',
    role_label = 'Thành viên',
    is_host = false,
    status = 'joined',
    mic_on = false,
    cam_on = false,
    hand_raised = false,
    avatar_color = '#64748b',
    avatar_data = null,
  }) {
    const key = participant_key || user_id || ('g-' + crypto.randomUUID().slice(0, 8));
    const existing = stmt('SELECT * FROM room_participants WHERE room_code = ? AND participant_key = ?').get(room_code, key);
    if (existing) {
      if (existing.status === 'kicked' && !is_host) {
        throw new Error('Bạn đã bị mời ra khỏi phòng họp này.');
      }
      const finalStatus = (existing.status === 'joined' && status === 'waiting') ? 'joined' : (status || existing.status);
      stmt(`
        UPDATE room_participants
        SET user_name = ?, status = ?, mic_on = ?, cam_on = ?, hand_raised = ?, avatar_color = ?, avatar_data = ?
        WHERE room_code = ? AND participant_key = ?
      `).run(
        user_name || existing.user_name,
        finalStatus,
        mic_on ? 1 : 0,
        cam_on ? 1 : 0,
        hand_raised ? 1 : 0,
        avatar_color || existing.avatar_color,
        avatar_data !== undefined ? avatar_data : existing.avatar_data,
        room_code,
        key,
      );
    } else {
      stmt(`
        INSERT INTO room_participants
        (room_code, participant_key, user_id, user_name, role_label, is_host, status, mic_on, cam_on, hand_raised, avatar_color, avatar_data, joined_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(room_code, key, user_id, user_name, role_label, is_host ? 1 : 0, status, mic_on ? 1 : 0, cam_on ? 1 : 0, hand_raised ? 1 : 0, avatar_color, avatar_data, new Date().toISOString());
    }
    checkpointDb();
    return this.getRoom(room_code);
  },

  updateParticipantAction(room_code, { action, target_key, mic_on, cam_on, hand_raised }) {
    inTransaction(() => {
      switch (action) {
        case 'media':
          stmt('UPDATE room_participants SET mic_on = ?, cam_on = ?, hand_raised = ? WHERE room_code = ? AND participant_key = ?')
            .run(mic_on ? 1 : 0, cam_on ? 1 : 0, hand_raised ? 1 : 0, room_code, target_key);
          break;
        case 'mute':
          stmt('UPDATE room_participants SET mic_on = 0 WHERE room_code = ? AND participant_key = ?')
            .run(room_code, target_key);
          break;
        case 'mute_all':
          stmt('UPDATE room_participants SET mic_on = 0 WHERE room_code = ? AND participant_key != ?')
            .run(room_code, target_key || '');
          break;
        case 'promote_host': {
          stmt("UPDATE room_participants SET is_host = 0, role_label = CASE WHEN role_label = 'Chủ trì (Host)' THEN 'Thành viên' ELSE role_label END WHERE room_code = ?").run(room_code);
          stmt("UPDATE room_participants SET is_host = 1, role_label = 'Chủ trì (Host)' WHERE room_code = ? AND participant_key = ?").run(room_code, target_key);
          const promoted = stmt('SELECT user_id, user_name FROM room_participants WHERE room_code = ? AND participant_key = ?').get(room_code, target_key);
          if (promoted) {
            stmt('UPDATE rooms SET host_id = ?, host_name = ? WHERE room_code = ?').run(promoted.user_id, promoted.user_name, room_code);
          }
          break;
        }
        case 'kick':
          stmt("UPDATE room_participants SET status = 'kicked', left_at = ? WHERE room_code = ? AND participant_key = ?")
            .run(new Date().toISOString(), room_code, target_key);
          break;
        case 'leave':
          stmt("UPDATE room_participants SET status = 'left', left_at = ? WHERE room_code = ? AND participant_key = ?")
            .run(new Date().toISOString(), room_code, target_key);
          break;
        case 'approve':
          stmt("UPDATE room_participants SET status = 'joined' WHERE room_code = ? AND participant_key = ?")
            .run(room_code, target_key);
          break;
        case 'reject':
          stmt('DELETE FROM room_participants WHERE room_code = ? AND participant_key = ?')
            .run(room_code, target_key);
          break;
        case 'approve_all':
          stmt("UPDATE room_participants SET status = 'joined' WHERE room_code = ? AND status = 'waiting'")
            .run(room_code);
          break;
      }
    });
    checkpointDb();
    return this.getRoom(room_code);
  },

  updateSettings(room_code, { title, is_locked, require_approval, elapsed_seconds }) {
    const r = stmt('SELECT title, is_locked, require_approval, elapsed_seconds, duration_minutes FROM rooms WHERE room_code = ?').get(room_code);
    if (!r) return null;
    const sec = elapsed_seconds !== undefined ? Math.max(r.elapsed_seconds || 0, Number(elapsed_seconds)) : (r.elapsed_seconds || 0);
    const mins = Math.max(r.duration_minutes || 1, Math.ceil(sec / 60));
    const nextTitle = title && title.trim() ? title.trim() : r.title;
    stmt(`
      UPDATE rooms SET title = ?, is_locked = ?, require_approval = ?, elapsed_seconds = ?, duration_minutes = ? WHERE room_code = ?
    `).run(
      nextTitle,
      is_locked !== undefined ? (is_locked ? 1 : 0) : r.is_locked,
      require_approval !== undefined ? (require_approval ? 1 : 0) : r.require_approval,
      sec,
      mins,
      room_code,
    );
    checkpointDb();
    return this.getRoom(room_code);
  },

  saveNotes(room_code, notes) {
    stmt('UPDATE rooms SET notes = ? WHERE room_code = ?').run(notes ?? '', room_code);
    checkpointDb();
    return { room_code, notes };
  },

  finishRoom(room_code, elapsedSeconds = 60) {
    const r = stmt('SELECT elapsed_seconds FROM rooms WHERE room_code = ?').get(room_code);
    if (!r) return null;
    const sec = Math.max(r.elapsed_seconds || 0, Number(elapsedSeconds || 60));
    const mins = Math.max(1, Math.ceil(sec / 60));
    stmt(`
      UPDATE rooms SET status = 'ended', ended_at = ?, elapsed_seconds = ?, duration_minutes = ? WHERE room_code = ?
    `).run(new Date().toISOString(), sec, mins, room_code);
    checkpointDb();
    return this.getRoom(room_code);
  },

  getHistorySummary() {
    const rooms = stmt(`
      SELECT r.*,
        (SELECT COUNT(*) FROM messages m WHERE m.room_code = r.room_code) AS message_count
      FROM rooms r
      ORDER BY r.started_at DESC
    `).all();

    const allParts = stmt("SELECT room_code, user_name FROM room_participants WHERE status != 'waiting' ORDER BY id ASC").all();
    const partMap = new Map();
    for (const p of allParts) {
      let arr = partMap.get(p.room_code);
      if (!arr) { arr = []; partMap.set(p.room_code, arr); }
      arr.push(p.user_name);
    }

    let total_minutes = 0;
    let total_members = 0;
    const items = rooms.map((r) => {
      const members = partMap.get(r.room_code) || [];
      const member_count = Math.max(1, members.length);
      total_minutes += r.duration_minutes || 0;
      total_members += member_count;
      return {
        room_code: r.room_code,
        title: r.title,
        host_name: r.host_name,
        started_at: r.started_at,
        ended_at: r.ended_at,
        duration_minutes: r.duration_minutes,
        member_count,
        members,
        message_count: r.message_count || 0,
        notes: r.notes || '',
        raw_status: r.status,
        status: r.status === 'active' ? 'Đang diễn ra' : 'Đã kết thúc',
      };
    });

    const total_meetings = items.length;
    const avg_participants = total_meetings > 0 ? Math.round(total_members / total_meetings) : 0;
    return { total_meetings, total_minutes, avg_participants, items };
  },
};
