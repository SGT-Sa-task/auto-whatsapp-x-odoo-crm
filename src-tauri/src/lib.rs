mod client;
mod config;
mod logger;
mod paths;

use crate::client::{request_evolution_api, send_text_message, test_connection as probe_connection, HealthCheckResult};
use crate::config::{
    load_connection_config, save_connection_config as persist_connection_config, ConnectionConfig,
};
use crate::logger::{log_shell, read_log_tail, RecentLogs};
use crate::paths::{AppPaths, AppPathsSummary};
use serde::Serialize;
use serde_json::{json, Value};
use std::path::Path;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::menu::{MenuBuilder, MenuItem, MenuItemBuilder, PredefinedMenuItem};
use tauri::tray::{TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, WindowEvent};

/// Snapshot of client connection state returned to the UI and emitted via events.
#[derive(Debug, Clone, Serialize)]
pub struct ClientStatus {
    pub connected: bool,
    pub authenticated: bool,
    pub server_url: String,
    pub profile_name: String,
    pub environment: String,
    pub has_api_key: bool,
    pub server_version: Option<String>,
    pub latency_ms: Option<u64>,
    pub message: String,
    pub paths: AppPathsSummary,
}

struct AppState {
    paths: AppPaths,
    config: Arc<Mutex<ConnectionConfig>>,
    status: Arc<Mutex<ClientStatus>>,
    status_item: Arc<Mutex<Option<MenuItem<tauri::Wry>>>>,
    is_quitting: Arc<AtomicBool>,
}

fn build_initial_status(paths: &AppPaths, cfg: &ConnectionConfig) -> ClientStatus {
    ClientStatus {
        connected: false,
        authenticated: false,
        server_url: cfg.server_url.clone(),
        profile_name: cfg.profile_name.clone(),
        environment: cfg.environment.clone(),
        has_api_key: !cfg.api_key.trim().is_empty(),
        server_version: None,
        latency_ms: None,
        message: "Not checked yet".to_string(),
        paths: paths.summary(),
    }
}

fn format_tray_status(status: &ClientStatus) -> String {
    if status.connected && status.authenticated {
        format!("Status: Connected ({})", status.profile_name)
    } else if status.connected {
        "Status: Reachable (Check API Key)".to_string()
    } else {
        "Status: Disconnected".to_string()
    }
}

fn publish_status(app: &AppHandle, state: &AppState, status: &ClientStatus) {
    if let Ok(mut guard) = state.status.lock() {
        *guard = status.clone();
    }
    if let Ok(guard) = state.status_item.lock() {
        if let Some(ref item) = *guard {
            let _ = item.set_text(format_tray_status(status));
        }
    }
    let _ = app.emit("client-status", status);
}

fn show_or_focus_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn toggle_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        if window.is_visible().unwrap_or(false) {
            let _ = window.hide();
        } else {
            show_or_focus_main(app);
        }
    }
}

fn open_folder_in_os(dir: &Path) -> Result<(), String> {
    std::fs::create_dir_all(dir)
        .map_err(|e| format!("Failed to create logs folder {}: {e}", dir.display()))?;

    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = Command::new("explorer.exe");
        c.arg(dir);
        c
    };

    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = Command::new("open");
        c.arg(dir);
        c
    };

    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = {
        let mut c = Command::new("xdg-open");
        c.arg(dir);
        c
    };

    cmd.spawn()
        .map(|_| ())
        .map_err(|e| format!("Failed to open {}: {e}", dir.display()))
}

fn run_connection_check(app: &AppHandle) -> HealthCheckResult {
    let state = app.state::<AppState>();
    let cfg = state
        .config
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default();

    let result = match probe_connection(&cfg) {
        Ok(res) => res,
        Err(err) => HealthCheckResult {
            reachable: false,
            authenticated: false,
            status_code: 0,
            version: None,
            latency_ms: 0,
            message: err,
        },
    };

    let next_status = ClientStatus {
        connected: result.reachable,
        authenticated: result.authenticated,
        server_url: cfg.server_url.clone(),
        profile_name: cfg.profile_name.clone(),
        environment: cfg.environment.clone(),
        has_api_key: !cfg.api_key.trim().is_empty(),
        server_version: result.version.clone(),
        latency_ms: Some(result.latency_ms),
        message: result.message.clone(),
        paths: state.paths.summary(),
    };

    log_shell(
        &state.paths.logs_dir,
        if result.authenticated { "INFO" } else { "WARN" },
        &format!(
            "Connection check [{} | {}]: reachable={}, auth={}, msg={}",
            cfg.environment, cfg.server_url, result.reachable, result.authenticated, result.message
        ),
    );
    publish_status(app, &state, &next_status);
    result
}

