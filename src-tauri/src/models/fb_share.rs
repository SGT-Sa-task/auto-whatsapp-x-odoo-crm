use serde::{Deserialize, Serialize};

use crate::models::LogTier;

/// Persisted configuration for FB Auto Share (single fanpage + single profile).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FbShareConfig {
    #[serde(default)]
    pub fanpage_url: String,
    #[serde(default)]
    pub profile_id: String,
}

/// One persisted record of a share run.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FbShareHistoryItem {
    pub id: String,
    pub fanpage_url: String,
    pub profile_id: String,
    pub post_key: Option<String>,
    pub post_url: Option<String>,
    #[serde(default)]
    pub shared_post_url: Option<String>,
    pub is_duplicate: bool,
    pub liked: bool,
    pub shared: bool,
    pub audience_public_verified: bool,
    pub status: String,
    pub error: Option<String>,
    pub error_code: Option<String>,
    pub ran_at: String,
}

/// Full JSON file payload stored at `<config_dir>/fb_share.json`.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FbShareStoreData {
    #[serde(default)]
    pub config: FbShareConfig,
    #[serde(default)]
    pub history: Vec<FbShareHistoryItem>,
}

/// Structured result returned by the Playwright sidecar for `fb_share_latest`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SidecarShareResult {
    pub status: String,
    pub post_url: Option<String>,
    #[serde(default)]
    pub shared_post_url: Option<String>,
    pub post_key: Option<String>,
    pub liked: bool,
    pub shared: bool,
    pub audience_public_verified: bool,
    pub error: Option<String>,
    pub error_code: Option<String>,
}

/// Response returned to the UI after running `fb_share_run_latest`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FbShareRunOutcome {
    pub item: FbShareHistoryItem,
    pub duplicate_warning: Option<String>,
}

/// Live progress/log event emitted on `fb-share:event`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FbShareEvent {
    pub profile_id: String,
    pub kind: String,
    pub level: String,
    #[serde(default)]
    pub tier: LogTier,
    pub message: String,
    pub is_duplicate: Option<bool>,
    pub timestamp: String,
}
