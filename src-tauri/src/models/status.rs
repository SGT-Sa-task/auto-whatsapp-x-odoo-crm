use serde::{Deserialize, Serialize};

/// Visibility/importance tier shared by bot log events across backend and UI.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum LogTier {
    Milestone,
    #[default]
    Normal,
    Debug,
}

impl LogTier {
    /// Derives a sensible default tier from a raw log level string.
    pub fn from_level(level: &str) -> Self {
        let upper = level.trim().to_ascii_uppercase();
        if upper == "DEBUG" || upper == "TRACE" {
            Self::Debug
        } else if matches!(upper.as_str(), "WARN" | "WARNING" | "ERROR" | "ERR" | "PAUSED") {
            Self::Milestone
        } else {
            Self::Normal
        }
    }
}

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
