use std::{
    collections::{HashMap, VecDeque},
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    process::{Child, ChildStdin, Command, Stdio},
    sync::{mpsc, Arc, Mutex},
};

use chrono::Utc;
use serde_json::Value;
use tauri::{AppHandle, Emitter};

use crate::{
    core::{chrome_profile_store, logger::log_shell, paths::AppPaths},
    error::{AppError, AppResult},
    models::{
        auto_crm_deal::WaSendTextResult,
        chrome_playwright::{ChromePlaywrightEvent, ChromeProfile, ChromeTaskConfig},
        fb_share::SidecarShareResult,
        sgt_comment::SidecarCommentResult,
    },
};

#[derive(Debug, Clone)]
pub struct QueuedJob {
    pub id: String,
    pub payload: Value,
    pub record_actions_on_complete: bool,
}

#[derive(Debug, Clone)]
pub struct ProfileQueueState {
    pub status: String,
    pub queue: VecDeque<QueuedJob>,
    pub active_job_id: Option<String>,
}

impl ProfileQueueState {
    pub fn new() -> Self {
        Self {
            status: "idle".to_string(),
            queue: VecDeque::new(),
            active_job_id: None,
        }
    }

    pub fn enqueue(&mut self, job: QueuedJob) {
        self.queue.push_back(job);
    }

    /// Pops the next FIFO job if no job is currently active.
    pub fn pop_next_if_idle(&mut self) -> Option<QueuedJob> {
        if self.active_job_id.is_some() {
            return None;
        }
        let job = self.queue.pop_front()?;
        self.active_job_id = Some(job.id.clone());
        self.status = "running".to_string();
        Some(job)
    }

    /// Marks the active job as finished and returns whether it matched.
    pub fn finish_job(&mut self, job_id: &str) -> bool {
        if self.active_job_id.as_deref() == Some(job_id) {
            self.active_job_id = None;
            self.status = "idle".to_string();
            return true;
        }
        false
    }

    /// Clears the active job (e.g. on browser close/crash) and returns its id.
    pub fn clear_active(&mut self) -> Option<String> {
        self.status = "idle".to_string();
        self.active_job_id.take()
    }
}

enum JobEvent {
    Log(String, String),
    Paused(String),
    Done(Value),
}

struct ProfileWorker {
    child: Child,
    stdin: ChildStdin,
    state: ProfileQueueState,
    app: Option<AppHandle>,
    config_dir: PathBuf,
    logs_dir: PathBuf,
    listeners: HashMap<String, mpsc::Sender<JobEvent>>,
}

impl ProfileWorker {
    fn write_json(&mut self, value: &Value) -> AppResult<()> {
        writeln!(self.stdin, "{value}")?;
        self.stdin.flush()?;
        Ok(())
    }

    fn dispatch_next(&mut self) {
        while let Some(job) = self.state.pop_next_if_idle() {
            if let Err(err) = self.write_json(&job.payload) {
                let job_id = job.id.clone();
                self.state.finish_job(&job_id);
                if let Some(tx) = self.listeners.remove(&job_id) {
                    let _ = tx.send(JobEvent::Done(serde_json::json!({
                        "type": "error",
                        "id": job_id,
                        "message": format!("Failed to send job to sidecar: {err}"),
                    })));
                }
                continue;
            }
            break;
        }
    }
}

#[derive(Default, Clone)]
pub struct ChromeSidecarManager {
    workers: Arc<Mutex<HashMap<String, ProfileWorker>>>,
}

