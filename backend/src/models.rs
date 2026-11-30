use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct User {
    pub id: String,
    pub full_name: String,
    pub email: String,
    pub password: String,
    pub student_code: Option<String>,
    pub avatar_color: String,
}

impl User {
    pub fn to_public(&self) -> UserPublic {
        UserPublic {
            id: self.id.clone(),
            full_name: self.full_name.clone(),
            email: self.email.clone(),
            student_code: self.student_code.clone(),
            avatar_color: self.avatar_color.clone(),
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct RegisterRequest {
    pub full_name: String,
    pub email: String,
    pub password: String,
    pub student_code: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct LoginRequest {
    pub email: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
pub struct UpdateProfileRequest {
    pub full_name: String,
    pub student_code: Option<String>,
    pub avatar_color: Option<String>,
    pub current_password: Option<String>,
    pub new_password: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct AuthResponse {
    pub token: String,
    pub user: UserPublic,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserPublic {
    pub id: String,
    pub full_name: String,
    pub email: String,
    pub student_code: Option<String>,
    pub avatar_color: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateRoomRequest {
    pub title: String,
    pub require_approval: bool,
    pub passcode: Option<String>,
    pub host_id: String,
    pub host_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RoomInfo {
    pub room_code: String,
    pub title: String,
    pub host_id: String,
    pub host_name: String,
    pub is_locked: bool,
    pub require_approval: bool,
    pub has_passcode: bool,
    pub created_at: String,
    pub participant_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MeetingHistoryItem {
    pub room_code: String,
    pub title: String,
    pub host_id: String,
    pub host_name: String,
    pub started_at: String,
    pub ended_at: Option<String>,
    pub duration_minutes: u64,
    pub max_participants: usize,
    pub participant_names: Vec<String>,
    pub message_count: usize,
    pub status: String, // "active" | "ended"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HistorySummary {
    pub total_meetings: usize,
    pub active_meetings: usize,
    pub total_minutes: u64,
    pub avg_participants: f64,
    pub items: Vec<MeetingHistoryItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParticipantInfo {
    pub peer_id: String,
    pub user_id: String,
    pub name: String,
    pub is_host: bool,
    pub mic_on: bool,
    pub cam_on: bool,
    pub screen_sharing: bool,
    pub hand_raised: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredChatMessage {
    pub id: String,
    pub sender_id: String,
    pub sender_name: String,
    pub content: String,
    pub timestamp: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DrawStroke {
    pub x0: f64,
    pub y0: f64,
    pub x1: f64,
    pub y1: f64,
    pub color: String,
    pub width: f64,
}

/// WebSocket messages exchanged between client and Rust signaling server
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum WsMessage {
    Join {
        user_id: String,
        name: String,
        mic_on: bool,
        cam_on: bool,
        passcode: Option<String>,
    },
    WaitingApproval {
        room_code: String,
        title: String,
    },
    JoinRequest {
        peer_id: String,
        user_id: String,
        name: String,
    },
    ApprovePeer {
        peer_id: String,
        approved: bool,
    },
    ApproveAll,
    JoinRejected {
        reason: String,
    },
    Joined {
        peer_id: String,
        room_title: String,
        is_host: bool,
        is_locked: bool,
        require_approval: bool,
        started_at_ts: i64,
        peers: Vec<ParticipantInfo>,
        chat_history: Vec<StoredChatMessage>,
        whiteboard_strokes: Vec<DrawStroke>,
    },
    PeerJoined {
        peer: ParticipantInfo,
    },
    PeerLeft {
        peer_id: String,
        new_host_peer_id: Option<String>,
    },
    Signal {
        target_peer_id: String,
        #[serde(default)]
        from_peer_id: String,
        data: Value,
    },
    Chat {
        #[serde(default)]
        id: String,
        #[serde(default)]
        sender_id: String,
        #[serde(default)]
        sender_name: String,
        content: String,
        #[serde(default)]
        timestamp: String,
    },
    MediaState {
        #[serde(default)]
        peer_id: String,
        mic_on: bool,
        cam_on: bool,
        screen_sharing: bool,
        hand_raised: bool,
    },
    Reaction {
        #[serde(default)]
        peer_id: String,
        #[serde(default)]
        sender_name: String,
        emoji: String,
    },
    WhiteboardDraw {
        stroke: DrawStroke,
    },
    WhiteboardClear,
    HostAction {
        /// "mute" | "mute_all" | "lower_hand" | "kick" | "lock" | "unlock" | "toggle_approval" | "promote_host" | "end_meeting"
        action: String,
        target_peer_id: Option<String>,
    },
    ForceMuted,
    HandLowered,
    HostChanged {
        new_host_peer_id: String,
    },
    RoomSettingsChanged {
        is_locked: bool,
        require_approval: bool,
    },
    Kicked {
        reason: String,
    },
    MeetingEnded {
        ended_by: String,
    },
    Error {
        message: String,
    },
}
