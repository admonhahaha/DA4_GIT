import crypto from 'node:crypto';
import { checkpointDb, hashPassword, stmt } from './connection.mjs';

function mapPublicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    full_name: row.full_name,
    email: row.email,
    mssv: row.mssv || '',
    department: row.department || '',
    job_title: row.job_title || 'Thành viên',
    avatar_color: row.avatar_color || '#2563eb',
    avatar_data: row.avatar_data || null,
    presence_status: row.presence_status || 'online',
    two_fa: Boolean(row.two_fa),
    theme_mode: row.theme_mode || 'auto',
    noise_suppression: row.noise_suppression !== 0,
    mirror_cam: row.mirror_cam !== 0,
    camera_effect: row.camera_effect || 'fx-none',
    video_quality: row.video_quality || 720,
  };
}

export const usersRepo = {
  register({ full_name, email, password, mssv = '', department = '' }, deviceInfo = 'Trình duyệt Web') {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !password || password.length < 4) {
      throw new Error('Email không hợp lệ hoặc mật khẩu ngắn hơn 4 ký tự.');
    }
    if (stmt('SELECT id FROM users WHERE email = ?').get(cleanEmail)) {
      throw new Error('Email này đã tồn tại trong cơ sở dữ liệu.');
    }

    const id = 'u-' + crypto.randomUUID().slice(0, 8);
    const now = new Date().toISOString();
    stmt(`
      INSERT INTO users (id, full_name, email, password_hash, mssv, department, job_title, avatar_color, presence_status, two_fa, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'Thành viên', '#2563eb', 'online', 0, ?)
    `).run(id, (full_name || '').trim() || 'Thành viên mới', cleanEmail, hashPassword(password), mssv.trim(), department.trim(), now);

    const session = this.createSession(id, deviceInfo);
    checkpointDb();
    return { token: session.token, sessionId: session.id, user: this.getById(id) };
  },

  login({ email, password }, deviceInfo = 'Trình duyệt Web') {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const row = stmt('SELECT * FROM users WHERE email = ?').get(cleanEmail);
    if (!row || row.password_hash !== hashPassword(String(password || ''))) {
      throw new Error('Email hoặc mật khẩu không chính xác.');
    }
    const session = this.createSession(row.id, deviceInfo);
    checkpointDb();
    return { token: session.token, sessionId: session.id, user: mapPublicUser(row) };
  },

  getUserByToken(token) {
    if (!token) return null;
    const row = stmt(`
      SELECT u.* FROM user_sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token = ?
    `).get(token);
    return mapPublicUser(row);
  },

  logoutByToken(token) {
    if (token) {
      stmt('DELETE FROM user_sessions WHERE token = ?').run(token);
      checkpointDb();
    }
    return true;
  },

  createSession(userId, deviceInfo) {
    const id = 'ses-' + crypto.randomUUID().slice(0, 8);
    const token = 'tok-' + crypto.randomUUID();
    stmt(`
      INSERT INTO user_sessions (id, user_id, token, device_info, ip_location, created_at)
      VALUES (?, ?, ?, ?, 'Localhost • Việt Nam', ?)
    `).run(id, userId, token, deviceInfo, new Date().toISOString());
    return { id, token };
  },

  getById(userId) {
    return mapPublicUser(stmt('SELECT * FROM users WHERE id = ?').get(userId));
  },

  updateProfile(userId, payload) {
    const cur = stmt('SELECT * FROM users WHERE id = ?').get(userId);
    if (!cur) throw new Error('Không tìm thấy người dùng.');

    stmt(`
      UPDATE users SET
        full_name = ?, mssv = ?, department = ?, job_title = ?,
        avatar_color = ?, avatar_data = ?, presence_status = ?, theme_mode = ?,
        noise_suppression = ?, mirror_cam = ?, camera_effect = ?, video_quality = ?
      WHERE id = ?
    `).run(
      payload.full_name?.trim() || cur.full_name,
      payload.mssv !== undefined ? payload.mssv.trim() : cur.mssv,
      payload.department !== undefined ? payload.department.trim() : cur.department,
      payload.job_title !== undefined ? payload.job_title.trim() : cur.job_title,
      payload.avatar_color || cur.avatar_color,
      payload.avatar_data !== undefined ? payload.avatar_data : cur.avatar_data,
      payload.presence_status || cur.presence_status,
      payload.theme_mode || cur.theme_mode || 'auto',
      payload.noise_suppression !== undefined ? (payload.noise_suppression ? 1 : 0) : cur.noise_suppression,
      payload.mirror_cam !== undefined ? (payload.mirror_cam ? 1 : 0) : cur.mirror_cam,
      payload.camera_effect || cur.camera_effect || 'fx-none',
      payload.video_quality || cur.video_quality || 720,
      userId,
    );

    const updated = this.getById(userId);
    stmt('UPDATE room_participants SET user_name = ?, avatar_color = ?, avatar_data = ? WHERE user_id = ?')
      .run(updated.full_name, updated.avatar_color, updated.avatar_data, userId);
    checkpointDb();
    return updated;
  },

  changePassword(userId, { current_password, new_password }) {
    const cur = stmt('SELECT * FROM users WHERE id = ?').get(userId);
    if (!cur) throw new Error('Không tìm thấy tài khoản.');
    if (cur.password_hash !== hashPassword(String(current_password || ''))) {
      throw new Error('Mật khẩu hiện tại không đúng.');
    }
    if (!new_password || new_password.length < 4) {
      throw new Error('Mật khẩu mới phải có ít nhất 4 ký tự.');
    }
    stmt('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(new_password), userId);
    checkpointDb();
    return true;
  },

  setTwoFA(userId, enabled) {
    stmt('UPDATE users SET two_fa = ? WHERE id = ?').run(enabled ? 1 : 0, userId);
    checkpointDb();
    return this.getById(userId);
  },

  listSessions(userId) {
    return stmt('SELECT id, token, device_info, ip_location, created_at FROM user_sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 6').all(userId);
  },

  revokeOtherSessions(userId, keepToken) {
    stmt('DELETE FROM user_sessions WHERE user_id = ? AND token != ?').run(userId, keepToken || '');
    checkpointDb();
    return this.listSessions(userId);
  },
};