impl ChromeSidecarManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn active_statuses(&self) -> HashMap<String, String> {
        self.workers
            .lock()
            .map(|guard| {
                guard
                    .iter()
                    .map(|(k, v)| (k.clone(), v.state.status.clone()))
                    .collect()
            })
            .unwrap_or_default()
    }

    pub fn queue_len(&self, profile_id: &str) -> usize {
        self.workers
            .lock()
            .ok()
            .and_then(|g| g.get(profile_id).map(|w| w.state.queue.len()))
            .unwrap_or(0)
    }

    pub fn start_manual_session(
        &self,
        app: &AppHandle,
        paths: &AppPaths,
        profile: &ChromeProfile,
        url: Option<String>,
    ) -> AppResult<()> {
        let job_id = format!("manual-{}", Utc::now().timestamp_millis());
        let payload = serde_json::json!({
            "id": job_id,
            "cmd": "open_manual",
            "userDataDir": profile.user_data_dir,
            "url": url.unwrap_or_else(|| "https://www.facebook.com".to_string()),
        });
        self.ensure_worker_and_enqueue(
            Some(app.clone()),
            paths,
            &profile.id,
            QueuedJob {
                id: job_id,
                payload,
                record_actions_on_complete: false,
            },
            None,
        )
    }

    pub fn start_task_session(
        &self,
        app: &AppHandle,
        paths: &AppPaths,
        profile: &ChromeProfile,
        task: &ChromeTaskConfig,
    ) -> AppResult<()> {
        chrome_profile_store::check_daily_quota(profile)?;
        let job_id = format!("task-{}", Utc::now().timestamp_millis());
        let payload = serde_json::json!({
            "id": job_id,
            "cmd": "run_task",
            "userDataDir": profile.user_data_dir,
            "task": task,
        });
        self.ensure_worker_and_enqueue(
            Some(app.clone()),
            paths,
            &profile.id,
            QueuedJob {
                id: job_id,
                payload,
                record_actions_on_complete: true,
            },
            None,
        )
    }

    pub fn show_window(&self, app: &AppHandle, profile_id: &str) -> AppResult<()> {
        let mut guard = self
            .workers
            .lock()
            .map_err(|_| AppError::State("Failed to lock sidecar workers".to_string()))?;
        let worker = guard.get_mut(profile_id).ok_or_else(|| {
            AppError::State(format!(
                "Chưa có phiên Chrome nào đang mở cho profile {profile_id}"
            ))
        })?;
        worker.write_json(&serde_json::json!({
            "id": format!("show-{}", Utc::now().timestamp_millis()),
            "cmd": "show_window"
        }))?;
        emit_event(
            app,
            profile_id,
            "window_shown",
            "INFO",
            "Đã đưa cửa sổ Chrome lên màn hình chính",
            None,
            None,
            None,
        );
        Ok(())
    }

    pub fn resume_profile(&self, app: &AppHandle, profile_id: &str) -> AppResult<()> {
        let mut guard = self
            .workers
            .lock()
            .map_err(|_| AppError::State("Failed to lock sidecar workers".to_string()))?;
        let worker = guard.get_mut(profile_id).ok_or_else(|| {
            AppError::State(format!("No active session for profile {profile_id}"))
        })?;
        worker.write_json(&serde_json::json!({ "cmd": "resume" }))?;
        worker.state.status = "running".to_string();
        emit_event(
            app,
            profile_id,
            "resumed",
            "INFO",
            "Resumed automation after manual check",
            None,
            None,
            None,
        );
        Ok(())
    }

    /// Cancels the currently running task while keeping the Chrome window alive.
    pub fn stop_profile(&self, app: &AppHandle, profile_id: &str) -> AppResult<()> {
        let mut guard = self
            .workers
            .lock()
            .map_err(|_| AppError::State("Failed to lock sidecar workers".to_string()))?;
        if let Some(worker) = guard.get_mut(profile_id) {
            let _ = worker.write_json(&serde_json::json!({ "cmd": "stop" }));
            emit_event(
                app,
                profile_id,
                "stopped",
                "WARN",
                "Stopped current task (Chrome stays open)",
                None,
                Some("stopped".to_string()),
                None,
            );
        }
        Ok(())
    }

    /// Closes the Chrome window and terminates the persistent sidecar process.
    pub fn close_browser(&self, app: &AppHandle, profile_id: &str) -> AppResult<()> {
        let mut guard = self
            .workers
            .lock()
            .map_err(|_| AppError::State("Failed to lock sidecar workers".to_string()))?;
        if let Some(mut worker) = guard.remove(profile_id) {
            let _ = worker.write_json(&serde_json::json!({ "cmd": "close_browser" }));
            // Notify any waiting callers
            for (_, tx) in worker.listeners.drain() {
                let _ = tx.send(JobEvent::Done(serde_json::json!({
                    "type": "error",
                    "message": "Chrome đã được đóng bởi người dùng",
                })));
            }
            let _ = worker.child.kill();
            let _ = worker.child.wait();
            emit_event(
                app,
                profile_id,
                "browser_closed",
                "INFO",
                "Closed Chrome browser",
                None,
                Some("closed_by_app".to_string()),
                None,
            );
        }
        Ok(())
    }

    pub fn run_sgt_comment_blocking<FLog, FPause>(
        &self,
        paths: &AppPaths,
        profile: &ChromeProfile,
        post_url: &str,
        post_id: &str,
        content: &str,
        media_paths: &[String],
        min_delay_ms: u64,
        max_delay_ms: u64,
        mut on_log: FLog,
        mut on_pause: FPause,
    ) -> AppResult<SidecarCommentResult>
    where
        FLog: FnMut(&str, &str),
        FPause: FnMut(&str),
    {
        let job_id = format!("sgt-cmt-{}", Utc::now().timestamp_millis());
        let payload = serde_json::json!({
            "id": job_id,
            "cmd": "sgt_comment_run",
            "userDataDir": profile.user_data_dir,
            "input": {
                "postUrl": post_url,
                "postId": post_id,
                "content": content,
                "mediaPaths": media_paths,
                "minDelayMs": min_delay_ms,
                "maxDelayMs": max_delay_ms,
            }
        });

        let (tx, rx) = mpsc::channel::<JobEvent>();
        self.ensure_worker_and_enqueue(
            None,
            paths,
            &profile.id,
            QueuedJob {
                id: job_id,
                payload,
                record_actions_on_complete: false,
            },
            Some(tx),
        )?;

        let mut final_val: Option<Value> = None;
        while let Ok(ev) = rx.recv() {
            match ev {
                JobEvent::Log(level, msg) => on_log(&level, &msg),
                JobEvent::Paused(reason) => on_pause(&reason),
                JobEvent::Done(val) => {
                    final_val = Some(val);
                    break;
                }
            }
        }

        let val = final_val.ok_or_else(|| {
            AppError::State("Phiên Chrome đóng trước khi trả kết quả".to_string())
        })?;

        let ev_type = val.get("type").and_then(Value::as_str).unwrap_or("error");
        match ev_type {
            "sgt_comment_result" => Ok(SidecarCommentResult {
                status: val
                    .get("status")
                    .and_then(Value::as_str)
                    .unwrap_or("error")
                    .to_string(),
                comment_url: val
                    .get("commentUrl")
                    .and_then(Value::as_str)
                    .map(String::from),
                error: val.get("error").and_then(Value::as_str).map(String::from),
                error_code: val
                    .get("errorCode")
                    .and_then(Value::as_str)
                    .map(String::from),
                rerollable: val
                    .get("rerollable")
                    .and_then(Value::as_bool)
                    .unwrap_or(false),
            }),
            _ => {
                let msg = val
                    .get("message")
                    .and_then(Value::as_str)
                    .unwrap_or("Sidecar error")
                    .to_string();
                Ok(SidecarCommentResult {
                    status: "error".to_string(),
                    comment_url: None,
                    error: Some(msg),
                    error_code: Some("sidecar_error".to_string()),
                    rerollable: false,
                })
            }
        }
    }

    pub fn run_fb_share_latest_blocking<FLog, FPause>(
        &self,
        paths: &AppPaths,
        profile: &ChromeProfile,
        fanpage_url: &str,
        min_delay_ms: u64,
        max_delay_ms: u64,
        mut on_log: FLog,
        mut on_pause: FPause,
    ) -> AppResult<SidecarShareResult>
    where
        FLog: FnMut(&str, &str),
        FPause: FnMut(&str),
    {
        let job_id = format!("fb-share-{}", Utc::now().timestamp_millis());
        let payload = serde_json::json!({
            "id": job_id,
            "cmd": "fb_share_latest",
            "userDataDir": profile.user_data_dir,
            "input": {
                "fanpageUrl": fanpage_url,
                "minDelayMs": min_delay_ms,
                "maxDelayMs": max_delay_ms,
            }
        });

        let (tx, rx) = mpsc::channel::<JobEvent>();
        self.ensure_worker_and_enqueue(
            None,
            paths,
            &profile.id,
            QueuedJob {
                id: job_id,
                payload,
                record_actions_on_complete: false,
            },
            Some(tx),
        )?;

        let mut final_val: Option<Value> = None;
        while let Ok(ev) = rx.recv() {
            match ev {
                JobEvent::Log(level, msg) => on_log(&level, &msg),
                JobEvent::Paused(reason) => on_pause(&reason),
                JobEvent::Done(val) => {
                    final_val = Some(val);
                    break;
                }
            }
        }

        let val = final_val.ok_or_else(|| {
            AppError::State("Phiên Chrome đóng trước khi trả kết quả".to_string())
        })?;

        let ev_type = val.get("type").and_then(Value::as_str).unwrap_or("error");
        match ev_type {
            "fb_share_latest_result" => Ok(SidecarShareResult {
                status: val
                    .get("status")
                    .and_then(Value::as_str)
                    .unwrap_or("error")
                    .to_string(),
                post_url: val.get("postUrl").and_then(Value::as_str).map(String::from),
                shared_post_url: val
                    .get("sharedPostUrl")
                    .and_then(Value::as_str)
                    .map(String::from),
                post_key: val.get("postKey").and_then(Value::as_str).map(String::from),
                liked: val.get("liked").and_then(Value::as_bool).unwrap_or(false),
                shared: val.get("shared").and_then(Value::as_bool).unwrap_or(false),
                audience_public_verified: val
                    .get("audiencePublicVerified")
                    .and_then(Value::as_bool)
                    .unwrap_or(false),
                error: val.get("error").and_then(Value::as_str).map(String::from),
                error_code: val
                    .get("errorCode")
                    .and_then(Value::as_str)
                    .map(String::from),
            }),
            _ => {
                let msg = val
                    .get("message")
                    .and_then(Value::as_str)
                    .unwrap_or("Sidecar error")
                    .to_string();
                Ok(SidecarShareResult {
                    status: "error".to_string(),
                    post_url: None,
                    shared_post_url: None,
                    post_key: None,
                    liked: false,
                    shared: false,
                    audience_public_verified: false,
                    error: Some(msg),
                    error_code: Some("sidecar_error".to_string()),
                })
            }
        }
    }

    pub fn run_wa_send_text_blocking<FLog>(
        &self,
        paths: &AppPaths,
        profile: &ChromeProfile,
        phone: &str,
        text: &str,
        mut on_log: FLog,
    ) -> AppResult<WaSendTextResult>
    where
        FLog: FnMut(&str, &str),
    {
        let job_id = format!("wa-send-{}", Utc::now().timestamp_millis());
        let payload = serde_json::json!({
            "id": job_id,
            "cmd": "wa_send_text",
            "userDataDir": profile.user_data_dir,
            "input": {
                "phone": phone,
                "text": text,
            }
        });

        let (tx, rx) = mpsc::channel::<JobEvent>();
        self.ensure_worker_and_enqueue(
            None,
            paths,
            &profile.id,
            QueuedJob {
                id: job_id,
                payload,
                record_actions_on_complete: false,
            },
            Some(tx),
        )?;

        let mut final_val: Option<Value> = None;
        while let Ok(ev) = rx.recv() {
            match ev {
                JobEvent::Log(level, msg) => on_log(&level, &msg),
                JobEvent::Paused(reason) => on_log("WARN", &format!("Tạm dừng: {reason}")),
                JobEvent::Done(val) => {
                    final_val = Some(val);
                    break;
                }
            }
        }

        let val = final_val.ok_or_else(|| {
            AppError::State("Phiên Chrome đóng trước khi trả kết quả".to_string())
        })?;

        let ev_type = val.get("type").and_then(Value::as_str).unwrap_or("error");
        match ev_type {
            "wa_send_text_result" => Ok(WaSendTextResult {
                status: val
                    .get("status")
                    .and_then(Value::as_str)
                    .unwrap_or("error")
                    .to_string(),
                normalized_phone: val
                    .get("normalizedPhone")
                    .and_then(Value::as_str)
                    .map(String::from),
                error: val.get("error").and_then(Value::as_str).map(String::from),
                error_code: val
                    .get("errorCode")
                    .and_then(Value::as_str)
                    .map(String::from),
            }),
            _ => {
                let msg = val
                    .get("message")
                    .and_then(Value::as_str)
                    .unwrap_or("Sidecar error")
                    .to_string();
                Ok(WaSendTextResult {
                    status: "error".to_string(),
                    normalized_phone: None,
                    error: Some(msg),
                    error_code: Some("sidecar_error".to_string()),
                })
            }
        }
    }

    pub fn stop_all(&self) {
        if let Ok(mut guard) = self.workers.lock() {
            for (_, mut worker) in guard.drain() {
                let _ = worker.write_json(&serde_json::json!({ "cmd": "close_browser" }));
                for (_, tx) in worker.listeners.drain() {
                    let _ = tx.send(JobEvent::Done(serde_json::json!({
                        "type": "error",
                        "message": "Ứng dụng đang thoát",
                    })));
                }
                let _ = worker.child.kill();
                let _ = worker.child.wait();
            }
        }
    }

    fn ensure_worker_and_enqueue(
        &self,
        app: Option<AppHandle>,
        paths: &AppPaths,
        profile_id: &str,
        job: QueuedJob,
        listener: Option<mpsc::Sender<JobEvent>>,
    ) -> AppResult<()> {
        let mut guard = self
            .workers
            .lock()
            .map_err(|_| AppError::State("Failed to lock sidecar workers".to_string()))?;

        let need_spawn = !guard.contains_key(profile_id);
        if need_spawn {
            let (entry, use_tsx) = resolve_sidecar_entry(paths)?;
            let sidecar_dir = entry
                .parent()
                .and_then(|p| p.parent())
                .ok_or_else(|| AppError::Config("Invalid sidecar path".to_string()))?;

            let mut cmd = Command::new("node");
            if use_tsx {
                cmd.arg("--import").arg("tsx");
            }
            let mut child = cmd
                .arg(&entry)
                .current_dir(sidecar_dir)
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .spawn()
                .map_err(|e| AppError::Io(format!("Failed to launch Node sidecar: {e}")))?;

            let stdin = child
                .stdin
                .take()
                .ok_or_else(|| AppError::Io("Failed to open sidecar stdin".to_string()))?;
            let stdout = child
                .stdout
                .take()
                .ok_or_else(|| AppError::Io("Failed to open sidecar stdout".to_string()))?;

            guard.insert(
                profile_id.to_string(),
                ProfileWorker {
                    child,
                    stdin,
                    state: ProfileQueueState::new(),
                    app: app.clone(),
                    config_dir: paths.config_dir.clone(),
                    logs_dir: paths.logs_dir.clone(),
                    listeners: HashMap::new(),
                },
            );

            let workers_ref = Arc::clone(&self.workers);
            let pid = profile_id.to_string();
            let logs_dir = paths.logs_dir.clone();

            std::thread::spawn(move || {
                let reader = BufReader::new(stdout);
                for line in reader.lines().map_while(Result::ok) {
                    let trimmed = line.trim();
                    if trimmed.is_empty() {
                        continue;
                    }
                    let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
                        log_shell(&logs_dir, "WARN", &format!("[fb:{pid}] {trimmed}"));
                        continue;
                    };

                    let ev_type = val
                        .get("type")
                        .and_then(Value::as_str)
                        .unwrap_or("log")
                        .to_string();
                    let ev_id = val.get("id").and_then(Value::as_str).map(String::from);

                    let Ok(mut g) = workers_ref.lock() else {
                        break;
                    };
                    let Some(worker) = g.get_mut(&pid) else {
                        break;
                    };

                    match ev_type.as_str() {
                        "log" => {
                            let level = val.get("level").and_then(Value::as_str).unwrap_or("INFO");
                            let msg = val.get("message").and_then(Value::as_str).unwrap_or("");
                            if let Some(active_id) = worker.state.active_job_id.clone() {
                                if let Some(tx) = worker.listeners.get(&active_id) {
                                    let _ =
                                        tx.send(JobEvent::Log(level.to_string(), msg.to_string()));
                                }
                            }
                            log_shell(&worker.logs_dir, level, &format!("[chrome:{pid}] {msg}"));
                            if let Some(ref app_h) = worker.app {
                                emit_event(app_h, &pid, "log", level, msg, None, None, None);
                            }
                        }
                        "paused_for_human" => {
                            worker.state.status = "paused_for_human".to_string();
                            let reason = val
                                .get("reason")
                                .and_then(Value::as_str)
                                .unwrap_or("fb_login");
                            let url = val.get("url").and_then(Value::as_str).map(String::from);
                            if let Some(active_id) = worker.state.active_job_id.clone() {
                                if let Some(tx) = worker.listeners.get(&active_id) {
                                    let _ = tx.send(JobEvent::Paused(reason.to_string()));
                                }
                            }
                            if let Some(ref app_h) = worker.app {
                                emit_event(
                                    app_h,
                                    &pid,
                                    "paused_for_human",
                                    "WARN",
                                    reason,
                                    url,
                                    Some(reason.to_string()),
                                    None,
                                );
                            }
                        }
                        "browser_closed" => {
                            if let Some(active_id) = worker.state.clear_active() {
                                if let Some(tx) = worker.listeners.remove(&active_id) {
                                    let _ = tx.send(JobEvent::Done(serde_json::json!({
                                        "type": "error",
                                        "id": active_id,
                                        "message": "Cửa sổ Chrome đã đóng",
                                    })));
                                }
                            }
                            if let Some(ref app_h) = worker.app {
                                emit_event(
                                    app_h,
                                    &pid,
                                    "browser_closed",
                                    "INFO",
                                    "Chrome window closed",
                                    None,
                                    Some("closed_by_user".to_string()),
                                    None,
                                );
                            }
                        }
                        "completed"
                        | "sgt_comment_result"
                        | "fb_share_latest_result"
                        | "wa_send_text_result"
                        | "error" => {
                            let target_id =
                                ev_id.clone().or_else(|| worker.state.active_job_id.clone());
                            if let Some(ref tid) = target_id {
                                if ev_type == "completed" {
                                    if let Some(count) = val
                                        .get("actionsExecuted")
                                        .and_then(Value::as_u64)
                                        .map(|n| n as u32)
                                    {
                                        if count > 0 {
                                            let _ = chrome_profile_store::record_actions(
                                                &worker.config_dir,
                                                &pid,
                                                count,
                                            );
                                        }
                                    }
                                }
                                if let Some(tx) = worker.listeners.remove(tid) {
                                    let _ = tx.send(JobEvent::Done(val.clone()));
                                }
                                worker.state.finish_job(tid);
                            }
                            if let Some(ref app_h) = worker.app {
                                let level = if ev_type == "error" { "ERROR" } else { "INFO" };
                                let msg = val
                                    .get("message")
                                    .and_then(Value::as_str)
                                    .or_else(|| val.get("reason").and_then(Value::as_str))
                                    .unwrap_or(&ev_type);
                                let url = val.get("url").and_then(Value::as_str).map(String::from);
                                let reason =
                                    val.get("reason").and_then(Value::as_str).map(String::from);
                                let actions_executed = val
                                    .get("actionsExecuted")
                                    .and_then(Value::as_u64)
                                    .map(|n| n as u32);
                                emit_event(
                                    app_h,
                                    &pid,
                                    &ev_type,
                                    level,
                                    msg,
                                    url,
                                    reason,
                                    actions_executed,
                                );
                            }
                            // Immediately dispatch the next FIFO job on the same living Chrome!
                            worker.dispatch_next();
                        }
                        "browser_opened" | "window_shown" | "ready" => {
                            if let Some(ref app_h) = worker.app {
                                let url = val.get("url").and_then(Value::as_str).map(String::from);
                                emit_event(
                                    app_h, &pid, &ev_type, "INFO", &ev_type, url, None, None,
                                );
                            }
                        }
                        _ => {}
                    }
                }

                if let Ok(mut g) = workers_ref.lock() {
                    if let Some(mut worker) = g.remove(&pid) {
                        for (_, tx) in worker.listeners.drain() {
                            let _ = tx.send(JobEvent::Done(serde_json::json!({
                                "type": "error",
                                "message": "Sidecar process exited unexpectedly",
                            })));
                        }
                        let _ = worker.child.wait();
                        if let Some(ref app_h) = worker.app {
                            emit_event(
                                app_h,
                                &pid,
                                "session_ended",
                                "INFO",
                                "Chrome sidecar session ended",
                                None,
                                None,
                                None,
                            );
                        }
                    }
                }
            });
        }

        let worker = guard
            .get_mut(profile_id)
            .ok_or_else(|| AppError::State("Worker disappeared right after spawn".to_string()))?;
        if let Some(app_h) = app {
            worker.app = Some(app_h);
        }
        if let Some(tx) = listener {
            worker.listeners.insert(job.id.clone(), tx);
        }
        worker.state.enqueue(job);
        worker.dispatch_next();
        Ok(())
    }
}

