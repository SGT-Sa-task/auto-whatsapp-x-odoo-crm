use std::fmt;

use serde::{Deserialize, Serialize};

pub const ENV_LOCAL_DOCKER: &str = "local-docker";
pub const ENV_VPS: &str = "vps";

/// Persistent connection profile stored in `%LOCALAPPDATA%\AutoWhatsApp\config\client.json`.
#[derive(Clone, Serialize, Deserialize, PartialEq, Eq, specta::Type)]
pub struct ConnectionConfig {
    pub server_url: String,
    pub api_key: String,
    pub profile_name: String,
    pub environment: String,
}

impl Default for ConnectionConfig {
    fn default() -> Self {
        Self {
            server_url: "http://127.0.0.1:8080".to_string(),
            api_key: String::new(),
            profile_name: "Local Docker".to_string(),
            environment: ENV_LOCAL_DOCKER.to_string(),
        }
    }
}

impl fmt::Debug for ConnectionConfig {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ConnectionConfig")
            .field("server_url", &self.server_url)
            .field(
                "api_key",
                &if self.api_key.is_empty() {
                    "[EMPTY]"
                } else {
                    "[REDACTED]"
                },
            )
            .field("profile_name", &self.profile_name)
            .field("environment", &self.environment)
            .finish()
    }
}
