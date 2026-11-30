import crypto from 'node:crypto';
import { checkpointDb, inTransaction, stmt } from './connection.mjs';
import { generateSecureRoomCode } from '../security/room-guard.mjs';

export const collabRepo = {
  listSchedules() {
    return stmt('SELECT * FROM schedules ORDER BY meeting_date ASC, meeting_time ASC').all();
  },

  createSchedule({ title, host_id, meeting_date, meeting_time, guest_emails = '' }) {
    const id = 'sc-' + crypto.randomUUID().slice(0, 8);
    const room_code = generateSecureRoomCode();
    stmt(`
      INSERT INTO schedules (id, room_code, title, host_id, meeting_date, meeting_time, guest_emails, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, room_code, title.trim(), host_id || 'u-doanh', meeting_date, meeting_time, guest_emails.trim(), new Date().toISOString());
    checkpointDb();
    return stmt('SELECT * FROM schedules WHERE id = ?').get(id);
  },

  deleteSchedule(id) {
    stmt('DELETE FROM schedules WHERE id = ?').run(id);
    checkpointDb();
    return true;
  },

  listMessages(room_code) {
    return stmt('SELECT * FROM messages WHERE room_code = ? ORDER BY created_at ASC').all(room_code);
  },

  addMessage({ room_code, sender_id, sender_name, content }) {
    const id = 'msg-' + crypto.randomUUID().slice(0, 8);
    const nowObj = new Date();
    const sent_time = String(nowObj.getHours()).padStart(2, '0') + ':' + String(nowObj.getMinutes()).padStart(2, '0');
    const cleanContent = content.trim();
    stmt(`
      INSERT INTO messages (id, room_code, sender_id, sender_name, content, sent_time, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, room_code, sender_id, sender_name, cleanContent, sent_time, nowObj.toISOString());
    checkpointDb();
    return { id, room_code, sender_id, sender_name, content: cleanContent, sent_time };
  },

  listPolls(room_code, user_id = '') {
    const polls = stmt('SELECT * FROM polls WHERE room_code = ? ORDER BY created_at DESC').all(room_code);
    if (!polls.length) return [];

    const optsRows = stmt(`
      SELECT o.id, o.poll_id, o.option_text, o.votes
      FROM poll_options o
      JOIN polls p ON p.id = o.poll_id
      WHERE p.room_code = ?
      ORDER BY o.id ASC
    `).all(room_code);

    const optMap = new Map();
    for (const o of optsRows) {
      let arr = optMap.get(o.poll_id);
      if (!arr) { arr = []; optMap.set(o.poll_id, arr); }
      arr.push({ id: o.id, option_text: o.option_text, votes: o.votes });
    }

    const voteMap = new Map();
    if (user_id) {
      const votes = stmt(`
        SELECT v.poll_id, v.option_id
        FROM poll_votes v
        JOIN polls p ON p.id = v.poll_id
        WHERE p.room_code = ? AND v.user_id = ?
      `).all(room_code, user_id);
      for (const v of votes) voteMap.set(v.poll_id, v.option_id);
    }

    return polls.map((p) => ({
      id: p.id,
      room_code: p.room_code,
      question: p.question,
      created_by: p.created_by,
      voted_option_id: voteMap.get(p.id) ?? null,
      options: optMap.get(p.id) || [],
    }));
  },

  createPoll({ room_code, question, created_by, user_id = '', options = [] }) {
    const id = 'poll-' + crypto.randomUUID().slice(0, 8);
    inTransaction(() => {
      stmt('INSERT INTO polls (id, room_code, question, created_by, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, room_code, question.trim(), created_by || 'Chủ trì', new Date().toISOString());
      const insOpt = stmt('INSERT INTO poll_options (poll_id, option_text, votes) VALUES (?, ?, 0)');
      for (const txt of options) {
        if (txt && String(txt).trim()) insOpt.run(id, String(txt).trim());
      }
    });
    checkpointDb();
    return this.listPolls(room_code, user_id);
  },

  deletePoll(poll_id, room_code, user_id = '') {
    stmt('DELETE FROM polls WHERE id = ?').run(poll_id);
    checkpointDb();
    return this.listPolls(room_code, user_id);
  },

  votePoll({ poll_id, option_id, user_id, room_code }) {
    const uid = user_id || 'guest';
    inTransaction(() => {
      const prev = stmt('SELECT option_id FROM poll_votes WHERE poll_id = ? AND user_id = ?').get(poll_id, uid);
      if (prev && prev.option_id === option_id) return;
      if (prev) {
        stmt('UPDATE poll_options SET votes = MAX(0, votes - 1) WHERE id = ?').run(prev.option_id);
      }
      stmt('UPDATE poll_options SET votes = votes + 1 WHERE id = ?').run(option_id);
      stmt('INSERT OR REPLACE INTO poll_votes (poll_id, user_id, option_id, voted_at) VALUES (?, ?, ?, ?)')
        .run(poll_id, uid, option_id, new Date().toISOString());
    });
    checkpointDb();
    return this.listPolls(room_code, uid);
  },

  listWhiteboardStrokes(room_code) {
    return stmt('SELECT x0, y0, x1, y1, color, width FROM whiteboard_strokes WHERE room_code = ? ORDER BY id ASC').all(room_code);
  },

  addWhiteboardStroke(room_code, stroke) {
    if (!stroke) return;
    stmt(`
      INSERT INTO whiteboard_strokes (room_code, x0, y0, x1, y1, color, width, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(room_code, stroke.x0, stroke.y0, stroke.x1, stroke.y1, stroke.color || '#2563eb', stroke.width || 3, new Date().toISOString());
    checkpointDb();
  },

  addWhiteboardStrokes(room_code, strokes) {
    if (!Array.isArray(strokes) || !strokes.length) return;
    const now = new Date().toISOString();
    const ins = stmt(`
      INSERT INTO whiteboard_strokes (room_code, x0, y0, x1, y1, color, width, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    inTransaction(() => {
      for (const s of strokes) {
        ins.run(room_code, s.x0, s.y0, s.x1, s.y1, s.color || '#2563eb', s.width || 3, now);
      }
    });
    checkpointDb();
  },

  clearWhiteboard(room_code) {
    stmt('DELETE FROM whiteboard_strokes WHERE room_code = ?').run(room_code);
    checkpointDb();
  },
};
