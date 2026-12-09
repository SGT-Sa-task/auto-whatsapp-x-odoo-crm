use tauri::{AppHandle, State};

use crate::{
    core::{config::save_connection_config as persist_connection_config, logger::log_shell},
    error::{AppError, AppResult},
    models::{ClientStatus, ConnectionConfig, HealthCheckResult},
    state::{build_initial_status, publish_status, run_connection_check, AppState},
};

#[tauri::command]
#[specta::specta]
pub fn get_client_status(state: State<'_, AppState>) -> AppResult<ClientStatus> {
    state
        .status
        .lock()
        .map(|s| s.clone())
        .map_err(|_| AppError::State("Failed to read client status".to_string()))
}

#[tauri::command]
#[specta::specta]
pub fn get_connection_config(state: State<'_, AppState>) -> AppResult<ConnectionConfig> {
    state.current_config()
}

#[tauri::command]
#[specta::specta]
pub fn save_connection_config(
    app: AppHandle,
    state: State<'_, AppState>,
    config: ConnectionConfig,
) -> AppResult<ConnectionConfig> {
    let saved = persist_connection_config(&state.paths.config_dir, &config)?;
    {
        let mut guard = state
            .config
            .lock()
            .map_err(|_| AppError::State("Failed to update config state".to_string()))?;
        *guard = saved.clone();
    }
    log_shell(
        &state.paths.logs_dir,
        "INFO",
        &format!(
            "Saved connection profile '{}' ({} -> {})",
            saved.profile_name, saved.environment, saved.server_url
        ),
    );
    let updated = build_initial_status(&state.paths, &saved);
    publish_status(&app, &state, &updated);
    Ok(saved)
}

#[tauri::command]
#[specta::specta]
pub fn test_connection(app: AppHandle) -> AppResult<HealthCheckResult> {
    Ok(run_connection_check(&app))
}
