mod db;
mod models;
mod routes;
mod state;
mod ws;

use axum::{
    routing::{get, post, put},
    Router,
};
use tower_http::{
    cors::{Any, CorsLayer},
    services::ServeDir,
};

use crate::state::AppState;

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt::init();

    let state = AppState::new();
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let app = Router::new()
        .route("/api/health", get(routes::health))
        .route("/api/auth/register", post(routes::auth::register))
        .route("/api/auth/login", post(routes::auth::login))
        .route("/api/users/:user_id", put(routes::auth::update_profile))
        .route("/api/rooms", post(routes::rooms::create_room))
        .route("/api/rooms/:room_code", get(routes::rooms::get_room))
        .route("/api/history", get(routes::rooms::get_history))
        .route("/api/schedules", get(routes::collab::list_schedules).post(routes::collab::create_schedule))
        .route("/ws/:room_code", get(ws::ws_handler))
        .fallback_service(ServeDir::new("../public"))
        .layer(cors)
        .with_state(state);

    let addr = "0.0.0.0:8080";
    println!("NovaMeet Rust Backend (Modular + SQLite) listening on http://{addr}");
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("Failed to bind port 8080");
    axum::serve(listener, app).await.unwrap();
}
