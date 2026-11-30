import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_DIR = path.resolve(__dirname, '../../database');
export const DB_PATH = path.join(DB_DIR, 'novameet.sqlite');
const SCHEMA_PATH = path.join(DB_DIR, 'schema.sql');

fs.mkdirSync(DB_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;
  PRAGMA cache_size = -8000;
  PRAGMA temp_store = MEMORY;
  PRAGMA busy_timeout = 5000;
`);
db.exec(fs.readFileSync(SCHEMA_PATH, 'utf8'));

const stmtCache = new Map();
export function stmt(sql) {
  let s = stmtCache.get(sql);
  if (!s) {
    s = db.prepare(sql);
    stmtCache.set(sql, s);
  }
  return s;
}

export function inTransaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    throw err;
  }
}

const pwCache = new Map();
export function hashPassword(password) {
  const key = String(password || '');
  let h = pwCache.get(key);
  if (!h) {
    h = crypto.scryptSync(key, 'novameet_local_salt_2026', 32).toString('hex');
    if (pwCache.size > 200) pwCache.clear();
    pwCache.set(key, h);
  }
  return h;
}

let cpTimer = null;
export function checkpointDb(mode) {
  if (mode === 'TRUNCATE' || mode === 'IMMEDIATE') {
    if (cpTimer) { clearTimeout(cpTimer); cpTimer = null; }
    try { db.exec(`PRAGMA wal_checkpoint(${mode === 'TRUNCATE' ? 'TRUNCATE' : 'PASSIVE'});`); } catch {}
    return;
  }
  if (cpTimer) return;
  cpTimer = setTimeout(() => {
    cpTimer = null;
    try { db.exec('PRAGMA wal_checkpoint(PASSIVE);'); } catch {}
  }, 1500);
  cpTimer.unref?.();
}

export function flushCheckpoint() {
  checkpointDb('TRUNCATE');
}

process.on('exit', flushCheckpoint);

export function resetDemoData(onlyIfEmpty = false) {
  if (onlyIfEmpty && stmt('SELECT COUNT(*) AS cnt FROM users').get().cnt > 0) return;

  inTransaction(() => {
    const now = new Date().toISOString();
    const pwHash = hashPassword('123456');

    const insUser = stmt(`
      INSERT INTO users (id, full_name, email, password_hash, mssv, department, job_title, avatar_color, presence_status, two_fa, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'online', ?, ?)
      ON CONFLICT(email) DO UPDATE SET full_name = excluded.full_name, password_hash = excluded.password_hash
    `);
    insUser.run('u-doanh', 'Nguyễn Đức Quốc Doanh', 'doanh@novameet.vn', pwHash, '24ITE027', '24GITE', 'Trưởng nhóm dự án', '#2563eb', 1, now);
    insUser.run('u-thang', 'Quang Chánh Thắng', 'thang@novameet.vn', pwHash, '24ITB178', '24GIT2', 'Phát triển hệ thống', '#0284c7', 0, now);

    if (!onlyIfEmpty) {
      for (const code of ['meet-da4-2026', 'meet-gvhd-01', 'meet-rtc-02', 'meet-ws-01']) {
        stmt('DELETE FROM rooms WHERE room_code = ?').run(code);
      }
      stmt("DELETE FROM schedules WHERE id IN ('sc-1', 'sc-2')").run();
    }

    const insRoom = stmt(`
      INSERT OR IGNORE INTO rooms (room_code, title, host_id, host_name, is_locked, require_approval, status, started_at, ended_at, elapsed_seconds, duration_minutes, notes)
      VALUES (?, ?, ?, ?, 0, 1, ?, ?, ?, ?, ?, ?)
    `);
    insRoom.run('meet-da4-2026', 'Họp rà soát tiến độ dự án', 'u-doanh', 'Nguyễn Đức Quốc Doanh', 'active', now, null, 2700, 45, '- Hoàn thiện kiến trúc phân tầng và CSDL SQLite.\n- Kiểm thử gọi Video/Audio P2P và Bảng trắng cộng tác.');
    insRoom.run('meet-gvhd-01', 'Báo cáo tiến độ với ThS. Trần Thanh Liêm', 'u-doanh', 'Nguyễn Đức Quốc Doanh', 'ended', '2026-11-24T14:00:00Z', '2026-11-24T15:15:00Z', 4500, 75, '- Thống nhất luồng quản trị phòng họp và thống kê lịch sử.');
    insRoom.run('meet-rtc-02', 'Kiểm thử truyền tải Audio/Video & Chia sẻ màn hình', 'u-thang', 'Quang Chánh Thắng', 'ended', '2026-11-20T20:00:00Z', '2026-11-20T20:50:00Z', 3000, 50, '- Kiểm tra độ trễ truyền thông WebRTC P2P.');
    insRoom.run('meet-ws-01', 'Thiết kế máy chủ WebSocket Signaling', 'u-doanh', 'Nguyễn Đức Quốc Doanh', 'ended', '2026-11-15T09:00:00Z', '2026-11-15T09:30:00Z', 1800, 30, '- Định nghĩa giao thức bắt tay Offer/Answer/ICE.');

    const insPart = stmt(`
      INSERT OR IGNORE INTO room_participants
      (room_code, participant_key, user_id, user_name, role_label, is_host, status, mic_on, cam_on, avatar_color, joined_at)
      VALUES (?, ?, ?, ?, ?, ?, 'joined', ?, 0, ?, ?)
    `);
    [
      ['meet-da4-2026', 'u-doanh', 'u-doanh', 'Nguyễn Đức Quốc Doanh', 'Chủ trì (Host)', 1, 0, '#2563eb'],
      ['meet-da4-2026', 'u-thang', 'u-thang', 'Quang Chánh Thắng', '24ITB178', 0, 1, '#0284c7'],
      ['meet-da4-2026', 'u-liem', 'u-liem', 'ThS. Trần Thanh Liêm', 'Giảng viên HD', 0, 0, '#059669'],
      ['meet-da4-2026', 'u-ma', 'u-ma', 'Minh Anh', 'Thành viên', 0, 0, '#64748b'],
      ['meet-gvhd-01', 'u-doanh', 'u-doanh', 'Nguyễn Đức Quốc Doanh', 'Chủ trì (Host)', 1, 0, '#2563eb'],
      ['meet-gvhd-01', 'u-thang', 'u-thang', 'Quang Chánh Thắng', '24ITB178', 0, 0, '#0284c7'],
      ['meet-gvhd-01', 'u-liem', 'u-liem', 'ThS. Trần Thanh Liêm', 'Giảng viên HD', 0, 0, '#059669'],
      ['meet-rtc-02', 'u-thang', 'u-thang', 'Quang Chánh Thắng', 'Chủ trì (Host)', 1, 0, '#0284c7'],
      ['meet-rtc-02', 'u-doanh', 'u-doanh', 'Nguyễn Đức Quốc Doanh', '24ITE027', 0, 0, '#2563eb'],
      ['meet-rtc-02', 'u-ma', 'u-ma', 'Minh Anh', 'Thành viên', 0, 0, '#64748b'],
      ['meet-ws-01', 'u-doanh', 'u-doanh', 'Nguyễn Đức Quốc Doanh', 'Chủ trì (Host)', 1, 0, '#2563eb'],
      ['meet-ws-01', 'u-thang', 'u-thang', 'Quang Chánh Thắng', '24ITB178', 0, 0, '#0284c7'],
    ].forEach((r) => insPart.run(...r, now));

    const insMsg = stmt(`
      INSERT OR IGNORE INTO messages (id, room_code, sender_id, sender_name, content, sent_time, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insMsg.run('msg-1', 'meet-da4-2026', 'u-thang', 'Quang Chánh Thắng', 'Hệ thống cơ sở dữ liệu SQLite Local đã đồng bộ ổn định.', '09:02', now);
    insMsg.run('msg-2', 'meet-da4-2026', 'u-liem', 'ThS. Trần Thanh Liêm', 'Các chức năng quản trị phòng họp và bình chọn đã sẵn sàng.', '09:05', now);

    const insSched = stmt(`
      INSERT OR IGNORE INTO schedules (id, room_code, title, host_id, meeting_date, meeting_time, guest_emails, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insSched.run('sc-1', 'meet-baove-01', 'Tổng duyệt Slide & Demo Báo cáo', 'u-doanh', '2026-12-02', '19:30', 'thang@novameet.vn', now);
    insSched.run('sc-2', 'meet-review-02', 'Kiểm thử tải hệ thống WebRTC & SQLite', 'u-thang', '2026-12-04', '09:00', 'doanh@novameet.vn', now);

    stmt('INSERT OR IGNORE INTO polls (id, room_code, question, created_by, created_at) VALUES (?, ?, ?, ?, ?)')
      .run('poll-1', 'meet-da4-2026', 'Chọn khung giờ họp tổng duyệt báo cáo cuối kỳ?', 'Nguyễn Đức Quốc Doanh', now);

    if (stmt('SELECT COUNT(*) AS cnt FROM poll_options WHERE poll_id = ?').get('poll-1').cnt === 0) {
      const insOpt = stmt('INSERT INTO poll_options (poll_id, option_text, votes) VALUES (?, ?, ?)');
      insOpt.run('poll-1', 'Tối thứ 4 (20:00)', 2);
      insOpt.run('poll-1', 'Sáng thứ 6 (08:30)', 1);
    }
  });
  flushCheckpoint();
}

resetDemoData(true);
