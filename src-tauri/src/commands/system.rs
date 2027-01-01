use crate::core::logger::read_log_tail;
use crate::error::{AppError, AppResult};
use crate::models::RecentLogs;
use crate::state::AppState;
use std::path::Path;
use std::process::Command;
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Manager, State};

/// Opens a directory in the host OS file manager.
pub fn open_folder_in_os(dir: &Path) -> AppResult<()> {
    std::fs::create_dir_all(dir).map_err(|e| {
        AppError::Io(format!(
            "Failed to create logs folder {}: {e}",
            dir.display()
        ))
    })?;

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
        .map_err(|e| AppError::Io(format!("Failed to open {}: {e}", dir.display())))
}

#[tauri::command]
pub fn get_recent_logs(
    state: State<'_, AppState>,
    max_lines: Option<usize>,
) -> AppResult<RecentLogs> {
    let limit = max_lines.unwrap_or(100).clamp(10, 500);
    Ok(RecentLogs {
        shell: read_log_tail(&state.paths.logs_dir.join("shell.log"), limit),
    })
}

#[tauri::command]
pub fn open_logs_folder(state: State<'_, AppState>) -> AppResult<()> {
    open_folder_in_os(&state.paths.logs_dir)
}

#[tauri::command]
pub fn quit_app(app: AppHandle) -> AppResult<()> {
    let state = app.state::<AppState>();
    state.wa_baileys.stop_all();
    state.is_quitting.store(true, Ordering::SeqCst);
    app.exit(0);
    Ok(())
}
