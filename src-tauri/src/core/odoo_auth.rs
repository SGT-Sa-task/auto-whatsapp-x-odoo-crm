use std::{
    env, fs,
    path::{Path, PathBuf},
    time::Duration,
};

use serde_json::Value;

use crate::{
    core::odoo_client::parse_odoo_url,
    error::{AppError, AppResult},
    models::auth::{OdooAuthConfig, OdooSession},
};

const SESSION_FILE_NAME: &str = "9q834hfa83293r34049198234.json";

pub fn load_odoo_auth_config() -> AppResult<OdooAuthConfig> {
    let env_file = Path::new("E:/ProjectArchive/SaigonTrade/apps/auto-whatsapp/.env"); // TODO: nữa thay đổi sau
    if !env_file.is_file() {
        return Err(AppError::Io("Không tìm thấy file .env".to_string()));
    }

    dotenvy::from_path(env_file).ok();

    let odoo_url = env::var("ODOO_URL")
        .map_err(|_| AppError::Config("Thiếu cấu hình ODOO_URL".to_string()))?;
    let odoo_database = env::var("ODOO_DATABASE")
        .map_err(|_| AppError::Config("Thiếu cấu hình ODOO_DATABASE".to_string()));

    let parsed_url = parse_odoo_url(&odoo_url)?;

    Ok(OdooAuthConfig {
        url: parsed_url,
        database: odoo_database?,
    })
}

// #region Code quản lý session
fn session_file_path(config_dir: &Path) -> PathBuf {
    config_dir.join(SESSION_FILE_NAME)
}

pub fn load_session(config_dir: &Path) -> AppResult<Option<OdooSession>> {
    let path = session_file_path(config_dir);

    if path.is_file() {
        let raw = fs::read_to_string(&path).map_err(|e| {
            AppError::Io(format!(
                "Lỗi không thể đọc file session tại {}: {e}",
                path.display()
            ))
        })?;
        let parsed: OdooSession = serde_json::from_str(&raw).map_err(|e| {
            AppError::Config(format!(
                "Cấu trúc file session không đúng định dạng {}: {e}",
                path.display()
            ))
        })?;
        return Ok(Some(parsed));
    }
    Ok(None)
}

pub fn save_session(config_dir: &Path, odoo_session: &OdooSession) -> AppResult<()> {
    fs::create_dir_all(config_dir).map_err(|e| {
        AppError::Io(format!(
            "Lỗi không thể tạo thư mục cấu hình tại {}: {e}",
            config_dir.display()
        ))
    })?;

    let json = serde_json::to_string_pretty(&odoo_session).map_err(|e| {
        AppError::Config(format!(
            "Lỗi không thể convert odoo auth session sang json: {e}"
        ))
    })?;
    let path = session_file_path(config_dir);
    fs::write(&path, &json).map_err(|e| {
        AppError::Io(format!(
            "Lỗi không thể lưu file session tại {}: {e}",
            path.display()
        ))
    })?;

    Ok(())
}

pub fn clear_session(config_dir: &Path) -> AppResult<()> {
    let path = session_file_path(config_dir);
    fs::remove_file(&path).map_err(|e| {
        AppError::Io(format!(
            "Lỗi không thể xóa file session tại {}: {e}",
            path.display()
        ))
    })?;

    Ok(())
}
// #endregion

fn extract_session_id_from_headers(headers: &[String]) -> Option<String> {
    for cookie in headers {
        let rest = cookie.strip_prefix("session_id=");
        if rest.is_none() {
            continue;
        }
        let id = rest?.split(";").next()?;
        return Some(id.to_string());
    }

    None
}

fn parse_authenticate_response(body: &Value) -> AppResult<(i64, String, String)> {
    let is_failed: bool = body.get("error").is_some();
    if is_failed {
        return Err(AppError::Auth(
            "Sai tên đăng nhập hoặc mật khẩu".to_string(),
        ));
    }

    let result: &Value = body
        .get("result")
        .ok_or_else(|| AppError::Auth("Không có result".to_string()))?;

    let uid: i64 = result
        .get("uid")
        .and_then(|v| v.as_i64())
        .filter(|&id| id > 0)
        .ok_or_else(|| AppError::Auth("Sai tên đăng nhập hoặc mật khẩu".to_string()))?;

    let name: String = result
        .get("name")
        .and_then(|v| v.as_str())
        .filter(|v1| !v1.is_empty())
        .ok_or_else(|| AppError::Auth("Không tìm thấy name".to_string()))?
        .to_string();

    let username: String = result
        .get("username")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| AppError::Auth("Không tìm thấy username".to_string()))?
        .to_string();

    Ok((uid, name, username))
}

