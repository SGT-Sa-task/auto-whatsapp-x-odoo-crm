use tauri::{AppHandle, State};

use crate::{
    core::chrome_profile_store,
    error::{AppError, AppResult},
    models::chrome_playwright::{ChromeProfile, ChromeTaskConfig, CreateChromeProfileInput},
    state::AppState,
};

#[tauri::command]
pub fn chrome_list_profiles(state: State<'_, AppState>) -> AppResult<Vec<ChromeProfile>> {
    let mut profiles = chrome_profile_store::load_profiles(&state.paths.config_dir)?;
    let active = state.chrome_sidecar.active_statuses();
    for p in &mut profiles {
        if let Some(status) = active.get(&p.id) {
            p.status = status.clone();
        }
    }
    Ok(profiles)
}

#[tauri::command]
pub fn chrome_create_profile(
    state: State<'_, AppState>,
    input: CreateChromeProfileInput,
) -> AppResult<ChromeProfile> {
    chrome_profile_store::create_profile(
        &state.paths.config_dir,
        &state.paths.chrome_profiles_dir,
        input,
    )
}

#[tauri::command]
pub fn chrome_delete_profile(state: State<'_, AppState>, profile_id: String) -> AppResult<()> {
    let active = state.chrome_sidecar.active_statuses();
    if active.contains_key(&profile_id) {
        return Err(AppError::State(
            "Stop the running Chrome session before deleting this profile".to_string(),
        ));
    }
    chrome_profile_store::delete_profile(&state.paths.config_dir, &profile_id)
}

#[tauri::command]
pub fn chrome_open_manual(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
    url: Option<String>,
) -> AppResult<()> {
    let profile = chrome_profile_store::get_profile(&state.paths.config_dir, &profile_id)?;
    state
        .chrome_sidecar
        .start_manual_session(&app, &state.paths, &profile, url)
}

#[tauri::command]
pub fn chrome_run_task(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
    task: ChromeTaskConfig,
) -> AppResult<()> {
    let profile = chrome_profile_store::get_profile(&state.paths.config_dir, &profile_id)?;
    state
        .chrome_sidecar
        .start_task_session(&app, &state.paths, &profile, &task)
}

#[tauri::command]
pub fn chrome_resume_task(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
) -> AppResult<()> {
    state.chrome_sidecar.resume_profile(&app, &profile_id)
}

#[tauri::command]
pub fn chrome_stop_task(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
) -> AppResult<()> {
    state.chrome_sidecar.stop_profile(&app, &profile_id)
}

#[tauri::command]
pub fn chrome_show_window(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
) -> AppResult<()> {
    state.chrome_sidecar.show_window(&app, &profile_id)
}

#[tauri::command]
pub fn chrome_close_browser(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
) -> AppResult<()> {
    state.chrome_sidecar.close_browser(&app, &profile_id)
}
