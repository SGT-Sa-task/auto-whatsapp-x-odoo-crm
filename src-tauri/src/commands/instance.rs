use serde_json::{json, Value};
use tauri::State;

use crate::{
    core::{
        client::{
            request_evolution_api, request_evolution_api_with_key, resolve_instance,
            send_text_message,
        },
        logger::log_shell,
    },
    error::{AppError, AppResult},
    state::AppState,
};

#[tauri::command]
pub fn list_instances(state: State<'_, AppState>) -> AppResult<Value> {
    let cfg = state.current_config()?;
    request_evolution_api(&cfg, "GET", "/instance/all", None)
}

#[tauri::command]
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
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let generated_token = format!("evogo_{:x}_{:x}", nanos, std::process::id());
    let payload = json!({
        "name": clean,
        "token": generated_token
    });
    let created = request_evolution_api(&cfg, "POST", "/instance/create", Some(payload))?;

    if qrcode.unwrap_or(true) {
        if let Ok((_id, token)) = resolve_instance(&cfg, clean) {
            let _ = request_evolution_api_with_key(
                &cfg.server_url,
                &token,
                "POST",
                "/instance/connect",
                Some(json!({ "immediate": true })),
            );
            if let Ok(qr_resp) = request_evolution_api_with_key(
                &cfg.server_url,
                &token,
                "GET",
                "/instance/qr",
                None,
            ) {
                return Ok(qr_resp);
            }
        }
    }

    Ok(created)
}

#[tauri::command]
pub fn connect_instance(state: State<'_, AppState>, instance_name: String) -> AppResult<Value> {
    let cfg = state.current_config()?;
    let (_id, token) = resolve_instance(&cfg, &instance_name)?;
    let conn_resp = request_evolution_api_with_key(
        &cfg.server_url,
        &token,
        "POST",
        "/instance/connect",
        Some(json!({ "immediate": true })),
    )?;

    // Evolution Go returns QR on GET /instance/qr once connecting
    if conn_resp.get("qrcode").is_none() && conn_resp.get("base64").is_none() {
        if let Ok(qr_resp) = request_evolution_api_with_key(
            &cfg.server_url,
            &token,
            "GET",
            "/instance/qr",
            None,
        ) {
            return Ok(qr_resp);
        }
    }

    Ok(conn_resp)
}

#[tauri::command]
pub fn get_instance_status(state: State<'_, AppState>, instance_name: String) -> AppResult<Value> {
    let cfg = state.current_config()?;
    let (_id, token) = resolve_instance(&cfg, &instance_name)?;
    request_evolution_api_with_key(&cfg.server_url, &token, "GET", "/instance/status", None)
}

#[tauri::command]
pub fn logout_instance(state: State<'_, AppState>, instance_name: String) -> AppResult<Value> {
    let cfg = state.current_config()?;
    let (_id, token) = resolve_instance(&cfg, &instance_name)?;
    request_evolution_api_with_key(&cfg.server_url, &token, "DELETE", "/instance/logout", None)
}

#[tauri::command]
pub fn delete_instance(state: State<'_, AppState>, instance_name: String) -> AppResult<Value> {
    let cfg = state.current_config()?;
    let (id, _token) = resolve_instance(&cfg, &instance_name)?;
    request_evolution_api(&cfg, "DELETE", &format!("/instance/delete/{id}"), None)
}

#[tauri::command]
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
