use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Write},
    path::PathBuf,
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
    core::{logger::log_shell, node_sidecar::resolve_node_sidecar_entry, paths::AppPaths},
    error::{AppError, AppResult},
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

/// Manages a single strictly read-only `wa-baileys` listener sidecar process.
///
/// Only one `account_id` is allowed to be active at a time. This manager intentionally
/// exposes NO messaging or group-mutation operations.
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

    /// Returns the currently active `account_id`, if a listener process is running.
    pub fn active_account_id(&self) -> Option<String> {
        self.worker
            .lock()
            .ok()
            .and_then(|guard| guard.as_ref().map(|w| w.account_id.clone()))
    }

    /// Starts (if needed) the single read-only listener sidecar for `account_id` and issues `connect`.
    ///
    /// Rejects connecting a different `account_id` while another account is still active.
    pub fn connect(
        &self,
        app: Option<AppHandle>,
        paths: &AppPaths,
        account_id: &str,
        auth_dir: &PathBuf,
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

    /// Queries current listener status from the active worker.
    pub fn status(&self, timeout: Duration) -> AppResult<Value> {
        let req_id = format!("status-{}", Utc::now().timestamp_millis());
        let payload = serde_json::json!({ "id": req_id, "cmd": "status" });
        self.send_request(&req_id, &payload, timeout)
    }

    /// Logs out and wipes the local Baileys auth directory for the active account.
    pub fn logout(&self, timeout: Duration) -> AppResult<Value> {
        let req_id = format!("logout-{}", Utc::now().timestamp_millis());
        let payload = serde_json::json!({ "id": req_id, "cmd": "logout" });
        self.send_request(&req_id, &payload, timeout)
    }

    /// Gracefully closes the active listener worker while preserving auth state.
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

    /// Terminates the active `wa-baileys` listener process if running.
    pub fn stop_all(&self) {
        let _ = self.close();
    }

    fn send_request(
        &self,
        req_id: &str,
        payload: &Value,
        timeout: Duration,
    ) -> AppResult<Value> {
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

                        if matches!(ev_type.as_str(), "status_result" | "logout_result" | "error") {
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

pub fn ensure_single_account(active_account_id: Option<&str>, requested: &str) -> AppResult<()> {
    if let Some(active) = active_account_id {
        if active != requested {
            return Err(AppError::Validation(format!(
                "Only one wa-baileys account is allowed at a time. Close or logout '{active}' before connecting '{requested}'."
            )));
        }
    }
    Ok(())
}

pub fn default_wa_baileys_auth_dir(paths: &AppPaths, account_id: &str) -> AppResult<PathBuf> {
    validate_account_id(account_id)?;
    let base = paths
        .config_dir
        .parent()
        .unwrap_or(&paths.config_dir)
        .join("wa-baileys");
    Ok(base.join(account_id))
}

pub fn validate_account_id(account_id: &str) -> AppResult<()> {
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

pub fn parse_baileys_event_type(val: &Value) -> &str {
    val.get("type").and_then(Value::as_str).unwrap_or("unknown")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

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
