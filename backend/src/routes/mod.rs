pub mod auth;
pub mod collab;
pub mod rooms;

pub async fn health() -> &'static str {
    "NovaMeet Rust Backend (Modular + SQLite) is running"
}
