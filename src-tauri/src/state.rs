use std::sync::{atomic::AtomicBool, Arc, Mutex};

use crate::{
    core::{
        chrome_sidecar::ChromeSidecarManager, paths::AppPaths,
        sgt_comment_orchestrator::SgtCommentOrchestrator,
        wa_baileys_sidecar::WaBaileysSidecarManager,
    },
    models::auth::{OdooAuthConfig, OdooSession},
};

/// Shared application state managed by Tauri.
pub struct AppState {
    pub paths: AppPaths,
    pub is_quitting: Arc<AtomicBool>,
    pub odoo_auth_config: OdooAuthConfig,
    pub auth_session: Arc<Mutex<Option<OdooSession>>>,
    pub chrome_sidecar: ChromeSidecarManager,
    pub sgt_comment_orchestrator: SgtCommentOrchestrator,
    pub wa_baileys: WaBaileysSidecarManager,
}
