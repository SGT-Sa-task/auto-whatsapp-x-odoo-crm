use serde::{Deserialize, Serialize};

/// Serializable thin-client directory summary exposed to the UI.
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct AppPathsSummary {
    pub dev_mode: bool,
    pub config_dir: String,
    pub logs_dir: String,
    pub temp_dir: String,
}

/// Snapshot of client connection state returned to the UI and emitted via events.
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct ClientStatus {
    pub connected: bool,
    pub authenticated: bool,
    pub server_url: String,
    pub profile_name: String,
    pub environment: String,
    pub has_api_key: bool,
    pub server_version: Option<String>,
    pub latency_ms: Option<u64>,
    pub message: String,
    pub paths: AppPathsSummary,
}

/// Result of checking connectivity & API key authentication against Evolution API.
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct HealthCheckResult {
    pub reachable: bool,
    pub authenticated: bool,
    pub status_code: u16,
    pub version: Option<String>,
    pub latency_ms: u64,
    pub message: String,
}

/// Recent client log snapshot returned to the Desktop UI.
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct RecentLogs {
    pub shell: String,
}
