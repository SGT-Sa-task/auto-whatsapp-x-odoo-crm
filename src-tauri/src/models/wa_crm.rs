use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;

fn de_odoo_string<'de, D>(deserializer: D) -> Result<String, D::Error>
where
    D: Deserializer<'de>,
{
    let val = Value::deserialize(deserializer)?;
    match val {
        Value::String(s) => Ok(s.trim().to_string()),
        Value::Number(n) => Ok(n.to_string()),
        _ => Ok(String::new()),
    }
}

fn de_odoo_many2one<'de, D>(deserializer: D) -> Result<Option<(i64, String)>, D::Error>
where
    D: Deserializer<'de>,
{
    let val = Value::deserialize(deserializer)?;
    if let Some(arr) = val.as_array() {
        if let Some(id) = arr.first().and_then(Value::as_i64) {
            let label = arr
                .get(1)
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim()
                .to_string();
            return Ok(Some((id, label)));
        }
    }
    Ok(None)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaCrmStageItem {
    pub id: i64,
    pub name: String,
    pub sequence: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaCrmAreaOption {
    pub key: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaCrmCampaignNode {
    pub id: i64,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaCrmMetadata {
    pub uid: i64,
    pub stages: Vec<WaCrmStageItem>,
    pub areas: Vec<WaCrmAreaOption>,
    pub campaign_nodes: Vec<WaCrmCampaignNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaCrmDealFilter {
    pub stage_ids: Vec<i64>,
    pub only_my_deals: bool,
    pub lead_area: String,
    pub campaign_node_id: Option<i64>,
    pub limit: u32,
    pub offset: u32,
}

/// Struct gốc giữ đúng 1-1 tên trường và cấu trúc response `crm.lead` từ Odoo (`load-deal.md`).
/// - Deserialize từ Odoo: nhận đúng `snake_case` (`partner_name`, `x_url_fb_profile`, ...) và chuyển `false` -> rỗng / `None`.
/// - Serialize qua IPC sang TypeScript: tự chuyển key sang `camelCase` (`partnerName`, `xUrlFbProfile`, ...).
/// - Khi cần mở rộng thêm trường ở struct khác trong Rust, nhúng qua `#[serde(flatten)] pub lead: WaCrmLead`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all(serialize = "camelCase"))]
pub struct WaCrmLead {
    pub id: i64,
    #[serde(default, deserialize_with = "de_odoo_string")]
    pub name: String,
    #[serde(default, deserialize_with = "de_odoo_string")]
    pub partner_name: String,
    #[serde(default, deserialize_with = "de_odoo_string")]
    pub contact_name: String,
    #[serde(default, deserialize_with = "de_odoo_string")]
    pub email_from: String,
    #[serde(default, deserialize_with = "de_odoo_string")]
    pub phone: String,
    #[serde(default, deserialize_with = "de_odoo_string")]
    pub website: String,
    #[serde(default, deserialize_with = "de_odoo_many2one")]
    pub stage_id: Option<(i64, String)>,
    #[serde(default, deserialize_with = "de_odoo_string")]
    pub x_url_fb_profile: String,
    #[serde(default, deserialize_with = "de_odoo_many2one")]
    pub sgt_area_campaign_node_id: Option<(i64, String)>,
    #[serde(default, deserialize_with = "de_odoo_string")]
    pub priority: String,
    #[serde(default, deserialize_with = "de_odoo_string")]
    pub description: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WaVerifyStatus {
    Valid,
    Invalid,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaVerifyItem {
    pub phone: String,
    pub normalized_phone: String,
    pub status: WaVerifyStatus,
    pub jid: Option<String>,
    pub provider: String,
    pub source: Option<String>,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaCheckerConfig {
    pub primary_provider: String,
    pub apify_base_url: String,
    pub apify_token: String,
    pub evolution_instance: String,
    pub only_whatsapp_users: bool,
    pub test_mode: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaGuardDealResult {
    pub deal_id: i64,
    pub allowed: bool,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaOutreachMedia {
    pub base64: String,
    pub file_name: String,
    pub mime_type: String,
    pub media_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaSendOutreachRequest {
    pub instance_name: String,
    pub number: String,
    pub text: String,
    pub media: Option<WaOutreachMedia>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaSendOutreachResult {
    pub number: String,
    pub instance_name: String,
    pub message_id: Option<String>,
    pub sent_with_media: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaSyncOdooRequest {
    pub deal_id: i64,
    pub note_message: String,
    pub target_stage_id: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaSyncOdooResult {
    pub deal_id: i64,
    pub mail_message_id: Option<i64>,
    pub stage_updated: bool,
    pub target_stage_id: Option<i64>,
    pub formatted_note: String,
}
