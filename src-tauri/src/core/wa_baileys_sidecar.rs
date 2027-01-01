use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    sync::{
        atomic::{AtomicU64, Ordering},
        mpsc, Arc, Mutex,
    },
    time::Duration,
};

use chrono::Utc;
use serde_json::Value;
use tauri::{AppHandle, Emitter};

use crate::{
    core::{
        logger::{log_shell, sidecar_log_level},
        node_sidecar::resolve_node_sidecar_entry,
        paths::AppPaths,
    },
    error::{AppError, AppResult},
    models::wa_baileys::{WaBaileysLogoutResult, WaBaileysStatus},
};

const SERVICE_NAME: &str = "wa-baileys";
const EVENT_CHANNEL: &str = "wa-baileys://event";

struct BaileysWorker {
    generation: u64,
    account_id: String,
    child: Child,
    stdin: ChildStdin,
    app: Option<AppHandle>,
    logs_dir: PathBuf,
    pending: HashMap<String, mpsc::Sender<Value>>,
}

impl BaileysWorker {
    fn write_json(&mut self, value: &Value) -> AppResult<()> {
        writeln!(self.stdin, "{value}")?;
        self.stdin.flush()?;
        Ok(())
    }
}

/// Quản lý duy nhất một tiến trình sidecar `wa-baileys` ở chế độ chỉ đọc (read-only listener).
///
/// Chỉ cho phép tối đa một `account_id` hoạt động tại một thời điểm. Manager này
/// cố ý KHÔNG cung cấp chức năng gửi tin nhắn hay tạo/thay đổi nhóm.
#[derive(Clone, Default)]
pub struct WaBaileysSidecarManager {
    worker: Arc<Mutex<Option<BaileysWorker>>>,
    next_generation: Arc<AtomicU64>,
}

impl WaBaileysSidecarManager {
    pub fn new() -> Self {
        Self {
            worker: Arc::new(Mutex::new(None)),
            next_generation: Arc::new(AtomicU64::new(1)),
        }
    }

    /// Trả về `account_id` đang hoạt động, nếu tiến trình listener đang chạy.
    pub fn active_account_id(&self) -> Option<String> {
        self.worker
            .lock()
            .ok()
            .and_then(|guard| guard.as_ref().map(|w| w.account_id.clone()))
    }

    /// Khởi động (nếu chưa chạy) tiến trình listener chỉ đọc cho `account_id` và gửi lệnh `connect`.
    ///
    /// Từ chối kết nối sang `account_id` khác khi vẫn còn một tài khoản đang hoạt động.
    pub fn connect(
        &self,
        app: Option<AppHandle>,
        paths: &AppPaths,
        account_id: &str,
        auth_dir: &Path,
    ) -> AppResult<()> {
        validate_account_id(account_id)?;
        let req_id = format!("connect-{}", Utc::now().timestamp_millis());
        let payload = serde_json::json!({
            "id": req_id,
            "cmd": "connect",
            "accountId": account_id,
            "authDir": auth_dir.to_string_lossy(),
        });
        self.ensure_worker_and_send(app, paths, account_id, &payload)
    }

    /// Truy vấn trạng thái hiện tại của listener từ worker đang chạy.
    pub fn status(&self, paths: &AppPaths, timeout: Duration) -> AppResult<WaBaileysStatus> {
        let saved_account_id = find_saved_wa_baileys_account(paths);
        let Some(active_id) = self.active_account_id() else {
            return Ok(WaBaileysStatus {
                active_account_id: None,
                saved_account_id,
                status: "idle".to_string(),
                phone: None,
            });
        };
        let req_id = format!("status-{}", Utc::now().timestamp_millis());
        let payload = serde_json::json!({ "id": req_id, "cmd": "status" });
        let val = self.send_request(&req_id, &payload, timeout)?;
        Ok(map_status_dto(active_id, saved_account_id, &val))
    }

    /// Đăng xuất và xóa thư mục xác thực Baileys cục bộ của tài khoản đang hoạt động.
    pub fn logout(&self, timeout: Duration) -> AppResult<WaBaileysLogoutResult> {
        let req_id = format!("logout-{}", Utc::now().timestamp_millis());
        let payload = serde_json::json!({ "id": req_id, "cmd": "logout" });
        let val = self.send_request(&req_id, &payload, timeout)?;
        Ok(map_logout_result_dto(&val))
    }

