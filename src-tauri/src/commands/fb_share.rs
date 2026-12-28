use chrono::Utc;
use tauri::{AppHandle, Emitter, State};

use crate::{
    core::{chrome_profile_store, fb_share_store, logger::log_shell},
    error::AppResult,
    models::fb_share::{
        FbShareConfig, FbShareEvent, FbShareHistoryItem, FbShareRunOutcome, FbShareStoreData,
    },
    state::AppState,
};

const FB_SHARE_EVENT: &str = "fb-share:event";

fn emit_share_event(
    app: &AppHandle,
    profile_id: &str,
    kind: &str,
    level: &str,
    message: &str,
    is_duplicate: Option<bool>,
) {
    let _ = app.emit(
        FB_SHARE_EVENT,
        FbShareEvent {
            profile_id: profile_id.to_string(),
            kind: kind.to_string(),
            level: level.to_string(),
            message: message.to_string(),
            is_duplicate,
            timestamp: Utc::now().to_rfc3339(),
        },
    );
}

#[tauri::command]
pub fn fb_share_get_state(state: State<'_, AppState>) -> AppResult<FbShareStoreData> {
    fb_share_store::load_store(&state.paths.config_dir)
}

#[tauri::command]
pub fn fb_share_save_config(
    state: State<'_, AppState>,
    config: FbShareConfig,
) -> AppResult<FbShareConfig> {
    fb_share_store::save_config(&state.paths.config_dir, config)
}

#[tauri::command]
pub fn fb_share_clear_history(state: State<'_, AppState>) -> AppResult<()> {
    fb_share_store::clear_history(&state.paths.config_dir)
}

#[tauri::command]
pub async fn fb_share_run_latest(
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<FbShareRunOutcome> {
    let store = fb_share_store::load_store(&state.paths.config_dir)?;
    let fanpage_url = fb_share_store::validate_fanpage_url(&store.config.fanpage_url)?;
    let profile_id = store.config.profile_id.trim().to_string();
    let profile = chrome_profile_store::get_profile(&state.paths.config_dir, &profile_id)?;
    let previous_history = store.history;

    let paths = state.paths.clone();
    let sidecar = state.chrome_sidecar.clone();
    let app_clone = app.clone();
    let logs_dir = state.paths.logs_dir.clone();
    let config_dir = state.paths.config_dir.clone();

    emit_share_event(
        &app,
        &profile.id,
        "started",
        "INFO",
        &format!("Bắt đầu mở Fanpage: {fanpage_url}"),
        None,
    );

    tauri::async_runtime::spawn_blocking(move || {
        let profile_id_for_log = profile.id.clone();
        let app_for_log = app_clone.clone();
        let logs_dir_for_log = logs_dir.clone();

        let profile_id_for_pause = profile.id.clone();
        let app_for_pause = app_clone.clone();

        let result = sidecar.run_fb_share_latest_blocking(
            &paths,
            &profile,
            &fanpage_url,
            1200,
            2500,
            move |level, msg| {
                log_shell(&logs_dir_for_log, level, &format!("[fb-share] {msg}"));
                emit_share_event(&app_for_log, &profile_id_for_log, "log", level, msg, None);
            },
            move |reason| {
                emit_share_event(
                    &app_for_pause,
                    &profile_id_for_pause,
                    "paused_for_human",
                    "WARN",
                    &format!("Tạm dừng chờ thao tác thủ công ({reason})"),
                    None,
                );
            },
        )?;

        let is_duplicate = fb_share_store::is_duplicate_post(
            &previous_history,
            result.post_key.as_deref(),
            result.post_url.as_deref(),
        );

        let duplicate_warning = if is_duplicate {
            let label = result
                .post_url
                .as_deref()
                .or(result.post_key.as_deref())
                .unwrap_or("bài viết này");
            let msg = format!(
                "Cảnh báo trùng lặp: {label} đã có trong lịch sử share trước đó, nhưng hệ thống vẫn tiếp tục đăng/share."
            );
            log_shell(&logs_dir, "WARN", &format!("[fb-share] {msg}"));
            emit_share_event(&app_clone, &profile.id, "duplicate_warning", "WARN", &msg, Some(true));
            Some(msg)
        } else {
            None
        };

        let mut actions_count = 0u32;
        if result.liked {
            actions_count += 1;
        }
        if result.shared {
            actions_count += 1;
        }
        if actions_count > 0 {
            let _ = chrome_profile_store::record_actions(&config_dir, &profile.id, actions_count);
        }

        let item = FbShareHistoryItem {
            id: format!("share-{}", Utc::now().timestamp_millis()),
            fanpage_url,
            profile_id: profile.id.clone(),
            post_key: result.post_key,
            post_url: result.post_url,
            shared_post_url: result.shared_post_url,
            is_duplicate,
            liked: result.liked,
            shared: result.shared,
            audience_public_verified: result.audience_public_verified,
            status: result.status.clone(),
            error: result.error.clone(),
            error_code: result.error_code.clone(),
            ran_at: Utc::now().to_rfc3339(),
        };

        fb_share_store::record_history_item(&config_dir, item.clone())?;

        let done_msg = if item.status == "success" {
            "Hoàn tất Like & Share công khai bài viết mới nhất.".to_string()
        } else {
            item.error
                .clone()
                .unwrap_or_else(|| "Không thể hoàn tất chia sẻ bài viết.".to_string())
        };
        let done_level = if item.status == "success" { "INFO" } else { "ERROR" };
        emit_share_event(
            &app_clone,
            &profile.id,
            "completed",
            done_level,
            &done_msg,
            Some(is_duplicate),
        );

        Ok(FbShareRunOutcome {
            item,
            duplicate_warning,
        })
    })
    .await
    .map_err(|e| crate::error::AppError::Other(format!("fb_share task failed: {e}")))?
}
