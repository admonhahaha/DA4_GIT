use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use rusqlite::Connection;

#[derive(Clone)]
pub struct SqlitePool {
    conn: Arc<Mutex<Connection>>,
}

impl SqlitePool {
    pub fn open_local() -> Self {
        let db_dir = PathBuf::from("../database");
        let _ = fs::create_dir_all(&db_dir);
        let db_path = db_dir.join("novameet.sqlite");
        let schema_path = db_dir.join("schema.sql");

        let conn = Connection::open(&db_path).expect("Không thể mở tệp SQLite database/novameet.sqlite");
        let _ = conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");

        if let Ok(schema) = fs::read_to_string(&schema_path) {
            let _ = conn.execute_batch(&schema);
        }

        Self {
            conn: Arc::new(Mutex::new(conn)),
        }
    }

    pub fn with_conn<F, R>(&self, f: F) -> R
    where
        F: FnOnce(&Connection) -> R,
    {
        let guard = self.conn.lock().expect("SQLite mutex poisoned");
        f(&guard)
    }
}
