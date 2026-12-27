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
        config::load_connection_config, fb_sidecar::FbSidecarManager, logger::log_shell,
        odoo_auth::load_odoo_auth_config, paths::AppPaths,
        sgt_comment_orchestrator::SgtCommentOrchestrator,
    },
    state::{build_initial_status, format_tray_status, run_connection_check, AppState},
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

/// Entrypoint for the Auto-WhatsApp Tauri v2 Thin Client.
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

            let env_path = paths.workspace_env_path();
            let config = load_connection_config(&paths.config_dir, env_path.as_deref())
                .map_err(|e| Error::new(ErrorKind::Other, e))?;
            let initial_status = build_initial_status(&paths, &config);

            log_shell(
                &paths.logs_dir,
                "INFO",
                &format!(
                    "Auto-WhatsApp Thin Client started (dev_mode={}, target={})",
                    paths.dev_mode, config.server_url
                ),
            );

            let status_item =
                MenuItemBuilder::with_id("status", format_tray_status(&initial_status))
                    .enabled(false)
                    .build(app)?;
            let show_item =
                MenuItemBuilder::with_id("show_hide", "Show / Hide Window").build(app)?;
            let check_item = MenuItemBuilder::with_id("test_conn", "Test Connection").build(app)?;
            let logs_item = MenuItemBuilder::with_id("open_logs", "Open Logs Folder").build(app)?;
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
                .ok_or_else(|| Error::new(ErrorKind::NotFound, "Missing app icon"))?;

            // let odoo_auth_config: OdooAuthConfig = load_odoo_auth_config()?;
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
                        let state = app.state::<AppState>();
                        state.fb_sidecar.stop_all();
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

            app.manage(AppState {
                paths,
                config: Arc::new(Mutex::new(config)),
                status: Arc::new(Mutex::new(initial_status)),
                status_item: Arc::new(Mutex::new(Some(status_item))),
                is_quitting: Arc::new(AtomicBool::new(false)),
                auth_session: Arc::new(Mutex::new(None)),
                odoo_auth_config: load_odoo_auth_config()?,
                fb_sidecar: FbSidecarManager::new(),
                sgt_comment_orchestrator: SgtCommentOrchestrator::new(),
            });

            // Initial non-blocking connection check on startup
            let app_handle = app.handle().clone();
            std::thread::spawn(move || {
                let _ = run_connection_check(&app_handle);
            });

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
            commands::config::get_client_status,
            commands::config::get_connection_config,
            commands::config::save_connection_config,
            commands::config::test_connection,
            commands::instance::list_instances,
            commands::instance::create_instance,
            commands::instance::connect_instance,
            commands::instance::get_instance_status,
            commands::instance::logout_instance,
            commands::instance::delete_instance,
            commands::instance::send_test_message,
            commands::system::get_recent_logs,
            commands::system::open_logs_folder,
            commands::system::quit_app,
            commands::crm::odoo_test_connection,
            commands::crm::odoo_fetch_deals,
            commands::crm::odoo_update_deal,
            commands::crm::wa_check_number,
            commands::crm::wa_send_message,
            commands::auth::auth_login,
            commands::auth::auth_logout,
            commands::auth::auth_restore_session,
            commands::wa_crm::wa_crm_load_metadata,
            commands::wa_crm::wa_crm_fetch_deals,
            commands::wa_crm::wa_crm_verify_numbers,
            commands::wa_crm::wa_crm_guard_deal,
            commands::wa_crm::wa_crm_send_outreach,
            commands::wa_crm::wa_crm_sync_outreach_odoo,
            commands::fb_chrome::fb_list_profiles,
            commands::fb_chrome::fb_create_profile,
            commands::fb_chrome::fb_delete_profile,
            commands::fb_chrome::fb_open_manual,
            commands::fb_chrome::fb_run_task,
            commands::fb_chrome::fb_resume_task,
            commands::fb_chrome::fb_stop_task,
            commands::fb_chrome::fb_show_window,
            commands::fb_chrome::fb_close_browser,
            commands::fb_share::fb_share_get_state,
            commands::fb_share::fb_share_save_config,
            commands::fb_share::fb_share_run_latest,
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
            commands::sgt_comment::sgt_comment_s360_logout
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
