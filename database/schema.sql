-- =====================================================================
-- CƠ SỞ DỮ LIỆU LOCAL SQLITE TOÀN DIỆN: NOVAMEET (HỌP TRỰC TUYẾN)
-- Tệp lưu trữ vĩnh viễn: database/novameet.sqlite
-- =====================================================================

PRAGMA foreign_keys = ON;

-- 1. Bảng Người dùng & Cài đặt cá nhân (Hồ sơ, Giao diện, Thiết bị)
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  mssv TEXT DEFAULT '',
  department TEXT DEFAULT '',
  job_title TEXT DEFAULT 'Thành viên',
  avatar_color TEXT DEFAULT '#2563eb',
  avatar_data TEXT DEFAULT NULL,
  presence_status TEXT DEFAULT 'online',
  two_fa INTEGER DEFAULT 0,
  theme_mode TEXT DEFAULT 'auto',
  noise_suppression INTEGER DEFAULT 1,
  mirror_cam INTEGER DEFAULT 1,
  camera_effect TEXT DEFAULT 'fx-none',
  video_quality INTEGER DEFAULT 720,
  created_at TEXT NOT NULL
);

-- 2. Bảng Phiên đăng nhập (Xác thực Token bền vững qua các lần tắt/mở)
CREATE TABLE IF NOT EXISTS user_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  device_info TEXT NOT NULL,
  ip_location TEXT DEFAULT 'Localhost • Việt Nam',
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 3. Bảng Phòng họp & Lịch sử cuộc họp
CREATE TABLE IF NOT EXISTS rooms (
  room_code TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  host_id TEXT NOT NULL,
  host_name TEXT NOT NULL,
  passcode TEXT DEFAULT NULL,
  is_locked INTEGER DEFAULT 0,
  require_approval INTEGER DEFAULT 1,
  status TEXT DEFAULT 'active', -- 'active' | 'ended'
  started_at TEXT NOT NULL,
  ended_at TEXT DEFAULT NULL,
  elapsed_seconds INTEGER DEFAULT 0,
  duration_minutes INTEGER DEFAULT 1,
  notes TEXT DEFAULT ''
);

-- 4. Bảng Thành viên & Phòng chờ của từng cuộc họp
CREATE TABLE IF NOT EXISTS room_participants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_code TEXT NOT NULL,
  participant_key TEXT NOT NULL,
  user_id TEXT NOT NULL,
  user_name TEXT NOT NULL,
  role_label TEXT DEFAULT 'Thành viên',
  is_host INTEGER DEFAULT 0,
  status TEXT DEFAULT 'joined', -- 'joined' | 'waiting' | 'kicked' | 'left'
  mic_on INTEGER DEFAULT 0,
  cam_on INTEGER DEFAULT 0,
  hand_raised INTEGER DEFAULT 0,
  avatar_color TEXT DEFAULT '#2563eb',
  avatar_data TEXT DEFAULT NULL,
  joined_at TEXT NOT NULL,
  left_at TEXT DEFAULT NULL,
  UNIQUE(room_code, participant_key),
  FOREIGN KEY (room_code) REFERENCES rooms(room_code) ON DELETE CASCADE
);

-- 5. Bảng Tin nhắn thời gian thực
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  room_code TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  content TEXT NOT NULL,
  sent_time TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (room_code) REFERENCES rooms(room_code) ON DELETE CASCADE
);

-- 6. Bảng Lịch họp sắp tới
CREATE TABLE IF NOT EXISTS schedules (
  id TEXT PRIMARY KEY,
  room_code TEXT NOT NULL,
  title TEXT NOT NULL,
  host_id TEXT NOT NULL,
  meeting_date TEXT NOT NULL,
  meeting_time TEXT NOT NULL,
  guest_emails TEXT DEFAULT '',
  created_at TEXT NOT NULL
);

-- 7. Bảng Bình chọn, Phương án & Phiếu bầu của từng người dùng
CREATE TABLE IF NOT EXISTS polls (
  id TEXT PRIMARY KEY,
  room_code TEXT NOT NULL,
  question TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (room_code) REFERENCES rooms(room_code) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS poll_options (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  poll_id TEXT NOT NULL,
  option_text TEXT NOT NULL,
  votes INTEGER DEFAULT 0,
  FOREIGN KEY (poll_id) REFERENCES polls(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS poll_votes (
  poll_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  option_id INTEGER NOT NULL,
  voted_at TEXT NOT NULL,
  PRIMARY KEY (poll_id, user_id),
  FOREIGN KEY (poll_id) REFERENCES polls(id) ON DELETE CASCADE,
  FOREIGN KEY (option_id) REFERENCES poll_options(id) ON DELETE CASCADE
);

-- 8. Bảng Nét vẽ Bảng trắng cộng tác
CREATE TABLE IF NOT EXISTS whiteboard_strokes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_code TEXT NOT NULL,
  x0 REAL NOT NULL,
  y0 REAL NOT NULL,
  x1 REAL NOT NULL,
  y1 REAL NOT NULL,
  color TEXT NOT NULL,
  width REAL DEFAULT 3,
  created_at TEXT NOT NULL,
  FOREIGN KEY (room_code) REFERENCES rooms(room_code) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_messages_room ON messages(room_code);
CREATE INDEX IF NOT EXISTS idx_participants_room ON room_participants(room_code);
CREATE INDEX IF NOT EXISTS idx_polls_room ON polls(room_code);
CREATE INDEX IF NOT EXISTS idx_wb_room ON whiteboard_strokes(room_code);
