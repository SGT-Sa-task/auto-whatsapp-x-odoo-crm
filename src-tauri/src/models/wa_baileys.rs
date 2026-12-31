use serde::Serialize;

/// DTO trạng thái hiện tại của tài khoản `wa-baileys` trả về cho Frontend.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WaBaileysStatus {
    pub active_account_id: Option<String>,
    pub saved_account_id: Option<String>,
    pub status: String,
    pub phone: Option<String>,
}

/// DTO kết quả đăng xuất `wa-baileys` trả về cho Frontend.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WaBaileysLogoutResult {
    pub ok: bool,
    pub error: Option<String>,
}
