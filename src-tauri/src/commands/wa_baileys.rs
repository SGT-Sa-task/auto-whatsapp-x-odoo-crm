use std::time::Duration;

use tauri::{AppHandle, State};

use crate::{
    core::{logger::log_shell, wa_baileys_sidecar::default_wa_baileys_auth_dir},
    error::{AppError, AppResult},
    models::wa_baileys::{WaBaileysLogoutResult, WaBaileysStatus},
    state::AppState,
};

const COMMAND_TIMEOUT: Duration = Duration::from_secs(10);

/// Khởi động listener `wa-baileys` chỉ đọc cho một `account_id` duy nhất và gửi lệnh `connect`.
#[tauri::command]
pub async fn wa_baileys_connect(
    app: AppHandle,
    state: State<'_, AppState>,
    account_id: String,
) -> AppResult<()> {
    let trimmed = account_id.trim().to_string();
    let auth_dir = default_wa_baileys_auth_dir(&state.paths, &trimmed)?;
    let paths = state.paths.clone();
    let manager = state.wa_baileys.clone();

    log_shell(
        &paths.logs_dir,
        "INFO",
        &format!("[wa-baileys] Connect requested for account '{trimmed}'"),
    );

    tauri::async_runtime::spawn_blocking(move || {
        manager.connect(Some(app), &paths, &trimmed, &auth_dir)
    })
    .await
    .map_err(|e| AppError::State(format!("wa_baileys_connect task failed: {e}")))?
}

/// Lấy trạng thái hiện tại của tài khoản `wa-baileys` đang hoạt động (hoặc `idle` nếu chưa chạy).
#[tauri::command]
pub async fn wa_baileys_status(state: State<'_, AppState>) -> AppResult<WaBaileysStatus> {
    let paths = state.paths.clone();
    let manager = state.wa_baileys.clone();
    tauri::async_runtime::spawn_blocking(move || manager.status(&paths, COMMAND_TIMEOUT))
        .await
        .map_err(|e| AppError::State(format!("wa_baileys_status task failed: {e}")))?
}

/// Đăng xuất tài khoản `wa-baileys` đang hoạt động và xóa thư mục xác thực cục bộ.
#[tauri::command]
pub async fn wa_baileys_logout(state: State<'_, AppState>) -> AppResult<WaBaileysLogoutResult> {
    let logs_dir = state.paths.logs_dir.clone();
    let manager = state.wa_baileys.clone();

    let result = tauri::async_runtime::spawn_blocking(move || manager.logout(COMMAND_TIMEOUT))
        .await
        .map_err(|e| AppError::State(format!("wa_baileys_logout task failed: {e}")))??;

    if result.ok {
        log_shell(
            &logs_dir,
            "INFO",
            "[wa-baileys] Logged out and cleared auth state.",
        );
    }

    Ok(result)
}

/// Đóng tiến trình `wa-baileys` đang chạy nhưng vẫn giữ lại phiên đăng nhập trên đĩa.
#[tauri::command]
pub async fn wa_baileys_close(state: State<'_, AppState>) -> AppResult<()> {
    let logs_dir = state.paths.logs_dir.clone();
    let manager = state.wa_baileys.clone();

    tauri::async_runtime::spawn_blocking(move || manager.close())
        .await
        .map_err(|e| AppError::State(format!("wa_baileys_close task failed: {e}")))??;

    log_shell(
        &logs_dir,
        "INFO",
        "[wa-baileys] Listener closed (session kept).",
    );
    Ok(())
}
