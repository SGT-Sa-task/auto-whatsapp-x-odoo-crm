use tauri::{AppHandle, Emitter, State};

use crate::{
    core::{
        odoo_auth::{
            clear_s360_session, load_s360_auth_config, load_s360_session, login_with_password,
            save_s360_auth_config, save_s360_session,
        },
        sgt_comment_odoo, sgt_comment_orchestrator, sgt_comment_store,
    },
    error::{AppError, AppResult},
    models::{
        auth::OdooAuthConfig,
        sgt_comment::{
            PendingCommentTask, RunHistoryEntry, RunSnapshot, SgtCommentEvent,
            SgtCommentRunOptions, SgtCommentTask,
        },
    },
    state::AppState,
};

fn current_sgt_creds(state: &AppState) -> AppResult<(String, String, String)> {
    let base_url = state.odoo_auth_config.url.clone();
    let session = state
        .auth_session
        .lock()
        .map_err(|_| AppError::State("Không khóa được auth_session".to_string()))?
        .clone()
        .ok_or_else(|| AppError::Auth("Bạn chưa đăng nhập Odoo SGT".to_string()))?;
    Ok((base_url, session.session_id, format!("uid_{}", session.uid)))
}

#[tauri::command]
pub fn sgt_comment_get_snapshot(state: State<'_, AppState>) -> RunSnapshot {
    state.sgt_comment_orchestrator.current_snapshot()
}

#[tauri::command]
pub fn sgt_comment_list_tasks(state: State<'_, AppState>) -> AppResult<Vec<SgtCommentTask>> {
    let (base_url, session_id, _) = current_sgt_creds(&state)?;
    sgt_comment_odoo::fetch_my_tasks(&base_url, &session_id, 1)
}

#[tauri::command]
pub fn sgt_comment_list_pending(state: State<'_, AppState>) -> AppResult<Vec<PendingCommentTask>> {
    let (base_url, _, username) = current_sgt_creds(&state)?;
    sgt_comment_store::list_pending(&state.paths.config_dir, &base_url, &username)
}

#[tauri::command]
pub fn sgt_comment_list_history(state: State<'_, AppState>) -> AppResult<Vec<RunHistoryEntry>> {
    sgt_comment_store::list_history(&state.paths.config_dir)
}

#[tauri::command]
pub fn sgt_comment_start_run(
    app: AppHandle,
    state: State<'_, AppState>,
    options: SgtCommentRunOptions,
) -> AppResult<RunSnapshot> {
    state.sgt_comment_orchestrator.start_run(&app, options)
}

#[tauri::command]
pub fn sgt_comment_stop_run(app: AppHandle, state: State<'_, AppState>) -> AppResult<()> {
    state.sgt_comment_orchestrator.request_stop(&app)
}

#[tauri::command]
pub fn sgt_comment_resume_run(app: AppHandle, state: State<'_, AppState>) -> AppResult<()> {
    state.sgt_comment_orchestrator.resume_human_pause(&app)
}

#[tauri::command]
pub fn sgt_comment_resume_pending(app: AppHandle, task_id: i64) -> AppResult<()> {
    sgt_comment_orchestrator::resume_pending_task(&app, task_id)
}

#[tauri::command]
pub fn sgt_comment_clear_pending(
    app: AppHandle,
    state: State<'_, AppState>,
    task_id: i64,
) -> AppResult<bool> {
    let (base_url, _, username) = current_sgt_creds(&state)?;
    let removed =
        sgt_comment_store::remove_pending(&state.paths.config_dir, &base_url, &username, task_id)?;
    let _ = app.emit("sgt-comment://event", SgtCommentEvent::PendingChanged);
    Ok(removed)
}

#[derive(serde::Serialize)]
pub struct S360StatusDto {
    pub url: String,
    pub database: String,
    pub logged_in: bool,
    pub uid: Option<i64>,
}

#[tauri::command]
pub fn sgt_comment_s360_status(state: State<'_, AppState>) -> AppResult<S360StatusDto> {
    let cfg = load_s360_auth_config(&state.paths.config_dir);
    let sess = load_s360_session(&state.paths.config_dir)?;
    Ok(S360StatusDto {
        url: cfg.url,
        database: cfg.database,
        logged_in: sess.is_some(),
        uid: sess.map(|s| s.uid),
    })
}

#[tauri::command]
pub fn sgt_comment_s360_login(
    state: State<'_, AppState>,
    url: String,
    database: String,
    login: String,
    password: String,
) -> AppResult<S360StatusDto> {
    let cfg = save_s360_auth_config(&state.paths.config_dir, &OdooAuthConfig { url, database })?;
    let sess = login_with_password(&cfg, &login, &password)?;
    save_s360_session(&state.paths.config_dir, &sess)?;
    Ok(S360StatusDto {
        url: cfg.url,
        database: cfg.database,
        logged_in: true,
        uid: Some(sess.uid),
    })
}

#[tauri::command]
pub fn sgt_comment_s360_logout(state: State<'_, AppState>) -> AppResult<()> {
    clear_s360_session(&state.paths.config_dir)
}
