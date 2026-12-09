use tauri::State;

use crate::{
    core::odoo_auth::{
        clear_session, load_session, login_with_password, save_session, verify_session,
    },
    error::{AppError, AppResult},
    models::auth::AuthUserInfo,
    state::AppState,
};

#[tauri::command]
#[specta::specta]
pub async fn auth_login(
    state: State<'_, AppState>,
    login: String,
    password: String,
) -> AppResult<AuthUserInfo> {
    let cfg = state.odoo_auth_config.clone();
    let config_dir = state.paths.config_dir.clone();
    let login_for_task = login.clone();

    let session = tauri::async_runtime::spawn_blocking(move || {
        let session = login_with_password(&cfg, &login_for_task, &password)?;
        save_session(&config_dir, &session)?;

        return Ok::<_, AppError>(session);
    })
    .await
    .map_err(|e| AppError::Other(format!("Task lỗi: {e}")))??;
    {
        let mut guard = state
            .auth_session
            .lock()
            .map_err(|_| AppError::State("Không thể lock auth_session".to_string()))?;
        *guard = Some(session.clone());
    }
    Ok(AuthUserInfo {
        uid: session.uid,
        name: login.clone(),
        login: login.clone(),
    })
}

#[tauri::command]
#[specta::specta]
pub async fn auth_restore_session(state: State<'_, AppState>) -> AppResult<Option<AuthUserInfo>> {
    let cfg = state.odoo_auth_config.clone();
    let config_dir = state.paths.config_dir.clone();

    let result = tauri::async_runtime::spawn_blocking(move || -> AppResult<Option<_>> {
        let Some(_session) = load_session(&config_dir)? else {
            return Ok(None);
        };
        let Some((uid, name, login)) = verify_session(&cfg, &_session.session_id)? else {
            clear_session(&config_dir)?;
            return Ok(None);
        };

        Ok(Some((_session, AuthUserInfo { uid, name, login })))
    })
    .await
    .map_err(|e| AppError::Other(format!("Lỗi task: {e}")))??;

    let Some((session, user_info)) = result else {
        return Ok(None);
    };

    {
        let mut guard = state
            .auth_session
            .lock()
            .map_err(|_| AppError::State("Không thể lock auth_session".to_string()))?;
        *guard = Some(session)
    }
    Ok(Some(user_info))
}

#[tauri::command]
#[specta::specta]
pub async fn auth_logout(state: State<'_, AppState>) -> AppResult<()> {
    {
        let mut guard = state
            .auth_session
            .lock()
            .map_err(|_| AppError::State("Không thể lock auth_session".to_string()))?;
        *guard = None;
    }
    clear_session(&state.paths.config_dir)?;
    Ok(())
}
