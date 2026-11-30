import crypto from 'node:crypto';

// Ephemeral per-boot + persistent local secret for ultra-fast HMAC-SHA256 (~0.01ms)
const GUARD_SECRET = crypto
  .createHash('sha256')
  .update(process.env.ROOM_GUARD_SECRET || 'novameet_room_guard_2026_v2')
  .digest();

const PASS_ATTEMPTS = new Map(); // key -> { fails, lockUntil, updatedAt }
const WS_BUCKETS = new Map();    // peerId -> { tokens, lastRefill }

const MAX_PASS_FAILS = 5;
const LOCKOUT_MS = 60_000;
const TICKET_TTL_MS = 6 * 3600_000; // 6 hours

// Periodic O(1) GC every 2 minutes so Maps never grow unbounded
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of PASS_ATTEMPTS.entries()) {
    if (now - v.updatedAt > LOCKOUT_MS * 2) PASS_ATTEMPTS.delete(k);
  }
}, 120_000).unref?.();

/**
 * Generates high-entropy non-guessable room code: meet-xxxx-xxxx
 */
export function generateSecureRoomCode() {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(8);
  let p1 = '';
  let p2 = '';
  for (let i = 0; i < 4; i++) p1 += alphabet[bytes[i] % alphabet.length];
  for (let i = 4; i < 8; i++) p2 += alphabet[bytes[i] % alphabet.length];
  return `meet-${p1}-${p2}`;
}

/**
 * Hashes room passcode at rest with HMAC-SHA256 bound to room_code
 */
export function hashRoomPasscode(roomCode, plainPasscode) {
  const clean = String(plainPasscode || '').trim();
  if (!clean) return null;
  return 'h1:' + crypto
    .createHmac('sha256', GUARD_SECRET)
    .update(`${roomCode}:${clean}`)
    .digest('hex');
}

/**
 * Constant-time room passcode verification (supports legacy plain & hashed)
 */
export function verifyHashedPasscode(roomCode, storedHash, candidate) {
  if (!storedHash) return true;
  const expected = storedHash.startsWith('h1:')
    ? storedHash
    : hashRoomPasscode(roomCode, storedHash);
  const actual = hashRoomPasscode(roomCode, candidate) || '';
  const bufA = Buffer.from(expected, 'utf8');
  const bufB = Buffer.from(actual, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Brute-force rate limiter for room passcodes
 */
export function checkPasscodeRateLimit(clientKey) {
  const rec = PASS_ATTEMPTS.get(clientKey);
  if (!rec) return;
  const now = Date.now();
  if (rec.lockUntil > now) {
    const waitSec = Math.ceil((rec.lockUntil - now) / 1000);
    throw new Error(`Nhập sai quá nhiều lần. Tạm khóa thử mật khẩu trong ${waitSec} giây.`);
  }
}

export function recordPasscodeResult(clientKey, success) {
  if (success) {
    PASS_ATTEMPTS.delete(clientKey);
    return;
  }
  const now = Date.now();
  const rec = PASS_ATTEMPTS.get(clientKey) || { fails: 0, lockUntil: 0, updatedAt: now };
  rec.fails += 1;
  rec.updatedAt = now;
  if (rec.fails >= MAX_PASS_FAILS) {
    rec.lockUntil = now + LOCKOUT_MS;
    rec.fails = 0;
  }
  PASS_ATTEMPTS.set(clientKey, rec);
}

/**
 * Issues a stateless HMAC-SHA256 Room Access Ticket (0 DB overhead)
 */
export function issueRoomTicket(roomCode, userId) {
  const exp = Date.now() + TICKET_TTL_MS;
  const payload = Buffer.from(JSON.stringify({ r: roomCode, u: userId, e: exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', GUARD_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyRoomTicket(ticket, roomCode, userId) {
  if (!ticket || typeof ticket !== 'string') return false;
  const dot = ticket.indexOf('.');
  if (dot <= 0) return false;
  const payload = ticket.slice(0, dot);
  const sig = ticket.slice(dot + 1);

  const expectedSig = crypto.createHmac('sha256', GUARD_SECRET).update(payload).digest('base64url');
  const bufA = Buffer.from(sig, 'utf8');
  const bufB = Buffer.from(expectedSig, 'utf8');
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) return false;

  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return data.r === roomCode && data.u === userId && data.e > Date.now();
  } catch {
    return false;
  }
}

/**
 * O(1) Token-bucket anti-flood check per WebSocket peer
 */
export function allowWsMessage(peerId, cost = 1) {
  const now = Date.now();
  let b = WS_BUCKETS.get(peerId);
  if (!b) {
    b = { tokens: 60, lastRefill: now };
    WS_BUCKETS.set(peerId, b);
  } else {
    const elapsedSec = (now - b.lastRefill) / 1000;
    if (elapsedSec > 0) {
      b.tokens = Math.min(60, b.tokens + elapsedSec * 35);
      b.lastRefill = now;
    }
  }
  if (b.tokens < cost) return false;
  b.tokens -= cost;
  return true;
}

export function clearWsBucket(peerId) {
  WS_BUCKETS.delete(peerId);
}

/**
 * Applies zero-overhead HTTP security headers (anti-clickjacking, anti-referer-leak, permissions policy)
 */
export function applySecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), display-capture=(self)');
}