    /// Đóng an toàn worker listener đang chạy nhưng vẫn giữ lại dữ liệu đăng nhập.
    pub fn close(&self) -> AppResult<()> {
        let mut worker = {
            let mut guard = self
                .worker
                .lock()
                .map_err(|_| AppError::State("Failed to lock wa-baileys worker".to_string()))?;
            guard.take()
        };
        if let Some(ref mut w) = worker {
            let _ = w.write_json(&serde_json::json!({ "cmd": "close" }));
            let _ = w.child.kill();
            let _ = w.child.wait();
        }
        Ok(())
    }

    /// Chấm dứt tiến trình listener `wa-baileys` đang chạy (nếu có).
    pub fn stop_all(&self) {
        let _ = self.close();
    }

    fn send_request(&self, req_id: &str, payload: &Value, timeout: Duration) -> AppResult<Value> {
        let (tx, rx) = mpsc::channel();
        {
            let mut guard = self
                .worker
                .lock()
                .map_err(|_| AppError::State("Failed to lock wa-baileys worker".to_string()))?;
            let worker = guard
                .as_mut()
                .ok_or_else(|| AppError::State("No active wa-baileys worker".to_string()))?;
            worker.pending.insert(req_id.to_string(), tx);
            if let Err(err) = worker.write_json(payload) {
                worker.pending.remove(req_id);
                return Err(err);
            }
        }

        match rx.recv_timeout(timeout) {
            Ok(val) => Ok(val),
            Err(err) => {
                if let Ok(mut guard) = self.worker.lock() {
                    if let Some(worker) = guard.as_mut() {
                        worker.pending.remove(req_id);
                    }
                }
                Err(AppError::State(format!(
                    "Timed out waiting for wa-baileys response ({req_id}): {err}"
                )))
            }
        }
    }

    fn ensure_worker_and_send(
        &self,
        app: Option<AppHandle>,
        paths: &AppPaths,
        account_id: &str,
        payload: &Value,
    ) -> AppResult<()> {
        let mut guard = self
            .worker
            .lock()
            .map_err(|_| AppError::State("Failed to lock wa-baileys worker".to_string()))?;

        if let Some(active) = guard.as_ref() {
            ensure_single_account(Some(&active.account_id), account_id)?;
        }

        if guard.is_none() {
            let (entry, use_tsx) = resolve_node_sidecar_entry(app.as_ref(), paths, SERVICE_NAME)?;
            let sidecar_dir = entry
                .parent()
                .and_then(|p| p.parent())
                .ok_or_else(|| AppError::Config("Invalid wa-baileys sidecar path".to_string()))?;

            let mut cmd = Command::new("node");
            if use_tsx {
                cmd.arg("--import").arg("tsx");
            }
            if std::env::var_os("LOG_LEVEL").is_none() {
                cmd.env("LOG_LEVEL", sidecar_log_level());
            }
            tracing::debug!(
                account_id = %account_id,
                entry = %entry.display(),
                use_tsx,
                cwd = %sidecar_dir.display(),
                "Spawning wa-baileys sidecar"
            );
            log_shell(
                &paths.logs_dir,
                "INFO",
                &format!(
                    "[wa-baileys:{account_id}] Spawning sidecar: {} (use_tsx={use_tsx}, cwd={})",
                    entry.display(),
                    sidecar_dir.display()
                ),
            );
            let mut child = cmd
                .arg(&entry)
                .current_dir(sidecar_dir)
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .spawn()
                .map_err(|e| AppError::Io(format!("Failed to launch wa-baileys sidecar: {e}")))?;

            let stdin = child
                .stdin
                .take()
                .ok_or_else(|| AppError::Io("Failed to open wa-baileys stdin".to_string()))?;
            let stdout = child
                .stdout
                .take()
                .ok_or_else(|| AppError::Io("Failed to open wa-baileys stdout".to_string()))?;
            let stderr = child.stderr.take();

            if let Some(stderr_stream) = stderr {
                let err_aid = account_id.to_string();
                let err_logs_dir = paths.logs_dir.clone();
                std::thread::spawn(move || {
                    for line in BufReader::new(stderr_stream).lines().map_while(Result::ok) {
                        log_shell(
                            &err_logs_dir,
                            "WARN",
                            &format!("[wa-baileys:{err_aid}] {line}"),
                        );
                    }
                });
            }

            let generation = self.next_generation.fetch_add(1, Ordering::Relaxed);
            let worker_ref = Arc::clone(&self.worker);
            let aid = account_id.to_string();
            let logs_dir = paths.logs_dir.clone();
            *guard = Some(BaileysWorker {
                generation,
                account_id: aid.clone(),
                child,
                stdin,
                app: app.clone(),
                logs_dir: logs_dir.clone(),
                pending: HashMap::new(),
            });

            std::thread::spawn(move || {
                for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                    let Ok(val) = serde_json::from_str::<Value>(&line) else {
                        log_shell(
                            &logs_dir,
                            "WARN",
                            &format!("[wa-baileys:{aid}] Non-JSON stdout ignored"),
                        );
                        continue;
                    };

                    let ev_type = parse_baileys_event_type(&val).to_string();
                    let req_id = val.get("id").and_then(Value::as_str).map(String::from);

                    let maybe_app = {
                        let Ok(mut g) = worker_ref.lock() else {
                            break;
                        };
                        let Some(worker) = g.as_mut().filter(|w| w.generation == generation) else {
                            break;
                        };

                        if matches!(
                            ev_type.as_str(),
                            "status_result" | "logout_result" | "error"
                        ) {
                            if let Some(ref rid) = req_id {
                                if let Some(tx) = worker.pending.remove(rid) {
                                    let _ = tx.send(val.clone());
                                }
                            }
                        }

                        if ev_type == "log" {
                            let level = val.get("level").and_then(Value::as_str).unwrap_or("INFO");
                            let msg = val.get("message").and_then(Value::as_str).unwrap_or("");
                            log_shell(
                                &worker.logs_dir,
                                level,
                                &format!("[wa-baileys:{aid}] {msg}"),
                            );
                        }

                        worker.app.clone()
                    };

                    if let Some(app_h) = maybe_app {
                        let _ = app_h.emit(EVENT_CHANNEL, &val);
                    }
                }

                if let Ok(mut g) = worker_ref.lock() {
                    if g.as_ref().is_some_and(|w| w.generation == generation) {
                        if let Some(mut worker) = g.take() {
                            for (_, tx) in worker.pending.drain() {
                                let _ = tx.send(serde_json::json!({
                                    "type": "error",
                                    "message": "wa-baileys sidecar process exited unexpectedly",
                                }));
                            }
                            let _ = worker.child.wait();
                        }
                    }
                }
            });
        }

