import type { AuthResponse, HistorySummary, RoomInfo, UserPublic } from '../types';

const API_BASE = '/api';

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) {
    const msg = await res.text();
    throw new Error(msg || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

/** Extracts room code whether user enters "meet-da4-2026" or full invite URL */
export function extractRoomCode(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return 'meet-da4-2026';
  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const url = new URL(trimmed);
      const q = url.searchParams.get('room');
      if (q) return q.trim();
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts.length > 0) return parts[parts.length - 1];
    }
  } catch {
    // Fallback to plain code
  }
  return trimmed;
}

export const api = {
  login: (email: string, password: string) =>
    request<AuthResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  register: (payload: {
    full_name: string;
    email: string;
    password: string;
    student_code?: string;
  }) =>
    request<AuthResponse>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateProfile: (
    userId: string,
    payload: {
      full_name: string;
      student_code?: string;
      avatar_color?: string;
      current_password?: string;
      new_password?: string;
    },
  ) =>
    request<UserPublic>(`/users/${userId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  createRoom: (payload: {
    title: string;
    require_approval: boolean;
    passcode?: string;
    host_id: string;
    host_name: string;
  }) =>
    request<RoomInfo>('/rooms', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getRoom: (roomCode: string) => request<RoomInfo>(`/rooms/${roomCode}`),

  getHistory: () => request<HistorySummary>('/history'),
};
