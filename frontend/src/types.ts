export interface UserPublic {
  id: string;
  full_name: string;
  email: string;
  student_code?: string | null;
  avatar_color: string;
}

export interface AuthResponse {
  token: string;
  user: UserPublic;
}

export interface RoomInfo {
  room_code: string;
  title: string;
  host_id: string;
  host_name: string;
  is_locked: boolean;
  require_approval: boolean;
  has_passcode: boolean;
  created_at: string;
  participant_count: number;
}

export interface MeetingHistoryItem {
  room_code: string;
  title: string;
  host_id: string;
  host_name: string;
  started_at: string;
  ended_at?: string | null;
  duration_minutes: number;
  max_participants: number;
  participant_names: string[];
  message_count: number;
  status: string;
}

export interface HistorySummary {
  total_meetings: number;
  active_meetings: number;
  total_minutes: number;
  avg_participants: number;
  items: MeetingHistoryItem[];
}

export interface ParticipantInfo {
  peer_id: string;
  user_id: string;
  name: string;
  is_host: boolean;
  mic_on: boolean;
  cam_on: boolean;
  screen_sharing: boolean;
  hand_raised: boolean;
}

export interface ChatMessage {
  id: string;
  sender_id: string;
  sender_name: string;
  content: string;
  timestamp: string;
}

export interface PendingRequest {
  peer_id: string;
  user_id: string;
  name: string;
}

export interface DrawStroke {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  color: string;
  width: number;
}
