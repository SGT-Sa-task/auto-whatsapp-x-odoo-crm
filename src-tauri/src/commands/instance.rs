use serde_json::{json, Value};
use tauri::State;

use crate::{
    core::{
        client::{request_evolution_api, send_text_message},
        logger::log_shell,
    },
    error::{AppError, AppResult},
    state::AppState,
};

#[tauri::command]
#[specta::specta]
pub fn list_instances(state: State<'_, AppState>) -> AppResult<Value> {
    let cfg = state.current_config()?;
    request_evolution_api(&cfg, "GET", "/instance/fetchInstances", None)
}

#[tauri::command]
#[specta::specta]
pub fn create_instance(
    state: State<'_, AppState>,
    instance_name: String,
    qrcode: Option<bool>,
) -> AppResult<Value> {
    let clean = instance_name.trim();
    if clean.is_empty() {
        return Err(AppError::Validation(
            "Instance name cannot be empty".to_string(),
        ));
    }
    let cfg = state.current_config()?;
    let payload = json!({
        "instanceName": clean,
        "qrcode": qrcode.unwrap_or(true),
        "integration": "WHATSAPP-BAILEYS"
    });
    request_evolution_api(&cfg, "POST", "/instance/create", Some(payload))
}

#[tauri::command]
#[specta::specta]
pub fn connect_instance(state: State<'_, AppState>, instance_name: String) -> AppResult<Value> {
    let cfg = state.current_config()?;
    request_evolution_api(
        &cfg,
        "GET",
        &format!("/instance/connect/{}", instance_name.trim()),
        None,
    )
}

#[tauri::command]
#[specta::specta]
pub fn get_instance_status(state: State<'_, AppState>, instance_name: String) -> AppResult<Value> {
    let cfg = state.current_config()?;
    request_evolution_api(
        &cfg,
        "GET",
        &format!("/instance/connectionState/{}", instance_name.trim()),
        None,
    )
}

#[tauri::command]
#[specta::specta]
pub fn logout_instance(state: State<'_, AppState>, instance_name: String) -> AppResult<Value> {
    let cfg = state.current_config()?;
    request_evolution_api(
        &cfg,
        "DELETE",
        &format!("/instance/logout/{}", instance_name.trim()),
        None,
    )
}

#[tauri::command]
#[specta::specta]
pub fn delete_instance(state: State<'_, AppState>, instance_name: String) -> AppResult<Value> {
    let cfg = state.current_config()?;
    request_evolution_api(
        &cfg,
        "DELETE",
        &format!("/instance/delete/{}", instance_name.trim()),
        None,
    )
}

#[tauri::command]
#[specta::specta]
pub fn send_test_message(
    state: State<'_, AppState>,
    instance_name: String,
    number: String,
    text: String,
) -> AppResult<Value> {
    let cfg = state.current_config()?;
    let result = send_text_message(&cfg, &instance_name, &number, &text)?;
    log_shell(
        &state.paths.logs_dir,
        "INFO",
        &format!("Sent test message via instance '{}'", instance_name.trim()),
    );
    Ok(result)
}
