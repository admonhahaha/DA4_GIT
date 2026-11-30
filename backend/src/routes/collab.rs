use axum::{extract::State, Json};
use chrono::Utc;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::state::AppState;

#[derive(Debug, Serialize, Deserialize)]
pub struct ScheduleItem {
    pub id: String,
    pub room_code: String,
    pub title: String,
    pub host_id: String,
    pub meeting_date: String,
    pub meeting_time: String,
    pub guest_emails: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateScheduleReq {
    pub title: String,
    pub host_id: String,
    pub meeting_date: String,
    pub meeting_time: String,
    pub guest_emails: Option<String>,
}

pub async fn list_schedules(State(state): State<AppState>) -> Json<Vec<ScheduleItem>> {
    let list = state.sqlite.with_conn(|conn| {
        let mut stmt = conn
            .prepare("SELECT id, room_code, title, host_id, meeting_date, meeting_time, guest_emails FROM schedules ORDER BY meeting_date ASC")
            .unwrap();
        stmt.query_map([], |r| {
            Ok(ScheduleItem {
                id: r.get(0)?,
                room_code: r.get(1)?,
                title: r.get(2)?,
                host_id: r.get(3)?,
                meeting_date: r.get(4)?,
                meeting_time: r.get(5)?,
                guest_emails: r.get(6)?,
            })
        })
        .unwrap()
        .flatten()
        .collect()
    });
    Json(list)
}

pub async fn create_schedule(
    State(state): State<AppState>,
    Json(req): Json<CreateScheduleReq>,
) -> Json<ScheduleItem> {
    let id = format!("sc-{}", &Uuid::new_v4().to_string()[..8]);
    let room_code = format!("meet-{}-2026", &Uuid::new_v4().to_string()[..4]);
    let guests = req.guest_emails.unwrap_or_default();
    let now = Utc::now().to_rfc3339();

    state.sqlite.with_conn(|conn| {
        let _ = conn.execute(
            "INSERT INTO schedules (id, room_code, title, host_id, meeting_date, meeting_time, guest_emails, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![id, room_code, req.title, req.host_id, req.meeting_date, req.meeting_time, guests, now],
        );
    });

    Json(ScheduleItem {
        id,
        room_code,
        title: req.title,
        host_id: req.host_id,
        meeting_date: req.meeting_date,
        meeting_time: req.meeting_time,
        guest_emails: guests,
    })
}