        let worker = guard.as_mut().ok_or_else(|| {
            AppError::State("wa-baileys worker disappeared right after spawn".to_string())
        })?;
        if let Some(app_h) = app {
            worker.app = Some(app_h);
        }
        worker.write_json(payload)
    }
}

impl Drop for WaBaileysSidecarManager {
    fn drop(&mut self) {
        if Arc::strong_count(&self.worker) == 1 {
            self.stop_all();
        }
    }
}

fn ensure_single_account(active_account_id: Option<&str>, requested: &str) -> AppResult<()> {
    if let Some(active) = active_account_id {
        if active != requested {
            return Err(AppError::Validation(format!(
                "Only one wa-baileys account is allowed at a time. Close or logout '{active}' before connecting '{requested}'."
            )));
        }
    }
    Ok(())
}

pub fn wa_baileys_base_dir(paths: &AppPaths) -> PathBuf {
    paths
        .config_dir
        .parent()
        .unwrap_or(&paths.config_dir)
        .join("wa-baileys")
}

pub fn default_wa_baileys_auth_dir(paths: &AppPaths, account_id: &str) -> AppResult<PathBuf> {
    validate_account_id(account_id)?;
    Ok(wa_baileys_base_dir(paths).join(account_id))
}

/// Tìm tài khoản `wa-baileys` đã lưu gần nhất (có chứa `creds.json`) để tự động khôi phục phiên.
pub fn find_saved_wa_baileys_account(paths: &AppPaths) -> Option<String> {
    let base = wa_baileys_base_dir(paths);
    let entries = std::fs::read_dir(base).ok()?;
    let mut best: Option<(std::time::SystemTime, String)> = None;

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let creds_path = path.join("creds.json");
        if !creds_path.is_file() {
            continue;
        }
        let Some(name) = entry.file_name().to_str().map(str::to_string) else {
            continue;
        };
        if validate_account_id(&name).is_err() {
            continue;
        }
        let modified = creds_path
            .metadata()
            .and_then(|m| m.modified())
            .unwrap_or(std::time::SystemTime::UNIX_EPOCH);
        match best {
            Some((best_time, _)) if modified <= best_time => {}
            _ => best = Some((modified, name)),
        }
    }

    best.map(|(_, name)| name)
}

