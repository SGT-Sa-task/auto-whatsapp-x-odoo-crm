use tauri::{AppHandle, State};

use crate::{
    core::{chrome_profile_store, logger::log_shell},
    error::{AppError, AppResult},
    models::auto_crm_deal::{WaSendTextRequest, WaSendTextResult},
    state::AppState,
};

const WHATSAPP_WEB_URL: &str = "https://web.whatsapp.com/";

#[tauri::command]
pub fn auto_crm_wa_open_login(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
) -> AppResult<()> {
    let clean_profile_id = profile_id.trim();
    if clean_profile_id.is_empty() {
        return Err(AppError::Validation(
            "Vui lòng chọn Chrome Profile trước khi mở WhatsApp Web.".to_string(),
        ));
    }

    let profile = chrome_profile_store::get_profile(&state.paths.config_dir, clean_profile_id)?;
    state.chrome_sidecar.start_manual_session(
        &app,
        &state.paths,
        &profile,
        Some(WHATSAPP_WEB_URL.to_string()),
    )
}

#[tauri::command]
pub async fn auto_crm_wa_send_text(
    state: State<'_, AppState>,
    request: WaSendTextRequest,
) -> AppResult<WaSendTextResult> {
    let profile_id = request.profile_id.trim().to_string();
    if profile_id.is_empty() {
        return Err(AppError::Validation(
            "Vui lòng chọn Chrome Profile trước khi gửi WhatsApp.".to_string(),
        ));
    }
    let phone = request.phone.trim().to_string();
    if phone.is_empty() {
        return Err(AppError::Validation(
            "Số điện thoại không được để trống.".to_string(),
        ));
    }
    let text = request.text.trim().to_string();
    if text.is_empty() {
        return Err(AppError::Validation(
            "Nội dung tin nhắn không được để trống.".to_string(),
        ));
    }

    let profile = chrome_profile_store::get_profile(&state.paths.config_dir, &profile_id)?;
    let paths = state.paths.clone();
    let sidecar = state.chrome_sidecar.clone();
    let logs_dir = state.paths.logs_dir.clone();

    let result = tauri::async_runtime::spawn_blocking(move || {
        sidecar.run_wa_send_text_blocking(
            &paths,
            &profile,
            &phone,
            &text,
            move |level, msg| {
                log_shell(&logs_dir, level, &format!("[auto-crm-lead-deal] {msg}"));
            },
        )
    })
    .await
    .map_err(|e| AppError::Other(format!("Lỗi tác vụ gửi WhatsApp: {e}")))??;

    Ok(result)
}
