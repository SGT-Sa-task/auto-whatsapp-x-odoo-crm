use core::fmt;

use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, specta::Type)]
pub struct OdooAuthConfig {
    pub url: String,
    pub database: String,
}

#[derive(Clone, Serialize, Deserialize, specta::Type)]
pub struct OdooSession {
    pub uid: i64,
    pub session_id: String,
    pub db: String,
}

impl fmt::Debug for OdooSession {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        fn render_safe_session_id(session_id: &String) -> String {
            if session_id.is_empty() {
                "[EMPTY]".to_string()
            } else {
                "[REDACTED]".to_string()
            }
        }
        f.debug_struct("OdooSession")
            .field("uid", &self.uid)
            .field("session_id", &render_safe_session_id(&self.session_id))
            .field("db", &self.db)
            .finish()
    }
}

#[derive(Serialize, Deserialize, Clone, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AuthUserInfo {
    pub uid: i64,
    pub name: String,
    pub login: String, // username hay email trong odoo response từ web controller
}
