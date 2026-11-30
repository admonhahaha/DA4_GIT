use std::collections::HashMap;
use std::sync::Arc;

use axum::{
    extract::{Path, State},
    http::StatusCode,
    Json,
};
use chrono::Utc;
use rusqlite::params;
use tokio::sync::RwLock;
use uuid::Uuid;

use crate::models::{CreateRoomRequest, HistorySummary, MeetingHistoryItem, RoomInfo};
use crate::state::{AppState, RoomState};

pub async fn create_room(
    State(state): State<AppState>,
    Json(req): Json<CreateRoomRequest>,
) -> Json<RoomInfo> {
    let raw = Uuid::new_v4().to_string();
    let room_code = format!("meet-{}-2026", &raw[..4]);
    let now = Utc::now();
    let title = if req.title.trim().is_empty() {
        "Cuộc họp trực tuyến mới".to_string()
    } else {
        req.title.trim().to_string()
    };

    state.sqlite.with_conn(|conn| {
        let _ = conn.execute(
            "INSERT INTO rooms (room_code, title, host_id, host_name, passcode, is_locked, require_approval, status, started_at, duration_minutes)
             VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, 'active', ?7, 1)",
            params![
                room_code,
                title,
                req.host_id,
                req.host_name,
                req.passcode,
                i32::from(req.require_approval),
                now.to_rfc3339()
            ],
        );
        let _ = conn.execute(
            "INSERT OR IGNORE INTO room_participants (room_code, user_id, user_name, role, joined_at)
             VALUES (?1, ?2, ?3, 'host', ?4)",
            params![room_code, req.host_id, req.host_name, now.to_rfc3339()],
        );
    });

    let room = RoomState {
        room_code: room_code.clone(),
        title: title.clone(),
        host_id: req.host_id.clone(),
        host_name: req.host_name.clone(),
        passcode: req.passcode.clone(),
        is_locked: false,
        require_approval: req.require_approval,
        created_at: now.to_rfc3339(),
        started_at_ts: now.timestamp(),
        max_participants: 1,
        participant_names: vec![req.host_name.clone()],
        peers: HashMap::new(),
        pending: HashMap::new(),
        chat_history: Vec::new(),
        whiteboard: Vec::new(),
    };
    state.rooms.insert(room_code.clone(), Arc::new(RwLock::new(room)));

    Json(RoomInfo {
        room_code,
        title,
        host_id: req.host_id,
        host_name: req.host_name,
        is_locked: false,
        require_approval: req.require_approval,
        has_passcode: req.passcode.is_some(),
        created_at: now.to_rfc3339(),
        participant_count: 1,
    })
}

pub async fn get_room(
    State(state): State<AppState>,
    Path(room_code): Path<String>,
) -> Result<Json<RoomInfo>, (StatusCode, String)> {
    let row = state.sqlite.with_conn(|conn| {
        conn.query_row(
            "SELECT room_code, title, host_id, host_name, is_locked, require_approval, passcode, started_at FROM rooms WHERE room_code = ?1",
            params![room_code],
            |r| {
                Ok(RoomInfo {
                    room_code: r.get(0)?,
                    title: r.get(1)?,
                    host_id: r.get(2)?,
                    host_name: r.get(3)?,
                    is_locked: r.get::<_, i32>(4)? != 0,
                    require_approval: r.get::<_, i32>(5)? != 0,
                    has_passcode: r.get::<_, Option<String>>(6)?.is_some(),
                    created_at: r.get(7)?,
                    participant_count: 1,
                })
            },
        )
    });

    row.map(Json)
        .map_err(|_| (StatusCode::NOT_FOUND, "Không tìm thấy phòng họp".into()))
}

pub async fn get_history(State(state): State<AppState>) -> Json<HistorySummary> {
    let items: Vec<MeetingHistoryItem> = state.sqlite.with_conn(|conn| {
        let mut stmt = conn
            .prepare("SELECT room_code, title, host_id, host_name, started_at, ended_at, duration_minutes, status FROM rooms ORDER BY started_at DESC")
            .unwrap();
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, Option<String>>(5)?,
                    r.get::<_, u64>(6)?,
                    r.get::<_, String>(7)?,
                ))
            })
            .unwrap();

        let mut list = Vec::new();
        for row in rows.flatten() {
            let mut p_stmt = conn
                .prepare("SELECT user_name FROM room_participants WHERE room_code = ?1")
                .unwrap();
            let names: Vec<String> = p_stmt
                .query_map(params![row.0], |pr| pr.get(0))
                .unwrap()
                .flatten()
                .collect();
            let msg_count: usize = conn
                .query_row(
                    "SELECT COUNT(*) FROM messages WHERE room_code = ?1",
                    params![row.0],
                    |mr| mr.get(0),
                )
                .unwrap_or(0);

            list.push(MeetingHistoryItem {
                room_code: row.0,
                title: row.1,
                host_id: row.2,
                host_name: row.3,
                started_at: row.4,
                ended_at: row.5,
                duration_minutes: row.6,
                max_participants: names.len().max(1),
                participant_names: names,
                message_count: msg_count,
                status: row.7,
            });
        }
        list
    });

    let total_meetings = items.len();
    let active_meetings = items.iter().filter(|i| i.status == "active").count();
    let total_minutes: u64 = items.iter().map(|i| i.duration_minutes).sum();
    let avg_participants = if total_meetings > 0 {
        let sum: usize = items.iter().map(|i| i.max_participants).sum();
        (sum as f64 / total_meetings as f64).round()
    } else {
        0.0
    };

    Json(HistorySummary {
        total_meetings,
        active_meetings,
        total_minutes,
        avg_participants,
        items,
    })
}
