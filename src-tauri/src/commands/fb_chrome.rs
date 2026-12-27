use tauri::{AppHandle, State};

use crate::{
    core::fb_profile_store,
    error::{AppError, AppResult},
    models::fb_chrome::{CreateFbProfileInput, FbProfile, FbTaskConfig},
    state::AppState,
};

#[tauri::command]
pub fn fb_list_profiles(state: State<'_, AppState>) -> AppResult<Vec<FbProfile>> {
    let mut profiles = fb_profile_store::load_profiles(&state.paths.config_dir)?;
    let active = state.fb_sidecar.active_statuses();
    for p in &mut profiles {
        if let Some(status) = active.get(&p.id) {
            p.status = status.clone();
        }
    }
    Ok(profiles)
}

#[tauri::command]
pub fn fb_create_profile(
    state: State<'_, AppState>,
    input: CreateFbProfileInput,
) -> AppResult<FbProfile> {
    fb_profile_store::create_profile(
        &state.paths.config_dir,
        &state.paths.chrome_profiles_dir,
        input,
    )
}

#[tauri::command]
pub fn fb_delete_profile(state: State<'_, AppState>, profile_id: String) -> AppResult<()> {
    let active = state.fb_sidecar.active_statuses();
    if active.contains_key(&profile_id) {
        return Err(AppError::State(
            "Stop the running Chrome session before deleting this profile".to_string(),
        ));
    }
    fb_profile_store::delete_profile(&state.paths.config_dir, &profile_id)
}

#[tauri::command]
pub fn fb_open_manual(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
    url: Option<String>,
) -> AppResult<()> {
    let profile = fb_profile_store::get_profile(&state.paths.config_dir, &profile_id)?;
    state
        .fb_sidecar
        .start_manual_session(&app, &state.paths, &profile, url)
}

#[tauri::command]
pub fn fb_run_task(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
    task: FbTaskConfig,
) -> AppResult<()> {
    let profile = fb_profile_store::get_profile(&state.paths.config_dir, &profile_id)?;
    state
        .fb_sidecar
        .start_task_session(&app, &state.paths, &profile, &task)
}

#[tauri::command]
pub fn fb_resume_task(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
) -> AppResult<()> {
    state.fb_sidecar.resume_profile(&app, &profile_id)
}

#[tauri::command]
pub fn fb_stop_task(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
) -> AppResult<()> {
    state.fb_sidecar.stop_profile(&app, &profile_id)
}

#[tauri::command]
pub fn fb_show_window(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
) -> AppResult<()> {
    state.fb_sidecar.show_window(&app, &profile_id)
}

#[tauri::command]
pub fn fb_close_browser(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
) -> AppResult<()> {
    state.fb_sidecar.close_browser(&app, &profile_id)
}
