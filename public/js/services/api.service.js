// =====================================================================
// REST API CLIENT — LƯU TRỮ VĨNH VIỄN 100% DỮ LIỆU TRONG SQLITE LOCAL
// =====================================================================

import { getActiveToken, state } from '../state.js';

export function getStoredToken() {
  return getActiveToken();
}

function resolveRoomTicketForPath(path) {
  const m = path.match(/^\/rooms\/([^/?]+)/);
  if (!m) return '';
  const code = decodeURIComponent(m[1]);
  return state.roomTickets[code] || '';
}

async function apiFetch(path, options = {}) {
  const token = options.tokenOverride || getStoredToken();
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const rtk = resolveRoomTicketForPath(path);
  if (rtk) headers['X-Room-Ticket'] = rtk;

  const res = await fetch(`/api${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Lỗi máy chủ (${res.status})`);
  }
  return data;
}

export const apiService = {
  // Auth & Session Persistence
  me: (tokenOverride = '') => apiFetch('/auth/me', tokenOverride ? { tokenOverride } : {}),
  register: (payload) => apiFetch('/auth/register', { method: 'POST', body: JSON.stringify(payload) }),
  login: (payload) => apiFetch('/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  logout: (tokenOverride = '') => apiFetch('/auth/logout', { method: 'POST', body: JSON.stringify({}), ...(tokenOverride ? { tokenOverride } : {}) }),

  // User Profile, Preferences & Security
  updateProfile: (userId, payload) => apiFetch(`/users/${userId}`, { method: 'PUT', body: JSON.stringify(payload) }),
  changePassword: (userId, payload) => apiFetch(`/users/${userId}/password`, { method: 'PUT', body: JSON.stringify(payload) }),
  setTwoFA: (userId, enabled) => apiFetch(`/users/${userId}/2fa`, { method: 'PUT', body: JSON.stringify({ enabled }) }),
  listSessions: (userId) => apiFetch(`/users/${userId}/sessions`),
  revokeSessions: (userId, keepToken) => apiFetch(`/users/${userId}/sessions`, { method: 'DELETE', body: JSON.stringify({ keep_token: keepToken }) }),

  // Rooms, Passcode, Participants & History
  getHistory: () => apiFetch('/history'),
  createRoom: async (payload) => {
    const room = await apiFetch('/rooms', { method: 'POST', body: JSON.stringify(payload) });
    if (room?.room_code && room?.room_ticket) {
      state.roomTickets[room.room_code] = room.room_ticket;
    }
    return room;
  },
  getRoom: (roomCode) => apiFetch(`/rooms/${encodeURIComponent(roomCode)}`),
  deleteRoom: (roomCode) => apiFetch(`/rooms/${encodeURIComponent(roomCode)}`, { method: 'DELETE' }),
  verifyRoomPasscode: async (roomCode, passcode, userId) => {
    const res = await apiFetch(`/rooms/${encodeURIComponent(roomCode)}/verify-passcode`, {
      method: 'POST',
      body: JSON.stringify({ passcode, user_id: userId }),
    });
    if (res?.room_ticket) {
      state.roomTickets[roomCode] = res.room_ticket;
    }
    return res;
  },
  updateRoomSettings: (roomCode, payload) => apiFetch(`/rooms/${encodeURIComponent(roomCode)}/settings`, { method: 'PUT', body: JSON.stringify(payload) }),
  saveNotes: (roomCode, notes) => apiFetch(`/rooms/${encodeURIComponent(roomCode)}/notes`, { method: 'PUT', body: JSON.stringify({ notes }) }),
  upsertParticipant: (roomCode, payload) => apiFetch(`/rooms/${encodeURIComponent(roomCode)}/participants`, { method: 'POST', body: JSON.stringify(payload) }),
  participantAction: (roomCode, payload) => apiFetch(`/rooms/${encodeURIComponent(roomCode)}/participants`, { method: 'PUT', body: JSON.stringify(payload) }),
  endRoom: (roomCode, elapsedSeconds) => apiFetch(`/rooms/${encodeURIComponent(roomCode)}/end`, { method: 'POST', body: JSON.stringify({ elapsed_seconds: elapsedSeconds }) }),

  // Demo Seed Reset
  resetDemo: () => apiFetch('/demo/reset', { method: 'POST', body: '{}' }),

  // Schedules, Messages, Polls & Whiteboard
  listSchedules: () => apiFetch('/schedules'),
  createSchedule: (payload) => apiFetch('/schedules', { method: 'POST', body: JSON.stringify(payload) }),
  deleteSchedule: (id) => apiFetch(`/schedules/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  listMessages: (roomCode) => apiFetch(`/rooms/${encodeURIComponent(roomCode)}/messages`),
  sendMessage: (roomCode, payload) => apiFetch(`/rooms/${encodeURIComponent(roomCode)}/messages`, { method: 'POST', body: JSON.stringify(payload) }),
  listPolls: (roomCode, userId = '') => apiFetch(`/rooms/${encodeURIComponent(roomCode)}/polls?user_id=${encodeURIComponent(userId)}`),
  createPoll: (roomCode, payload) => apiFetch(`/rooms/${encodeURIComponent(roomCode)}/polls`, { method: 'POST', body: JSON.stringify(payload) }),
  votePoll: (roomCode, payload) => apiFetch(`/rooms/${encodeURIComponent(roomCode)}/polls/vote`, { method: 'POST', body: JSON.stringify(payload) }),
  deletePoll: (roomCode, pollId, userId = '') => apiFetch(`/rooms/${encodeURIComponent(roomCode)}/polls/${encodeURIComponent(pollId)}?user_id=${encodeURIComponent(userId)}`, { method: 'DELETE' }),
  listWhiteboard: (roomCode) => apiFetch(`/rooms/${encodeURIComponent(roomCode)}/whiteboard`),
  addWhiteboardStroke: (roomCode, stroke) => apiFetch(`/rooms/${encodeURIComponent(roomCode)}/whiteboard`, { method: 'POST', body: JSON.stringify({ stroke }) }),
  clearWhiteboard: (roomCode) => apiFetch(`/rooms/${encodeURIComponent(roomCode)}/whiteboard`, { method: 'DELETE' }),
};