fn validate_account_id(account_id: &str) -> AppResult<()> {
    let trimmed = account_id.trim();
    if trimmed.is_empty()
        || !trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(AppError::Validation(format!(
            "Invalid wa-baileys accountId '{account_id}'. Use only alphanumeric, '-', or '_'."
        )));
    }
    Ok(())
}

fn parse_baileys_event_type(val: &Value) -> &str {
    val.get("type").and_then(Value::as_str).unwrap_or("unknown")
}

fn map_status_dto(
    active_account_id: String,
    saved_account_id: Option<String>,
    val: &Value,
) -> WaBaileysStatus {
    let status = val
        .get("status")
        .and_then(Value::as_str)
        .unwrap_or("idle")
        .to_string();
    let phone = val.get("phone").and_then(Value::as_str).map(String::from);
    WaBaileysStatus {
        active_account_id: Some(active_account_id),
        saved_account_id,
        status,
        phone,
    }
}

fn map_logout_result_dto(val: &Value) -> WaBaileysLogoutResult {
    let ok = val.get("ok").and_then(Value::as_bool).unwrap_or(false);
    let error = val
        .get("error")
        .or_else(|| val.get("message"))
        .and_then(Value::as_str)
        .map(String::from);
    WaBaileysLogoutResult { ok, error }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_status_and_logout_json_to_dtos() {
        let status = map_status_dto(
            "default".to_string(),
            Some("default".to_string()),
            &serde_json::json!({
                "type": "status_result",
                "status": "open",
                "phone": "84896915391"
            }),
        );
        assert_eq!(status.active_account_id.as_deref(), Some("default"));
        assert_eq!(status.saved_account_id.as_deref(), Some("default"));
        assert_eq!(status.status, "open");
        assert_eq!(status.phone.as_deref(), Some("84896915391"));

        let logout_err = map_logout_result_dto(&serde_json::json!({
            "type": "error",
            "message": "socket failed"
        }));
        assert!(!logout_err.ok);
        assert_eq!(logout_err.error.as_deref(), Some("socket failed"));
    }

    #[test]
    fn finds_saved_wa_baileys_account_with_creds_json() {
        let tmp = tempfile::TempDir::new().unwrap();
        let paths = AppPaths::resolve_for_os(tmp.path(), tmp.path());
        assert_eq!(find_saved_wa_baileys_account(&paths), None);

        let base = wa_baileys_base_dir(&paths);
        let no_creds = base.join("empty-acc");
        let valid_acc = base.join("sang-saigon-trade");
        std::fs::create_dir_all(&no_creds).unwrap();
        std::fs::create_dir_all(&valid_acc).unwrap();
        std::fs::write(valid_acc.join("creds.json"), "{}").unwrap();

        assert_eq!(
            find_saved_wa_baileys_account(&paths).as_deref(),
            Some("sang-saigon-trade")
        );
    }

    #[test]
    fn enforces_single_active_account() {
        assert!(ensure_single_account(None, "acc_01").is_ok());
        assert!(ensure_single_account(Some("acc_01"), "acc_01").is_ok());
        let err = ensure_single_account(Some("acc_01"), "acc_02").unwrap_err();
        assert!(err.to_string().contains("acc_01"));
        assert!(err.to_string().contains("acc_02"));
    }

    #[test]
    fn validates_account_id_against_path_traversal() {
        assert!(validate_account_id("wa_main-01").is_ok());
        assert!(validate_account_id("").is_err());
        assert!(validate_account_id("../escape").is_err());
        assert!(validate_account_id("a/b").is_err());
    }

    #[test]
    fn builds_auth_dir_separate_from_chrome_profiles() {
        let paths = AppPaths::resolve_for_os(Path::new("C:/Local"), Path::new("C:/Roaming"));
        let auth_dir = default_wa_baileys_auth_dir(&paths, "acc_01").unwrap();
        assert!(auth_dir.ends_with(Path::new("wa-baileys").join("acc_01")));
        assert!(!auth_dir.starts_with(&paths.chrome_profiles_dir));
    }

    #[test]
    fn parses_event_type_with_fallback() {
        assert_eq!(
            parse_baileys_event_type(&serde_json::json!({ "type": "incoming_message" })),
            "incoming_message"
        );
        assert_eq!(parse_baileys_event_type(&serde_json::json!({})), "unknown");
    }
}