fn current_config(state: &State<'_, AppState>) -> Result<ConnectionConfig, String> {
    state
        .config
        .lock()
        .map(|g| g.clone())
        .map_err(|_| "Failed to lock connection config".to_string())
}

#[tauri::command]
fn get_client_status(state: State<'_, AppState>) -> Result<ClientStatus, String> {
    state
        .status
        .lock()
        .map(|s| s.clone())
        .map_err(|_| "Failed to read client status".to_string())
}

#[tauri::command]
fn get_connection_config(state: State<'_, AppState>) -> Result<ConnectionConfig, String> {
    current_config(&state)
}

#[tauri::command]
fn save_connection_config(
    app: AppHandle,
    state: State<'_, AppState>,
    config: ConnectionConfig,
) -> Result<ConnectionConfig, String> {
    let saved = persist_connection_config(&state.paths.config_dir, &config)?;
    {
        let mut guard = state
            .config
            .lock()
            .map_err(|_| "Failed to update config state".to_string())?;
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
fn test_connection(app: AppHandle) -> Result<HealthCheckResult, String> {
    Ok(run_connection_check(&app))
}

#[tauri::command]
fn list_instances(state: State<'_, AppState>) -> Result<Value, String> {
    let cfg = current_config(&state)?;
    request_evolution_api(&cfg, "GET", "/instance/fetchInstances", None)
}

#[tauri::command]
fn create_instance(
    state: State<'_, AppState>,
    instance_name: String,
    qrcode: Option<bool>,
) -> Result<Value, String> {
    let clean = instance_name.trim();
    if clean.is_empty() {
        return Err("Instance name cannot be empty".to_string());
    }
    let cfg = current_config(&state)?;
    let payload = json!({
        "instanceName": clean,
        "qrcode": qrcode.unwrap_or(true),
        "integration": "WHATSAPP-BAILEYS"
    });
    request_evolution_api(&cfg, "POST", "/instance/create", Some(payload))
}

#[tauri::command]
fn connect_instance(state: State<'_, AppState>, instance_name: String) -> Result<Value, String> {
    let cfg = current_config(&state)?;
    request_evolution_api(
        &cfg,
        "GET",
        &format!("/instance/connect/{}", instance_name.trim()),
        None,
    )
}

#[tauri::command]
fn get_instance_status(state: State<'_, AppState>, instance_name: String) -> Result<Value, String> {
    let cfg = current_config(&state)?;
    request_evolution_api(
        &cfg,
        "GET",
        &format!("/instance/connectionState/{}", instance_name.trim()),
        None,
    )
}

#[tauri::command]
fn logout_instance(state: State<'_, AppState>, instance_name: String) -> Result<Value, String> {
    let cfg = current_config(&state)?;
    request_evolution_api(
        &cfg,
        "DELETE",
        &format!("/instance/logout/{}", instance_name.trim()),
        None,
    )
}

#[tauri::command]
fn delete_instance(state: State<'_, AppState>, instance_name: String) -> Result<Value, String> {
    let cfg = current_config(&state)?;
    request_evolution_api(
        &cfg,
        "DELETE",
        &format!("/instance/delete/{}", instance_name.trim()),
        None,
    )
}

#[tauri::command]
fn send_test_message(
    state: State<'_, AppState>,
    instance_name: String,
    number: String,
    text: String,
) -> Result<Value, String> {
    let cfg = current_config(&state)?;
    let result = send_text_message(&cfg, &instance_name, &number, &text)?;
    log_shell(
        &state.paths.logs_dir,
        "INFO",
        &format!("Sent test message via instance '{}'", instance_name.trim()),
    );
    Ok(result)
}

#[tauri::command]
fn get_recent_logs(state: State<'_, AppState>, max_lines: Option<usize>) -> Result<RecentLogs, String> {
    let limit = max_lines.unwrap_or(100).clamp(10, 500);
    Ok(RecentLogs {
        shell: read_log_tail(&state.paths.logs_dir.join("shell.log"), limit),
    })
}

#[tauri::command]
fn open_logs_folder(state: State<'_, AppState>) -> Result<(), String> {
    open_folder_in_os(&state.paths.logs_dir)
}

#[tauri::command]
fn quit_app(app: AppHandle) -> Result<(), String> {
    app.state::<AppState>()
        .is_quitting
        .store(true, Ordering::SeqCst);
    app.exit(0);
    Ok(())
}

/// Entrypoint for the Auto-WhatsApp Tauri v2 Thin Client.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            show_or_focus_main(app);
        }))
        .setup(|app| {
            let paths = AppPaths::resolve()
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;
            paths
                .ensure_dirs()
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;

            let env_path = paths.workspace_env_path();
            let config = load_connection_config(&paths.config_dir, env_path.as_deref())
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;
            let initial_status = build_initial_status(&paths, &config);

            log_shell(
                &paths.logs_dir,
                "INFO",
                &format!(
                    "Auto-WhatsApp Thin Client started (dev_mode={}, target={})",
                    paths.dev_mode, config.server_url
                ),
            );

            let status_item = MenuItemBuilder::with_id("status", format_tray_status(&initial_status))
                .enabled(false)
                .build(app)?;
            let show_item =
                MenuItemBuilder::with_id("show_hide", "Show / Hide Window").build(app)?;
            let check_item =
                MenuItemBuilder::with_id("test_conn", "Test Connection").build(app)?;
            let logs_item =
                MenuItemBuilder::with_id("open_logs", "Open Logs Folder").build(app)?;
            let quit_item = MenuItemBuilder::with_id("quit", "Quit").build(app)?;

            let sep1 = PredefinedMenuItem::separator(app)?;
            let sep2 = PredefinedMenuItem::separator(app)?;

            let menu = MenuBuilder::new(app)
                .items(&[
                    &status_item,
                    &sep1,
                    &show_item,
                    &check_item,
                    &logs_item,
                    &sep2,
                    &quit_item,
                ])
                .build()?;

            let icon = app
                .default_window_icon()
                .cloned()
                .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::NotFound, "Missing app icon"))?;

            TrayIconBuilder::new()
                .icon(icon)
                .tooltip("Auto-WhatsApp Thin Client")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show_hide" => toggle_main_window(app),
                    "test_conn" => {
                        let handle = app.clone();
                        std::thread::spawn(move || {
                            let _ = run_connection_check(&handle);
                        });
                    }
                    "open_logs" => {
                        let state = app.state::<AppState>();
                        let _ = open_folder_in_os(&state.paths.logs_dir);
                    }
                    "quit" => {
                        app.state::<AppState>()
                            .is_quitting
                            .store(true, Ordering::SeqCst);
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::DoubleClick { .. } = event {
                        show_or_focus_main(tray.app_handle());
                    }
                })
                .build(app)?;

            app.manage(AppState {
                paths,
                config: Arc::new(Mutex::new(config)),
                status: Arc::new(Mutex::new(initial_status)),
                status_item: Arc::new(Mutex::new(Some(status_item))),
                is_quitting: Arc::new(AtomicBool::new(false)),
            });

            // Initial non-blocking connection check on startup
            let app_handle = app.handle().clone();
            std::thread::spawn(move || {
                let _ = run_connection_check(&app_handle);
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.app_handle().state::<AppState>();
                if !state.is_quitting.load(Ordering::SeqCst) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_client_status,
            get_connection_config,
            save_connection_config,
            test_connection,
            list_instances,
            create_instance,
            connect_instance,
            get_instance_status,
            logout_instance,
            delete_instance,
            send_test_message,
            get_recent_logs,
            open_logs_folder,
            quit_app,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Auto-WhatsApp Thin Client")
        .run(|app, event| {
            if let RunEvent::ExitRequested { api, .. } = event {
                let state = app.state::<AppState>();
                if !state.is_quitting.load(Ordering::SeqCst) {
                    api.prevent_exit();
                }
            }
        });
}
