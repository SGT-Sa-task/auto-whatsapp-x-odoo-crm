mod commands;
mod core;
mod error;
mod models;
mod my_services;
mod state;

use std::{
    io::{Error, ErrorKind},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
};

use tauri::{
    menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem},
    tray::{TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, RunEvent, WindowEvent,
};

use crate::{
    commands::system::open_folder_in_os,
    core::{
        chrome_sidecar::ChromeSidecarManager,
        logger::{init_dev_tracing, log_shell},
        odoo_auth::load_odoo_auth_config,
        paths::AppPaths,
        sgt_comment_orchestrator::SgtCommentOrchestrator,
        wa_baileys_sidecar::{
            default_wa_baileys_auth_dir, find_saved_wa_baileys_account, WaBaileysSidecarManager,
        },
    },
    state::AppState,
};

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

/// Entrypoint for the Auto CRM Lead Deal Tauri v2 Desktop app.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            show_or_focus_main(app);
        }))
        .plugin(tauri_plugin_store::Builder::new().build())
        .setup(|app| {
            let paths = AppPaths::resolve().map_err(|e| Error::new(ErrorKind::Other, e))?;
            paths
                .ensure_dirs()
                .map_err(|e| Error::new(ErrorKind::Other, e))?;

            init_dev_tracing(&paths.logs_dir);
            tracing::info!(
                dev_mode = paths.dev_mode,
                logs_dir = %paths.logs_dir.display(),
                "Application started"
            );

            log_shell(
                &paths.logs_dir,
                "INFO",
                &format!(
                    "Auto CRM Lead Deal started (dev_mode={})",
                    paths.dev_mode
                ),
            );

            let status_item = MenuItemBuilder::with_id("status", "Status: Ready")
                .enabled(false)
                .build(app)?;
            let show_item =
                MenuItemBuilder::with_id("show_hide", "Show / Hide Window").build(app)?;
            let logs_item = MenuItemBuilder::with_id("open_logs", "Open Logs Folder").build(app)?;
            let quit_item = MenuItemBuilder::with_id("quit", "Quit").build(app)?;

            let sep1 = PredefinedMenuItem::separator(app)?;
            let sep2 = PredefinedMenuItem::separator(app)?;

            let menu = MenuBuilder::new(app)
                .items(&[
                    &status_item,
                    &sep1,
                    &show_item,
                    &logs_item,
                    &sep2,
                    &quit_item,
                ])
                .build()?;

            let icon = app
                .default_window_icon()
                .cloned()
                .ok_or_else(|| Error::new(ErrorKind::NotFound, "Missing app icon"))?;

            TrayIconBuilder::new()
                .icon(icon)
                .tooltip("Auto CRM Lead Deal")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show_hide" => toggle_main_window(app),
                    "open_logs" => {
                        let state = app.state::<AppState>();
                        let _ = open_folder_in_os(&state.paths.logs_dir);
                    }
                    "quit" => {
                        let state = app.state::<AppState>();
                        state.chrome_sidecar.stop_all();
                        state.wa_baileys.stop_all();
                        state.is_quitting.store(true, Ordering::SeqCst);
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

            let wa_baileys = WaBaileysSidecarManager::new();
            let startup_paths = paths.clone();
            let startup_wa = wa_baileys.clone();
            let startup_app = app.handle().clone();

            app.manage(AppState {
                paths,
                is_quitting: Arc::new(AtomicBool::new(false)),
                auth_session: Arc::new(Mutex::new(None)),
                odoo_auth_config: load_odoo_auth_config()?,
                chrome_sidecar: ChromeSidecarManager::new(),
                sgt_comment_orchestrator: SgtCommentOrchestrator::new(),
                wa_baileys,
            });

            // Tự động khôi phục phiên wa-baileys đã lưu (nếu có creds.json) trên luồng nền.
            if let Some(saved_account) = find_saved_wa_baileys_account(&startup_paths) {
                std::thread::spawn(move || {
                    match default_wa_baileys_auth_dir(&startup_paths, &saved_account) {
                        Ok(auth_dir) => {
                            log_shell(
                                &startup_paths.logs_dir,
                                "INFO",
                                &format!(
                                    "[wa-baileys] Auto-restoring saved session '{saved_account}'"
                                ),
                            );
                            if let Err(err) = startup_wa.connect(
                                Some(startup_app),
                                &startup_paths,
                                &saved_account,
                                &auth_dir,
                            ) {
                                log_shell(
                                    &startup_paths.logs_dir,
                                    "WARN",
                                    &format!(
                                        "[wa-baileys] Failed to auto-restore '{saved_account}': {err}"
                                    ),
                                );
                            }
                        }
                        Err(err) => {
                            log_shell(
                                &startup_paths.logs_dir,
                                "WARN",
                                &format!(
                                    "[wa-baileys] Invalid saved account '{saved_account}': {err}"
                                ),
                            );
                        }
                    }
                });
            }

            my_services::start_test_emitter(app.handle().clone());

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
            commands::system::get_recent_logs,
            commands::system::open_logs_folder,
            commands::system::quit_app,
            commands::auth::auth_login,
            commands::auth::auth_logout,
            commands::auth::auth_restore_session,
            commands::auto_crm_deal::auto_crm_wa_open_login,
            commands::auto_crm_deal::auto_crm_wa_send_text,
            commands::chrome_playwright::chrome_list_profiles,
            commands::chrome_playwright::chrome_create_profile,
            commands::chrome_playwright::chrome_delete_profile,
            commands::chrome_playwright::chrome_open_manual,
            commands::chrome_playwright::chrome_run_task,
            commands::chrome_playwright::chrome_resume_task,
            commands::chrome_playwright::chrome_stop_task,
            commands::chrome_playwright::chrome_show_window,
            commands::chrome_playwright::chrome_close_browser,
            commands::fb_share::fb_share_get_state,
            commands::fb_share::fb_share_save_config,
            commands::fb_share::fb_share_run_latest,
            commands::fb_share::fb_share_stop,
            commands::fb_share::fb_share_clear_history,
            commands::sgt_comment::sgt_comment_get_snapshot,
            commands::sgt_comment::sgt_comment_list_tasks,
            commands::sgt_comment::sgt_comment_list_pending,
            commands::sgt_comment::sgt_comment_list_history,
            commands::sgt_comment::sgt_comment_start_run,
            commands::sgt_comment::sgt_comment_stop_run,
            commands::sgt_comment::sgt_comment_resume_run,
            commands::sgt_comment::sgt_comment_resume_pending,
            commands::sgt_comment::sgt_comment_clear_pending,
            commands::sgt_comment::sgt_comment_s360_status,
            commands::sgt_comment::sgt_comment_s360_login,
            commands::sgt_comment::sgt_comment_s360_logout,
            commands::wa_baileys::wa_baileys_connect,
            commands::wa_baileys::wa_baileys_status,
            commands::wa_baileys::wa_baileys_logout,
            commands::wa_baileys::wa_baileys_close
        ])
        .build(tauri::generate_context!())
        .expect("error while building Auto CRM Lead Deal")
        .run(|app, event| {
            if let RunEvent::ExitRequested { api, .. } = event {
                let state = app.state::<AppState>();
                if !state.is_quitting.load(Ordering::SeqCst) {
                    api.prevent_exit();
                }
            }
        });
}
