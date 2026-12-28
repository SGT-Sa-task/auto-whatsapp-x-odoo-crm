use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaSendTextRequest {
    pub profile_id: String,
    pub phone: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaSendTextResult {
    pub status: String,
    pub normalized_phone: Option<String>,
    pub error: Option<String>,
    pub error_code: Option<String>,
}
