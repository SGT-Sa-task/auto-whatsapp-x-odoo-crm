use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct OdooConnectionConfig {
    pub url: String,
    pub database: String,
    pub username: String,
    pub api_key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct OdooDealFilter {
    pub stage_id: Option<i64>,
    pub lead_area: String,
    pub campaign_node_id: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct OdooStageItem {
    pub id: i64,
    pub name: String,
    pub sequence: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct OdooAreaOption {
    pub key: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct OdooCampaignNode {
    pub id: i64,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct OdooTestResult {
    pub ok: bool,
    pub message: String,
    pub uid: Option<i64>,
    pub user_display_name: Option<String>,
    pub stages: Option<Vec<OdooStageItem>>,
    pub areas: Option<Vec<OdooAreaOption>>,
    pub campaign_nodes: Option<Vec<OdooCampaignNode>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct WaCheckResult {
    pub exists: bool,
    pub jid: Option<String>,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CrmDeal {
    pub id: i64,
    pub name: String,
    pub partner_name: String,
    pub customer_name: String,
    pub email: String,
    pub phone: String,
    pub country_phone_code: Option<i64>,
    pub normalized_phone: String,
    pub stage_id: i64,
    pub stage_name: String,
    pub booth: String,
    pub expected_revenue: f64,
    pub selected: bool,
    pub assigned_instance: String,
    pub wa_status: String,
    pub send_status: String,
    pub last_error: Option<String>,
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct OdooUpdateResult {
    pub ok: bool,
    pub message: String,
}

