// =====================================================================
// CENTRAL RUNTIME STATE, AUTH STORAGE & FAST DOM HELPERS
// =====================================================================

export const $id = (id) => document.getElementById(id);

const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC_MAP[c]);

const TOKEN_KEY = 'novameet_session_token';
const SAVED_ACCOUNTS_KEY = 'novameet_saved_accounts';

export function getActiveToken() {
  return sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY) || '';
}

export function getSavedAccounts() {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVED_ACCOUNTS_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((a) => a && a.id && a.token) : [];
  } catch {
    return [];
  }
}

function upsertSavedAccount(user, token) {
  const list = getSavedAccounts().filter((a) => a.id !== user.id);
  list.unshift({
    id: user.id,
    full_name: user.full_name,
    email: user.email,
    avatar_color: user.avatar_color || '#2563eb',
    avatar_data: user.avatar_data || null,
    token,
  });
  localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(list.slice(0, 5)));
}

export function removeSavedAccount(userId) {
  const list = getSavedAccounts().filter((a) => a.id !== userId);
  localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(list));
}

export const PRESENCE_META = {
  online: { label: 'Trực tuyến', dot: 'bg-emerald-500' },
  busy: { label: 'Đang họp', dot: 'bg-red-500' },
  dnd: { label: 'Không làm phiền', dot: 'bg-amber-500' },
  away: { label: 'Tạm vắng', dot: 'bg-slate-400' },
};

export const ICONS = {
  micOn: `<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z"/><path stroke-linecap="round" stroke-linejoin="round" d="M19 10v2a7 7 0 01-14 0v-2M12 19v4m-4 0h8"/></svg>`,
  micOff: `<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M1 1l22 22M9 9v3a3 3 0 005.12 2.12M15 9.34V4a3 3 0 00-5.94-.6M17 16.95A7 7 0 015 12v-2m14 0v2a7 7 0 01-.11 1.23M12 19v4m-4 0h8"/></svg>`,
  camOn: `<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"/></svg>`,
  camOff: `<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M1 1l22 22M16 16v1a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2h2m5.66 0H14a2 2 0 012 2v3.34l1 1L21 8.62v6.76"/></svg>`,
};

export const state = {
  isAuthenticated: false,
  token: getActiveToken(),
  currentUser: {
    id: '',
    full_name: '',
    email: '',
    mssv: '',
    department: '',
    job_title: 'Thành viên',
    avatar_color: '#2563eb',
    avatar_data: null,
    presence_status: 'online',
    two_fa: false,
    theme_mode: 'auto',
    noise_suppression: true,
    mirror_cam: true,
    camera_effect: 'fx-none',
    video_quality: 720,
  },
  activeRoom: {
    code: '',
    title: '',
    hostId: '',
    hasPasscode: false,
    locked: false,
    requireApproval: true,
    notes: '',
  },
  joinedRoomCode: '',
  currentView: 'auth',
  isWaitingInRoom: false,
  spotlightTarget: null,
  roomSeconds: 0,
  unreadChats: 0,

  audioTrack: null,
  videoTrack: null,
  screenStream: null,
  micEnabled: false,
  camEnabled: false,
  currentCamFx: 'fx-none',

  members: [],
  remoteStreams: {},
  peerUserMap: {},
  roomTickets: {},
  waitingList: [],
  chats: [],
  polls: [],
  schedules: [],
  historyFilter: 'all',
  historySummary: { total_meetings: 0, total_minutes: 0, avg_participants: 0, items: [] },
};

export function persistCurrentUser(user, token, remember = null) {
  state.isAuthenticated = true;
  state.currentUser = { ...state.currentUser, ...user };
  state.currentCamFx = state.currentUser.camera_effect || 'fx-none';

  const activeTok = token || state.token;
  if (activeTok) {
    state.token = activeTok;
    const shouldRemember = remember !== null ? remember : Boolean(localStorage.getItem(TOKEN_KEY));
    if (shouldRemember) {
      localStorage.setItem(TOKEN_KEY, activeTok);
      sessionStorage.removeItem(TOKEN_KEY);
      upsertSavedAccount(state.currentUser, activeTok);
    } else {
      sessionStorage.setItem(TOKEN_KEY, activeTok);
      localStorage.removeItem(TOKEN_KEY);
    }
  }
  if (user.theme_mode) {
    localStorage.setItem('novameet_theme', user.theme_mode);
  }
}

export function resetRoomRuntimeState() {
  if (state.joinedRoomCode) delete state.roomTickets[state.joinedRoomCode];
  if (state.activeRoom?.code) delete state.roomTickets[state.activeRoom.code];
  state.joinedRoomCode = '';
  state.isWaitingInRoom = false;
  state.spotlightTarget = null;
  state.roomSeconds = 0;
  state.unreadChats = 0;
  state.activeRoom = {
    code: '',
    title: '',
    hostId: '',
    hasPasscode: false,
    locked: false,
    requireApproval: true,
    notes: '',
  };
  state.members = [];
  state.waitingList = [];
  state.chats = [];
  state.polls = [];
}

export function clearAuthSession(removeRemembered = true) {
  if (removeRemembered && state.currentUser?.id) {
    removeSavedAccount(state.currentUser.id);
  }
  state.roomTickets = {};
  resetRoomRuntimeState();
  state.isAuthenticated = false;
  state.token = '';
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
}

let toastTimer = 0;
export function toast(msg) {
  const txt = $id('toast-text');
  const box = $id('toast');
  if (!txt || !box) return;
  txt.textContent = msg;
  box.classList.remove('hidden', 'toast-enter');
  void box.offsetWidth;
  box.classList.add('toast-enter');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.add('hidden'), 2500);
}

export function initials(name = '') {
  const p = name.trim().split(/\s+/).filter(Boolean);
  if (!p.length) return 'TV';
  return p.length >= 2
    ? (p[p.length - 2][0] + p[p.length - 1][0]).toUpperCase()
    : p[0].slice(0, 2).toUpperCase();
}

export function applyAvatarToEl(el, user) {
  if (!el || !user) return;
  const name = user.full_name || user.name || 'TV';
  const color = user.avatar_color || user.color || '#2563eb';
  const data = user.avatar_data || user.avatarData || null;
  if (data) {
    el.style.backgroundImage = `url(${data})`;
    el.style.backgroundColor = 'transparent';
    el.textContent = '';
  } else {
    el.style.backgroundImage = 'none';
    el.style.backgroundColor = color;
    el.textContent = initials(name);
  }
}
