use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FbProfile {
    pub id: String,
    pub name: String,
    pub user_data_dir: String,
    pub notes: String,
    pub daily_limit: u32,
    pub actions_today: u32,
    pub last_run_date: Option<String>,
    pub status: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateFbProfileInput {
    pub name: String,
    #[serde(default)]
    pub notes: String,
    pub daily_limit: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FbTaskConfig {
    pub action: String,
    #[serde(default)]
    pub target_url: Option<String>,
    #[serde(default)]
    pub content: Option<String>,
    pub min_delay_ms: Option<u64>,
    pub max_delay_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FbChromeEvent {
    pub profile_id: String,
    pub event_type: String,
    pub level: String,
    pub message: String,
    pub url: Option<String>,
    pub reason: Option<String>,
    pub actions_executed: Option<u32>,
    pub timestamp: String,
}