pub fn login_with_password(
    cfg: &OdooAuthConfig,
    login: &str,
    password: &str,
) -> AppResult<OdooSession> {
    if login.is_empty() || password.is_empty() {
        return Err(AppError::Auth(
            "Tên đăng nhập hoặc mật khẩu không được để trống".to_string(),
        ));
    }

    let endpoint = format!("{}/web/session/authenticate", cfg.url);
    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(15))
        .build();

    let payload: Value = serde_json::json!({
        "jsonrpc": "2.0",
        "params": {
            "db": cfg.database,
            "login": login,
            "password": password,
        }
    });

    let response = agent
        .post(&endpoint)
        .set("Content-Type", "application/json; charset=utf-8")
        .send_json(payload)
        .map_err(|e| AppError::Network(format!("Lỗi network khi kết nối đến {}: {e}", endpoint)))?;

    let set_cookies: Vec<String> = response
        .all("set-cookie")
        .into_iter()
        .map(|v| v.to_string())
        .collect();

    let body: Value = response.into_json().map_err(|e| {
        AppError::Other(format!(
            "Lỗi không thể parse response json từ odoo auth: {e}"
        ))
    })?;

    let session_id = extract_session_id_from_headers(&set_cookies)
        .ok_or_else(|| AppError::Auth("Không tìm thấy session_id từ Odoo".to_string()))?;

    let (uid, _name, _username): (i64, String, String) = parse_authenticate_response(&body)?;
    Ok(OdooSession {
        uid,
        session_id,
        db: cfg.database.clone(),
    })
}

pub fn verify_session(
    cfg: &OdooAuthConfig,
    session_id: &str,
) -> AppResult<Option<(i64, String, String)>> {
    let endpoint = format!("{}/web/session/get_session_info", cfg.url);
    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(15))
        .build();

    let response = agent
        .post(&endpoint)
        .set("Content-Type", "application/json; charset=utf-8")
        .set("Cookie", &format!("session_id={session_id}"))
        .send_json(serde_json::json!({
            "jsonrpc": "2.0",
            "params": {}
        }));

    match response {
        Ok(res) => {
            let body = res.into_json()?;
            match parse_authenticate_response(&body) {
                Ok((uid, name, username)) => Ok(Some((uid, name, username))),
                Err(AppError::Auth(_)) => Ok(None), // Session hết hạn
                Err(e) => Err(e),
            }
        }
        Err(ureq::Error::Transport(err)) => {
            Err(AppError::Network(format!("Lỗi kết nối Odoo: {err}")))
        }
        Err(e) => Err(AppError::Other(e.to_string())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tempfile::TempDir;

    #[test]
    fn test_extract_session_id_from_headers() {
        let headers = vec![
            "frontend_lang=en_US; Path=/".to_string(),
            "session_id=abc123xyz; HttpOnly; Path=/".to_string(),
            "tz=Asia/Ho_Chi_Minh; Path=/".to_string(),
        ];
        assert_eq!(
            extract_session_id_from_headers(&headers),
            Some("abc123xyz".to_string())
        );

        let missing = vec!["frontend_lang=en_US; Path=/".to_string()];
        assert_eq!(extract_session_id_from_headers(&missing), None);
    }

    #[test]
    fn test_parse_authenticate_response_success() {
        let body = json!({
            "jsonrpc": "2.0",
            "id": 1,
            "result": {
                "uid": 42,
                "name": "Nguyen Van A",
                "username": "vana@example.com"
            }
        });
        let (uid, name, username) = parse_authenticate_response(&body).expect("should parse");
        assert_eq!(uid, 42);
        assert_eq!(name, "Nguyen Van A");
        assert_eq!(username, "vana@example.com");
    }

    #[test]
    fn test_parse_authenticate_response_errors() {
        let rpc_err = json!({
            "jsonrpc": "2.0",
            "error": { "code": 200, "message": "Odoo Server Error" }
        });
        assert!(matches!(
            parse_authenticate_response(&rpc_err),
            Err(AppError::Auth(_))
        ));

        let false_uid = json!({
            "jsonrpc": "2.0",
            "result": { "uid": false }
        });
        assert!(matches!(
            parse_authenticate_response(&false_uid),
            Err(AppError::Auth(_))
        ));
    }

    #[test]
    fn test_save_and_load_session() {
        let dir = TempDir::new().expect("create temp dir");
        assert!(load_session(dir.path()).expect("load empty").is_none());

        let session = OdooSession {
            uid: 7,
            session_id: "sess_999".to_string(),
            db: "saigontrade".to_string(),
        };
        save_session(dir.path(), &session).expect("save session");

        let loaded = load_session(dir.path())
            .expect("load saved")
            .expect("session should exist");
        assert_eq!(loaded.uid, 7);
        assert_eq!(loaded.session_id, "sess_999");
        assert_eq!(loaded.db, "saigontrade");
    }
}
