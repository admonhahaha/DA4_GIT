use axum::{
    extract::{Path, State},
    http::StatusCode,
    Json,
};
use chrono::Utc;
use rusqlite::params;
use uuid::Uuid;

use crate::models::{AuthResponse, LoginRequest, RegisterRequest, UpdateProfileRequest, UserPublic};
use crate::state::AppState;

pub async fn register(
    State(state): State<AppState>,
    Json(req): Json<RegisterRequest>,
) -> Result<Json<AuthResponse>, (StatusCode, String)> {
    let email = req.email.trim().to_lowercase();
    if email.is_empty() || req.password.len() < 4 {
        return Err((StatusCode::BAD_REQUEST, "Email hoặc mật khẩu không hợp lệ".into()));
    }

    let id = format!("u-{}", &Uuid::new_v4().to_string()[..8]);
    let now = Utc::now().to_rfc3339();
    let full_name = req.full_name.trim().to_string();
    let mssv = req.student_code.clone().unwrap_or_default();

    let inserted = state.sqlite.with_conn(|conn| {
        conn.execute(
            "INSERT INTO users (id, full_name, email, password_hash, mssv, avatar_color, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, '#2563eb', ?6)",
            params![id, full_name, email, req.password, mssv, now],
        )
    });

    if inserted.is_err() {
        return Err((StatusCode::CONFLICT, "Email này đã được đăng ký".into()));
    }

    Ok(Json(AuthResponse {
        token: format!("tok-{}", Uuid::new_v4()),
        user: UserPublic {
            id,
            full_name,
            email,
            student_code: req.student_code,
            avatar_color: "#2563eb".into(),
        },
    }))
}

pub async fn login(
    State(state): State<AppState>,
    Json(req): Json<LoginRequest>,
) -> Result<Json<AuthResponse>, (StatusCode, String)> {
    let email = req.email.trim().to_lowercase();
    let found = state.sqlite.with_conn(|conn| {
        conn.query_row(
            "SELECT id, full_name, email, password_hash, mssv, avatar_color FROM users WHERE email = ?1",
            params![email],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, String>(5)?,
                ))
            },
        )
    });

    let Ok((id, full_name, db_email, pw, mssv, avatar_color)) = found else {
        return Err((StatusCode::UNAUTHORIZED, "Sai email hoặc mật khẩu".into()));
    };

    if pw != req.password {
        return Err((StatusCode::UNAUTHORIZED, "Sai email hoặc mật khẩu".into()));
    }

    Ok(Json(AuthResponse {
        token: format!("tok-{}", Uuid::new_v4()),
        user: UserPublic {
            id,
            full_name,
            email: db_email,
            student_code: if mssv.is_empty() { None } else { Some(mssv) },
            avatar_color,
        },
    }))
}

pub async fn update_profile(
    State(state): State<AppState>,
    Path(user_id): Path<String>,
    Json(req): Json<UpdateProfileRequest>,
) -> Result<Json<UserPublic>, (StatusCode, String)> {
    let color = req.avatar_color.unwrap_or_else(|| "#2563eb".into());
    let mssv = req.student_code.clone().unwrap_or_default();

    let updated = state.sqlite.with_conn(|conn| {
        conn.execute(
            "UPDATE users SET full_name = ?1, mssv = ?2, avatar_color = ?3 WHERE id = ?4",
            params![req.full_name.trim(), mssv, color, user_id],
        )?;
        conn.query_row(
            "SELECT email FROM users WHERE id = ?1",
            params![user_id],
            |r| r.get::<_, String>(0),
        )
    });

    let Ok(email) = updated else {
        return Err((StatusCode::NOT_FOUND, "Không tìm thấy người dùng".into()));
    };

    Ok(Json(UserPublic {
        id: user_id,
        full_name: req.full_name,
        email,
        student_code: req.student_code,
        avatar_color: color,
    }))
}
