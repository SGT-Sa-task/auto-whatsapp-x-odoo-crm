use chrono::Utc;
use tauri::{AppHandle, Emitter, State};

use crate::{
    core::{chrome_profile_store, chrome_sidecar::TaskLane, fb_share_store, logger::log_shell},
    error::AppResult,
    models::{
        fb_share::{
            FbShareConfig, FbShareEvent, FbShareHistoryItem, FbShareRunOutcome, FbShareStoreData,
        },
        LogTier,
    },
    state::AppState,
};

const FB_SHARE_EVENT: &str = "fb-share:event";

fn emit_share_event(
    app: &AppHandle,
    profile_id: &str,
    kind: &str,
    level: &str,
    tier: LogTier,
    message: &str,
    is_duplicate: Option<bool>,
) {
    let _ = app.emit(
        FB_SHARE_EVENT,
        FbShareEvent {
            profile_id: profile_id.to_string(),
            kind: kind.to_string(),
            level: level.to_string(),
            tier,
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
pub fn fb_share_stop(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
) -> AppResult<()> {
    state.chrome_sidecar.request_fb_share_cancel();
    if state.chrome_sidecar.is_facebook_batch_owner("fb_share") {
        let _ = state
            .chrome_sidecar
            .stop_lane(&app, &profile_id, TaskLane::Facebook);
    }
    Ok(())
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

    sidecar.reset_fb_share_cancel();

    let start_msg = format!(
        "Em bắt đầu mở Fanpage {fanpage_url} bằng hồ sơ {} nhé.",
        profile.id
    );
    log_shell(&logs_dir, "INFO", &format!("[fb-share] {start_msg}"));
    emit_share_event(
        &app,
        &profile.id,
        "started",
        "INFO",
        LogTier::Normal,
        &start_msg,
        None,
    );

    tauri::async_runtime::spawn_blocking(move || {
        let _fb_batch_guard = match sidecar.acquire_facebook_batch(
            "fb_share",
            "FB Auto Share",
            || sidecar.is_fb_share_cancelled(),
            |holder| {
                let msg = format!(
                    "Em đang xếp hàng chờ tác vụ Facebook '{holder}' chạy xong..."
                );
                log_shell(&logs_dir, "INFO", &format!("[fb-share] {msg}"));
                emit_share_event(
                    &app_clone,
                    &profile.id,
                    "waiting_queue",
                    "INFO",
                    LogTier::Normal,
                    &msg,
                    None,
                );
            },
        ) {
            Some(g) => g,
            None => {
                let msg = "Em đã hủy tác vụ khi đang chờ hàng đợi Facebook.".to_string();
                log_shell(&logs_dir, "WARN", &format!("[fb-share] {msg}"));
                emit_share_event(
                    &app_clone,
                    &profile.id,
                    "completed",
                    "WARN",
                    LogTier::Milestone,
                    &msg,
                    None,
                );
                return Ok(FbShareRunOutcome {
                    item: FbShareHistoryItem {
                        id: format!("share-{}", Utc::now().timestamp_millis()),
                        fanpage_url,
                        profile_id: profile.id.clone(),
                        post_key: None,
                        post_url: None,
                        shared_post_url: None,
                        is_duplicate: false,
                        liked: false,
                        shared: false,
                        audience_public_verified: false,
                        status: "stopped".to_string(),
                        error: Some(msg),
                        error_code: Some("stopped".to_string()),
                        ran_at: Utc::now().to_rfc3339(),
                    },
                    duplicate_warning: None,
                });
            }
        };

        let profile_id_for_log = profile.id.clone();
        let app_for_log = app_clone.clone();
        let logs_dir_for_log = logs_dir.clone();

        let profile_id_for_pause = profile.id.clone();
        let app_for_pause = app_clone.clone();

        let result = match sidecar.run_fb_share_latest_blocking(
            &paths,
            &profile,
            &fanpage_url,
            1200,
            2500,
            move |level, msg| {
                log_shell(&logs_dir_for_log, level, &format!("[fb-share] {msg}"));
                emit_share_event(
                    &app_for_log,
                    &profile_id_for_log,
                    "log",
                    level,
                    LogTier::from_level(level),
                    msg,
                    None,
                );
            },
            move |reason| {
                emit_share_event(
                    &app_for_pause,
                    &profile_id_for_pause,
                    "paused_for_human",
                    "WARN",
                    LogTier::Milestone,
                    &format!("Em đang tạm dừng chờ anh/chị thao tác thủ công ({reason})."),
                    None,
                );
            },
        ) {
            Ok(res) => res,
            Err(err) => {
                log_shell(
                    &logs_dir,
                    "ERROR",
                    &format!("[fb-share] run_fb_share_latest_blocking failed: {err}"),
                );
                emit_share_event(
                    &app_clone,
                    &profile.id,
                    "completed",
                    "ERROR",
                    LogTier::Milestone,
                    &err.to_string(),
                    None,
                );
                return Err(err);
            }
        };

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
                "Lưu ý: bài {label} đã có trong lịch sử chia sẻ trước đó, em vẫn tiếp tục thực hiện ạ."
            );
            log_shell(&logs_dir, "WARN", &format!("[fb-share] {msg}"));
            emit_share_event(
                &app_clone,
                &profile.id,
                "duplicate_warning",
                "WARN",
                LogTier::Milestone,
                &msg,
                Some(true),
            );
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
            "Em đã thích và chia sẻ công khai bài viết mới nhất xong rồi ạ.".to_string()
        } else {
            item.error
                .clone()
                .unwrap_or_else(|| "Em chưa chia sẻ xong bài viết này ạ.".to_string())
        };
        let done_level = if item.status == "success" { "INFO" } else { "ERROR" };
        log_shell(&logs_dir, done_level, &format!("[fb-share] {done_msg}"));
        emit_share_event(
            &app_clone,
            &profile.id,
            "completed",
            done_level,
            LogTier::Milestone,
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
