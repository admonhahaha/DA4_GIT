use std::collections::HashMap;
use std::sync::Arc;

use dashmap::DashMap;
use tokio::sync::{mpsc, RwLock};

use crate::db::SqlitePool;
use crate::models::{DrawStroke, MeetingHistoryItem, ParticipantInfo, StoredChatMessage, User, WsMessage};

pub type Tx = mpsc::UnboundedSender<WsMessage>;

#[derive(Debug, Clone)]
pub struct PeerConnection {
    pub info: ParticipantInfo,
    pub tx: Tx,
}

#[derive(Debug, Clone)]
pub struct PendingPeer {
    pub peer_id: String,
    pub user_id: String,
    pub name: String,
    pub mic_on: bool,
    pub cam_on: bool,
    pub tx: Tx,
}

#[derive(Debug)]
pub struct RoomState {
    pub room_code: String,
    pub title: String,
    pub host_id: String,
    pub host_name: String,
    pub passcode: Option<String>,
    pub is_locked: bool,
    pub require_approval: bool,
    pub created_at: String,
    pub started_at_ts: i64,
    pub max_participants: usize,
    pub participant_names: Vec<String>,
    pub peers: HashMap<String, PeerConnection>,
    pub pending: HashMap<String, PendingPeer>,
    pub chat_history: Vec<StoredChatMessage>,
    pub whiteboard: Vec<DrawStroke>,
}

#[derive(Clone)]
pub struct AppState {
    pub sqlite: SqlitePool,
    pub users: Arc<DashMap<String, User>>,
    pub rooms: Arc<DashMap<String, Arc<RwLock<RoomState>>>>,
    pub history: Arc<RwLock<Vec<MeetingHistoryItem>>>,
}

impl AppState {
    pub fn new() -> Self {
        Self {
            sqlite: SqlitePool::open_local(),
            users: Arc::new(DashMap::new()),
            rooms: Arc::new(DashMap::new()),
            history: Arc::new(RwLock::new(Vec::new())),
        }
    }

    pub async fn persist(&self) {}
}
