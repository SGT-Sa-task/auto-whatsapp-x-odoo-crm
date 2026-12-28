use serde::{Deserialize, Serialize};

/// Serializable application directory summary exposed to the UI.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppPathsSummary {
    pub dev_mode: bool,
    pub config_dir: String,
    pub logs_dir: String,
    pub temp_dir: String,
}

/// Recent client log snapshot returned to the Desktop UI.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecentLogs {
    pub shell: String,
}
