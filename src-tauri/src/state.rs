use std::sync::{atomic::AtomicBool, Arc, Mutex};

use chrono::Utc;
use tauri::{menu::MenuItem, AppHandle, Emitter, Manager};
use tauri_plugin_store::StoreExt;

use crate::{
    core::{
        client::test_connection as probe_connection, fb_sidecar::FbSidecarManager,
        logger::log_shell, paths::AppPaths, sgt_comment_orchestrator::SgtCommentOrchestrator,
    },
    error::{AppError, AppResult},
    models::{
        auth::{OdooAuthConfig, OdooSession},
        ClientStatus, ConnectionConfig, HealthCheckResult,
    },
};

/// Shared application state managed by Tauri.
pub struct AppState {
    pub paths: AppPaths,
    pub config: Arc<Mutex<ConnectionConfig>>,
    pub status: Arc<Mutex<ClientStatus>>,
    pub status_item: Arc<Mutex<Option<MenuItem<tauri::Wry>>>>,
    pub is_quitting: Arc<AtomicBool>,
    pub odoo_auth_config: OdooAuthConfig,
    pub auth_session: Arc<Mutex<Option<OdooSession>>>,
    pub fb_sidecar: FbSidecarManager,
    pub sgt_comment_orchestrator: SgtCommentOrchestrator,
}

impl AppState {
    /// Returns a cloned snapshot of the current connection configuration.
    pub fn current_config(&self) -> AppResult<ConnectionConfig> {
        self.config
            .lock()
            .map(|g| g.clone())
            .map_err(|_| AppError::State("Failed to lock connection config".to_string()))
    }
}

/// Builds the initial `ClientStatus` before any connectivity probe has run.
pub fn build_initial_status(paths: &AppPaths, cfg: &ConnectionConfig) -> ClientStatus {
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

/// Formats the tray menu status label for a given `ClientStatus`.
pub fn format_tray_status(status: &ClientStatus) -> String {
    if status.connected && status.authenticated {
        format!("Status: Connected ({})", status.profile_name)
    } else if status.connected {
        "Status: Reachable (Check API Key)".to_string()
    } else {
        "Status: Disconnected".to_string()
    }
}

/// Updates stored status, tray menu label, Rust-owned store keys, and emits `client-status` to the frontend.
pub fn publish_status(app: &AppHandle, state: &AppState, status: &ClientStatus) {
    if let Ok(mut guard) = state.status.lock() {
        *guard = status.clone();
    }
    if let Ok(guard) = state.status_item.lock() {
        if let Some(ref item) = *guard {
            let _ = item.set_text(format_tray_status(status));
        }
    }
    if let Ok(store) = app.store("settings.json") {
        let sync_status = if status.connected && status.authenticated {
            "connected"
        } else if status.connected {
            "reachable"
        } else {
            "disconnected"
        };
        store.set("syncStatus", serde_json::json!(sync_status));
        store.set(
            "lastConnectionCheck",
            serde_json::json!(Utc::now().to_rfc3339()),
        );
    }
    let _ = app.emit("client-status", status);
}

/// Runs a connectivity & authentication check against the active `ConnectionConfig`
/// and publishes the updated `ClientStatus`.
pub fn run_connection_check(app: &AppHandle) -> HealthCheckResult {
    let state = app.state::<AppState>();
    let cfg = state.config.lock().map(|g| g.clone()).unwrap_or_default();

    let result = match probe_connection(&cfg) {
        Ok(res) => res,
        Err(err) => HealthCheckResult {
            reachable: false,
            authenticated: false,
            status_code: 0,
            version: None,
            latency_ms: 0,
            message: err.to_string(),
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
