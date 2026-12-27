use tauri::State;

use crate::{
    core::{logger::log_shell, odoo_web_client, wa_checker, wa_outreach},
    error::{AppError, AppResult},
    models::{
        auth::{OdooAuthConfig, OdooSession},
        wa_crm::{
            WaCheckerConfig, WaCrmDealFilter, WaCrmLead, WaCrmMetadata, WaGuardDealResult,
            WaSendOutreachRequest, WaSendOutreachResult, WaSyncOdooRequest, WaSyncOdooResult,
            WaVerifyItem,
        },
    },
    state::AppState,
};

fn snapshot_auth_context(state: &State<'_, AppState>) -> AppResult<(OdooAuthConfig, OdooSession)> {
    let cfg = state.odoo_auth_config.clone();
    let session = {
        let guard = state
            .auth_session
            .lock()
            .map_err(|_| AppError::State("Không thể đọc trạng thái phiên Odoo".to_string()))?;
        guard.clone()
    };

    let Some(active_session) = session else {
        return Err(AppError::Auth(
            "Chưa có phiên đăng nhập Odoo hoạt động. Vui lòng đăng nhập lại.".to_string(),
        ));
    };

    Ok((cfg, active_session))
}

#[tauri::command]
pub async fn wa_crm_load_metadata(state: State<'_, AppState>) -> AppResult<WaCrmMetadata> {
    let (cfg, session) = snapshot_auth_context(&state)?;

    tauri::async_runtime::spawn_blocking(move || odoo_web_client::load_metadata(&cfg, &session))
        .await
        .map_err(|e| AppError::Other(format!("Lỗi tác vụ tải metadata Odoo: {e}")))?
}

#[tauri::command]
pub async fn wa_crm_fetch_deals(
    state: State<'_, AppState>,
    filter: WaCrmDealFilter,
) -> AppResult<Vec<WaCrmLead>> {
    let (cfg, session) = snapshot_auth_context(&state)?;

    tauri::async_runtime::spawn_blocking(move || {
        odoo_web_client::fetch_deals(&cfg, &session, &filter)
    })
    .await
    .map_err(|e| AppError::Other(format!("Lỗi tác vụ tải danh sách CRM Deals: {e}")))?
}

#[tauri::command]
pub async fn wa_crm_verify_numbers(
    state: State<'_, AppState>,
    numbers: Vec<String>,
    config: WaCheckerConfig,
) -> AppResult<Vec<WaVerifyItem>> {
    let evo_cfg = state.current_config()?;
    let env_path = state.paths.workspace_env_path();
    let logs_dir = state.paths.logs_dir.clone();
    let count = numbers.len();

    let result = tauri::async_runtime::spawn_blocking(move || {
        wa_checker::verify_numbers_with_fallback(&numbers, &config, &evo_cfg, env_path.as_deref())
    })
    .await
    .map_err(|e| AppError::Other(format!("Lỗi tác vụ kiểm tra số WhatsApp: {e}")))??;

    log_shell(
        &logs_dir,
        "INFO",
        &format!(
            "WA CRM verified {count} numbers (returned {} items)",
            result.len()
        ),
    );

    Ok(result)
}

#[tauri::command]
pub async fn wa_crm_guard_deal(
    state: State<'_, AppState>,
    deal_id: i64,
    allowed_stage_ids: Vec<i64>,
    only_my_deals: bool,
) -> AppResult<WaGuardDealResult> {
    let (cfg, session) = snapshot_auth_context(&state)?;

    tauri::async_runtime::spawn_blocking(move || {
        wa_outreach::guard_deal_via_session(
            &cfg,
            &session,
            deal_id,
            &allowed_stage_ids,
            only_my_deals,
        )
    })
    .await
    .map_err(|e| AppError::Other(format!("Lỗi tác vụ kiểm tra điều kiện Deal: {e}")))?
}

#[tauri::command]
pub async fn wa_crm_send_outreach(
    state: State<'_, AppState>,
    request: WaSendOutreachRequest,
) -> AppResult<WaSendOutreachResult> {
    let evo_cfg = state.current_config()?;
    let logs_dir = state.paths.logs_dir.clone();

    let result = tauri::async_runtime::spawn_blocking(move || {
        wa_outreach::send_outreach_message(&evo_cfg, &request)
    })
    .await
    .map_err(|e| AppError::Other(format!("Lỗi tác vụ gửi tin nhắn WhatsApp: {e}")))??;

    log_shell(
        &logs_dir,
        "INFO",
        &format!(
            "WA CRM outreach sent via '{}' (media={})",
            result.instance_name, result.sent_with_media
        ),
    );

    Ok(result)
}

#[tauri::command]
pub async fn wa_crm_sync_outreach_odoo(
    state: State<'_, AppState>,
    request: WaSyncOdooRequest,
) -> AppResult<WaSyncOdooResult> {
    let (cfg, session) = snapshot_auth_context(&state)?;
    let logs_dir = state.paths.logs_dir.clone();

    let result = tauri::async_runtime::spawn_blocking(move || {
        wa_outreach::sync_deal_odoo_via_session(&cfg, &session, &request)
    })
    .await
    .map_err(|e| AppError::Other(format!("Lỗi tác vụ đồng bộ Odoo: {e}")))??;

    log_shell(
        &logs_dir,
        "INFO",
        &format!(
            "WA CRM synced deal #{} to Odoo (note_id={:?}, stage={:?})",
            result.deal_id, result.mail_message_id, result.target_stage_id
        ),
    );

    Ok(result)
}
