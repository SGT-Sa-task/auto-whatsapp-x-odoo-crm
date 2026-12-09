use serde_json::{json, Value};
use tauri::State;

use crate::{
    core::{
        client::{request_evolution_api, send_text_message},
        logger::log_shell,
        odoo_client,
    },
    error::{AppError, AppResult},
    models::crm::{
        CrmDeal, OdooConnectionConfig, OdooDealFilter, OdooTestResult, OdooUpdateResult,
        WaCheckResult,
    },
    state::AppState,
};

#[tauri::command]
#[specta::specta]
pub fn odoo_test_connection(config: OdooConnectionConfig) -> AppResult<OdooTestResult> {
    odoo_client::test_connection_and_metadata(&config)
}

#[tauri::command]
#[specta::specta]
pub fn odoo_fetch_deals(
    config: OdooConnectionConfig,
    filter: OdooDealFilter,
) -> AppResult<Vec<CrmDeal>> {
    odoo_client::fetch_deals(&config, &filter)
}

#[tauri::command]
#[specta::specta]
pub fn odoo_update_deal(
    config: OdooConnectionConfig,
    deal_id: i64,
    note: String,
    target_stage_id: Option<i64>,
) -> AppResult<OdooUpdateResult> {
    odoo_client::update_deal(&config, deal_id, &note, target_stage_id)
}

#[tauri::command]
#[specta::specta]
pub fn wa_check_number(
    state: State<'_, AppState>,
    instance_name: String,
    phone: String,
) -> AppResult<WaCheckResult> {
    let clean_inst = instance_name.trim();
    let clean_phone = phone.trim();
    if clean_inst.is_empty() || clean_phone.is_empty() {
        return Err(AppError::Validation(
            "Instance name và số điện thoại không được để trống".to_string(),
        ));
    }

    let cfg = state.current_config()?;
    let payload = json!({ "numbers": [clean_phone] });
    let resp = request_evolution_api(
        &cfg,
        "POST",
        &format!("/chat/whatsappNumbers/{clean_inst}"),
        Some(payload),
    )?;

    if let Some(first) = resp.as_array().and_then(|arr| arr.first()) {
        let exists = first
            .get("exists")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let jid = first
            .get("jid")
            .and_then(Value::as_str)
            .map(|s| s.to_string());
        return Ok(WaCheckResult {
            exists,
            jid,
            message: if exists {
                None
            } else {
                Some("Số chưa đăng ký WhatsApp".to_string())
            },
        });
    }

    Ok(WaCheckResult {
        exists: false,
        jid: None,
        message: Some("Evolution API không trả về kết quả kiểm tra số".to_string()),
    })
}

#[tauri::command]
#[specta::specta]
pub fn wa_send_message(
    state: State<'_, AppState>,
    instance_name: String,
    phone: String,
    text: String,
) -> AppResult<Value> {
    let clean_inst = instance_name.trim();
    let clean_phone = phone.trim();
    if clean_inst.is_empty() || clean_phone.is_empty() || text.trim().is_empty() {
        return Err(AppError::Validation(
            "Instance, số điện thoại và nội dung tin nhắn không được để trống".to_string(),
        ));
    }

    let cfg = state.current_config()?;
    let res = send_text_message(&cfg, clean_inst, clean_phone, &text)?;
    log_shell(
        &state.paths.logs_dir,
        "INFO",
        &format!("CRM sent WhatsApp via '{clean_inst}' to '{clean_phone}'"),
    );
    Ok(res)
}