impl Drop for ChromeSidecarManager {
    fn drop(&mut self) {
        self.stop_all();
    }
}

fn emit_event(
    app: &AppHandle,
    profile_id: &str,
    event_type: &str,
    level: &str,
    message: &str,
    url: Option<String>,
    reason: Option<String>,
    actions_executed: Option<u32>,
) {
    let event = ChromePlaywrightEvent {
        profile_id: profile_id.to_string(),
        event_type: event_type.to_string(),
        level: level.to_string(),
        message: message.to_string(),
        url,
        reason,
        actions_executed,
        timestamp: Utc::now().to_rfc3339(),
    };
    let _ = app.emit("chrome-playwright://event", event);
}

fn resolve_sidecar_entry(paths: &AppPaths) -> AppResult<(PathBuf, bool)> {
    let mut roots = Vec::new();
    if let Some(ref ws) = paths.workspace_root {
        roots.push(ws.join("sidecar"));
    }
    if let Ok(cwd) = std::env::current_dir() {
        roots.push(cwd.join("sidecar"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            roots.push(parent.join("sidecar"));
        }
    }

    for root in &roots {
        let dist = root.join("dist").join("index.js");
        if dist.is_file() {
            return Ok((dist, false));
        }
    }
    for root in &roots {
        let ts_entry = root.join("src").join("index.ts");
        if ts_entry.is_file() {
            return Ok((ts_entry, true));
        }
    }

    Err(AppError::Config(
        "Unable to locate sidecar/dist/index.js or sidecar/src/index.ts".to_string(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn job(id: &str) -> QueuedJob {
        QueuedJob {
            id: id.to_string(),
            payload: serde_json::json!({ "id": id, "cmd": "run_task" }),
            record_actions_on_complete: false,
        }
    }

    #[test]
    fn fifo_queue_runs_jobs_sequentially_and_tracks_status() {
        let mut q = ProfileQueueState::new();
        assert_eq!(q.status, "idle");
        assert!(q.pop_next_if_idle().is_none());

        q.enqueue(job("j1"));
        q.enqueue(job("j2"));
        q.enqueue(job("j3"));
        assert_eq!(q.queue.len(), 3);

        let first = q.pop_next_if_idle().expect("should pop j1");
        assert_eq!(first.id, "j1");
        assert_eq!(q.status, "running");
        assert_eq!(q.queue.len(), 2);

        // Cannot start j2 while j1 is active
        assert!(q.pop_next_if_idle().is_none());

        // Finishing wrong id does nothing
        assert!(!q.finish_job("j2"));
        assert_eq!(q.status, "running");

        // Finishing j1 returns to idle and allows j2
        assert!(q.finish_job("j1"));
        assert_eq!(q.status, "idle");

        let second = q.pop_next_if_idle().expect("should pop j2");
        assert_eq!(second.id, "j2");
        assert_eq!(q.clear_active().as_deref(), Some("j2"));
        assert_eq!(q.status, "idle");

        let third = q.pop_next_if_idle().expect("should pop j3");
        assert_eq!(third.id, "j3");
    }
}
