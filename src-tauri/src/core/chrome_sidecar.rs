use std::{
    collections::{HashMap, VecDeque},
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    process::{Child, ChildStdin, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc, Condvar, Mutex,
    },
    time::Duration,
};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter};

use crate::{
    core::{
        chrome_profile_store,
        logger::{log_shell, sidecar_log_level},
        node_sidecar::resolve_node_sidecar_entry,
        paths::AppPaths,
    },
    error::{AppError, AppResult},
    models::{
        auto_crm_deal::WaSendTextResult,
        chrome_playwright::{ChromePlaywrightEvent, ChromeProfile, ChromeTaskConfig},
        fb_share::SidecarShareResult,
        sgt_comment::SidecarCommentResult,
        LogTier,
    },
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TaskLane {
    Facebook,
    CrmLead,
}

impl TaskLane {
    pub fn as_str(&self) -> &'static str {
        match self {
            TaskLane::Facebook => "facebook",
            TaskLane::CrmLead => "crm_lead",
        }
    }

    pub fn from_str_opt(raw: Option<&str>) -> Option<Self> {
        match raw.map(str::trim) {
            Some("facebook") => Some(TaskLane::Facebook),
            Some("crm_lead") => Some(TaskLane::CrmLead),
            _ => None,
        }
    }

    pub fn from_url(url: Option<&str>) -> Self {
        let Some(raw) = url.map(str::trim).filter(|s| !s.is_empty()) else {
            return TaskLane::Facebook;
        };
        let lower = raw.to_ascii_lowercase();
        let after_scheme = lower
            .split_once("://")
            .map(|(_, rest)| rest)
            .unwrap_or(&lower);
        let host = after_scheme.split(['/', '?', '#']).next().unwrap_or("");
        let is_fb = host == "facebook.com"
            || host.ends_with(".facebook.com")
            || host == "fb.com"
            || host.ends_with(".fb.com")
            || host == "messenger.com"
            || host.ends_with(".messenger.com");
        if is_fb {
            TaskLane::Facebook
        } else {
            TaskLane::CrmLead
        }
    }
}

#[derive(Debug, Clone)]
pub struct QueuedJob {
    pub id: String,
    pub lane: TaskLane,
    pub payload: Value,
    #[allow(dead_code)]
    pub record_actions_on_complete: bool,
}

#[derive(Debug, Clone)]
pub struct LaneQueueState {
    pub status: String,
    pub queue: VecDeque<QueuedJob>,
    pub active_job_id: Option<String>,
}

impl LaneQueueState {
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

    pub fn pop_next_if_idle(&mut self) -> Option<QueuedJob> {
        if self.active_job_id.is_some() {
            return None;
        }
        let job = self.queue.pop_front()?;
        self.active_job_id = Some(job.id.clone());
        self.status = "running".to_string();
        Some(job)
    }

    pub fn finish_job(&mut self, job_id: &str) -> bool {
        if self.active_job_id.as_deref() == Some(job_id) {
            self.active_job_id = None;
            self.status = "idle".to_string();
            return true;
        }
        false
    }

    pub fn clear_active(&mut self) -> Option<String> {
        self.status = "idle".to_string();
        self.active_job_id.take()
    }

    pub fn cancel_queued(&mut self) -> Vec<String> {
        self.queue.drain(..).map(|j| j.id).collect()
    }
}

#[derive(Debug, Clone)]
pub struct ProfileQueueState {
    pub facebook: LaneQueueState,
    pub crm_lead: LaneQueueState,
}

impl ProfileQueueState {
    pub fn new() -> Self {
        Self {
            facebook: LaneQueueState::new(),
            crm_lead: LaneQueueState::new(),
        }
    }

    fn lane_mut(&mut self, lane: TaskLane) -> &mut LaneQueueState {
        match lane {
            TaskLane::Facebook => &mut self.facebook,
            TaskLane::CrmLead => &mut self.crm_lead,
        }
    }

    fn lane_ref(&self, lane: TaskLane) -> &LaneQueueState {
        match lane {
            TaskLane::Facebook => &self.facebook,
            TaskLane::CrmLead => &self.crm_lead,
        }
    }

    pub fn enqueue(&mut self, job: QueuedJob) {
        self.lane_mut(job.lane).enqueue(job);
    }

    pub fn pop_next_if_idle(&mut self, lane: TaskLane) -> Option<QueuedJob> {
        self.lane_mut(lane).pop_next_if_idle()
    }

    pub fn finish_job(&mut self, job_id: &str) -> Option<TaskLane> {
        if self.facebook.finish_job(job_id) {
            return Some(TaskLane::Facebook);
        }
        if self.crm_lead.finish_job(job_id) {
            return Some(TaskLane::CrmLead);
        }
        None
    }

    pub fn active_job_for_lane(&self, lane: TaskLane) -> Option<String> {
        self.lane_ref(lane).active_job_id.clone()
    }

    pub fn set_lane_status(&mut self, lane: TaskLane, status: &str) {
        self.lane_mut(lane).status = status.to_string();
    }

    pub fn cancel_queued_for_lane(&mut self, lane: TaskLane) -> Vec<String> {
        self.lane_mut(lane).cancel_queued()
    }

    pub fn clear_all_active(&mut self) -> Vec<String> {
        let mut cleared = Vec::new();
        if let Some(id) = self.facebook.clear_active() {
            cleared.push(id);
        }
        if let Some(id) = self.crm_lead.clear_active() {
            cleared.push(id);
        }
        cleared
    }

    pub fn overall_status(&self) -> String {
        if self.facebook.status == "paused_for_human" || self.crm_lead.status == "paused_for_human"
        {
            "paused_for_human".to_string()
        } else if self.facebook.status == "running" || self.crm_lead.status == "running" {
            "running".to_string()
        } else if self.facebook.status == "error" || self.crm_lead.status == "error" {
            "error".to_string()
        } else {
            "idle".to_string()
        }
    }

    #[allow(dead_code)]
    pub fn total_queue_len(&self) -> usize {
        self.facebook.queue.len() + self.crm_lead.queue.len()
    }
}

/// Trạng thái khóa độc quyền theo thứ tự FIFO cho nhóm tác vụ Facebook
/// (`Auto Comment` <-> `FB Auto Share` <-> `Chrome FB Task`).
#[derive(Default)]
struct FbBatchState {
    /// Định danh kỹ thuật (owner_key) của tác vụ đang giữ quyền chạy.
    active_owner: Option<String>,
    /// Tên hiển thị của tác vụ đang giữ quyền (dùng để báo cho tác vụ chờ).
    active_label: Option<String>,
    /// Hàng đợi số thứ tự (ticket) của các tác vụ đang chờ đến lượt.
    queue_order: VecDeque<u64>,
    /// Bộ đếm cấp số thứ tự tăng dần cho mỗi yêu cầu mới.
    next_ticket: u64,
}

/// Thành phần đồng bộ dùng chung giữa các thread để điều phối hàng đợi tác vụ Facebook.
#[derive(Default)]
struct FbBatchInner {
    /// Trạng thái hàng đợi và chủ sở hữu hiện tại, bảo vệ bằng `Mutex`.
    state: Mutex<FbBatchState>,
    /// Biến điều kiện để đánh thức các tác vụ đang chờ khi có thay đổi (nhả khóa hoặc hủy).
    condvar: Condvar,
    /// Cờ hủy không dùng khóa (`AtomicBool`) cho `FB Auto Share`, tránh self-deadlock khi kiểm tra hủy.
    fb_share_cancelled: AtomicBool,
}

/// RAII (Resource Acquisition Is Initialization) guard giữ quyền độc quyền của nhóm tác vụ Facebook.
/// Khi biến này bị `drop`, nó tự động giải phóng khóa và đánh thức tác vụ kế tiếp trong hàng đợi FIFO.
pub struct FacebookBatchGuard {
    inner: Arc<FbBatchInner>,
    owner_key: String,
}

impl Drop for FacebookBatchGuard {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.inner.state.lock() {
            // Chỉ giải phóng nếu đúng là chủ sở hữu hiện tại, tránh nhả nhầm khóa của tác vụ khác.
            if guard.active_owner.as_deref() == Some(self.owner_key.as_str()) {
                guard.active_owner = None;
                guard.active_label = None;
            }
            self.inner.condvar.notify_all();
        }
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
        for lane in [TaskLane::Facebook, TaskLane::CrmLead] {
            while let Some(job) = self.state.pop_next_if_idle(lane) {
                if let Err(err) = self.write_json(&job.payload) {
                    let job_id = job.id.clone();
                    log_shell(
                        &self.logs_dir,
                        "ERROR",
                        &format!("[chrome] Failed to write job {job_id} to sidecar stdin: {err}"),
                    );
                    self.state.finish_job(&job_id);
                    if let Some(tx) = self.listeners.remove(&job_id) {
                        let _ = tx.send(JobEvent::Done(serde_json::json!({
                            "type": "error",
                            "id": job_id,
                            "lane": lane.as_str(),
                            "message": format!("Failed to send job to sidecar: {err}"),
                        })));
                    }
                    continue;
                }
                break;
            }
        }
    }
}

/// Phục vụ nhiều profile</br>
/// Điều phối playwright chromium (chạy trong sidecar - tiến trình node) cho từng profile
#[derive(Default, Clone)]
pub struct ChromeSidecarManager {
    /// mỗi worker chứa các các kênh giao tiếp với sidecar và quản lý task, mỗi chrome sẽ chạy song song các task theo Lane
    workers: Arc<Mutex<HashMap<String, ProfileWorker>>>,
    fb_batch: Arc<FbBatchInner>,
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
                    .map(|(k, v)| (k.clone(), v.state.overall_status()))
                    .collect()
            })
            .unwrap_or_default()
    }

    #[allow(dead_code)]
    pub fn queue_len(&self, profile_id: &str) -> usize {
        self.workers
            .lock()
            .ok()
            .and_then(|g| g.get(profile_id).map(|w| w.state.total_queue_len()))
            .unwrap_or(0)
    }

    /// Acquires exclusive FIFO access for a Facebook task group operation.
    /// Calls `on_waiting(current_holder_label)` once if another Facebook task is active.
    /// Polls `is_cancelled()` every 250ms while waiting so users can cancel queued runs immediately.
    pub fn acquire_facebook_batch<FCancel, FWait>(
        &self,
        owner_key: &str,
        owner_label: &str,
        is_cancelled: FCancel,
        mut on_waiting: FWait,
    ) -> Option<FacebookBatchGuard>
    where
        FCancel: Fn() -> bool,
        FWait: FnMut(&str),
    {
        let mut guard = self.fb_batch.state.lock().ok()?;
        let ticket = guard.next_ticket;
        guard.next_ticket = guard.next_ticket.wrapping_add(1);
        guard.queue_order.push_back(ticket);

        let mut notified_waiting = false;
        loop {
            // Drop mutex before calling user-supplied callback to prevent re-entrant self-deadlock.
            drop(guard);
            let cancelled = is_cancelled();
            guard = self.fb_batch.state.lock().ok()?;

            if cancelled {
                if let Some(pos) = guard.queue_order.iter().position(|t| *t == ticket) {
                    guard.queue_order.remove(pos);
                }
                self.fb_batch.condvar.notify_all();
                return None;
            }

            let is_my_turn =
                guard.active_owner.is_none() && guard.queue_order.front().copied() == Some(ticket);
            if is_my_turn {
                guard.queue_order.pop_front();
                guard.active_owner = Some(owner_key.to_string());
                guard.active_label = Some(owner_label.to_string());
                return Some(FacebookBatchGuard {
                    inner: Arc::clone(&self.fb_batch),
                    owner_key: owner_key.to_string(),
                });
            }

            if !notified_waiting {
                let holder = guard
                    .active_label
                    .clone()
                    .unwrap_or_else(|| "Facebook Task".to_string());
                notified_waiting = true;
                drop(guard);
                on_waiting(&holder);
                guard = self.fb_batch.state.lock().ok()?;
                continue;
            }

            let (next_guard, _) = self
                .fb_batch
                .condvar
                .wait_timeout(guard, Duration::from_millis(250))
                .ok()?;
            guard = next_guard;
        }
    }

    pub fn is_facebook_batch_owner(&self, owner_key: &str) -> bool {
        self.fb_batch
            .state
            .lock()
            .map(|g| g.active_owner.as_deref() == Some(owner_key))
            .unwrap_or(false)
    }

    pub fn reset_fb_share_cancel(&self) {
        self.fb_batch
            .fb_share_cancelled
            .store(false, Ordering::SeqCst);
    }

    pub fn request_fb_share_cancel(&self) {
        self.fb_batch
            .fb_share_cancelled
            .store(true, Ordering::SeqCst);
        self.fb_batch.condvar.notify_all();
    }

    pub fn is_fb_share_cancelled(&self) -> bool {
        self.fb_batch.fb_share_cancelled.load(Ordering::SeqCst)
    }

    pub fn start_manual_session(
        &self,
        app: &AppHandle,
        paths: &AppPaths,
        profile: &ChromeProfile,
        url: Option<String>,
    ) -> AppResult<()> {
        let lane = TaskLane::from_url(url.as_deref());
        self.start_manual_session_on_lane(app, paths, profile, lane, url)
    }

    pub fn start_manual_session_on_lane(
        &self,
        app: &AppHandle,
        paths: &AppPaths,
        profile: &ChromeProfile,
        lane: TaskLane,
        url: Option<String>,
    ) -> AppResult<()> {
        let job_id = format!("manual-{}-{}", lane.as_str(), Utc::now().timestamp_millis());
        let default_url = match lane {
            TaskLane::Facebook => "https://www.facebook.com",
            TaskLane::CrmLead => "https://web.whatsapp.com/",
        };
        let payload = serde_json::json!({
            "id": job_id,
            "cmd": "open_manual",
            "lane": lane.as_str(),
            "userDataDir": profile.user_data_dir,
            "url": url.unwrap_or_else(|| default_url.to_string()),
        });
        self.ensure_worker_and_enqueue(
            Some(app.clone()),
            paths,
            &profile.id,
            QueuedJob {
                id: job_id,
                lane,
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
            "lane": TaskLane::Facebook.as_str(),
            "userDataDir": profile.user_data_dir,
            "task": task,
        });
        self.ensure_worker_and_enqueue(
            Some(app.clone()),
            paths,
            &profile.id,
            QueuedJob {
                id: job_id,
                lane: TaskLane::Facebook,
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
            "Em đã đưa cửa sổ Chrome lên màn hình chính rồi ạ.",
            None,
            None,
            None,
        );
        Ok(())
    }

    pub fn resume_profile(&self, app: &AppHandle, profile_id: &str) -> AppResult<()> {
        self.resume_lane(app, profile_id, TaskLane::Facebook)
    }

    pub fn resume_lane(&self, app: &AppHandle, profile_id: &str, lane: TaskLane) -> AppResult<()> {
        let mut guard = self
            .workers
            .lock()
            .map_err(|_| AppError::State("Failed to lock sidecar workers".to_string()))?;
        let worker = guard.get_mut(profile_id).ok_or_else(|| {
            AppError::State(format!("No active session for profile {profile_id}"))
        })?;
        worker.write_json(&serde_json::json!({
            "cmd": "resume",
            "lane": lane.as_str(),
        }))?;
        worker.state.set_lane_status(lane, "running");
        emit_event(
            app,
            profile_id,
            "resumed",
            "INFO",
            &format!(
                "Em đã tiếp tục chạy tác vụ [{}] sau khi anh/chị kiểm tra.",
                lane.as_str()
            ),
            None,
            None,
            None,
        );
        Ok(())
    }

    /// TODO: Cần xem lại - xem xét xóa
    /// Cancels the currently running Facebook task while keeping the Chrome window and other lanes alive.
    pub fn stop_profile(&self, app: &AppHandle, profile_id: &str) -> AppResult<()> {
        self.stop_lane(app, profile_id, TaskLane::Facebook)
    }

    /// Cancels queued and active work on a specific lane while keeping other lanes alive.
    pub fn stop_lane(&self, app: &AppHandle, profile_id: &str, lane: TaskLane) -> AppResult<()> {
        let mut guard = self
            .workers
            .lock()
            .map_err(|_| AppError::State("Failed to lock sidecar workers".to_string()))?;
        if let Some(worker) = guard.get_mut(profile_id) {
            let cancelled_ids = worker.state.cancel_queued_for_lane(lane);
            for cid in cancelled_ids {
                if let Some(tx) = worker.listeners.remove(&cid) {
                    let _ = tx.send(JobEvent::Done(serde_json::json!({
                        "type": "error",
                        "id": cid,
                        "lane": lane.as_str(),
                        "message": "Đã dừng tác vụ bởi người dùng",
                    })));
                }
            }
            let _ = worker.write_json(&serde_json::json!({
                "cmd": "stop",
                "lane": lane.as_str(),
            }));
            emit_event(
                app,
                profile_id,
                "stopped",
                "WARN",
                &format!(
                    "Em đã dừng tác vụ [{}] (cửa sổ Chrome vẫn giữ mở ạ).",
                    lane.as_str()
                ),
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
                "Em đã đóng trình duyệt Chrome rồi ạ.",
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
            "lane": TaskLane::Facebook.as_str(),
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
                lane: TaskLane::Facebook,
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
            "lane": TaskLane::Facebook.as_str(),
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
                lane: TaskLane::Facebook,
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
            "lane": TaskLane::CrmLead.as_str(),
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
                lane: TaskLane::CrmLead,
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

    /// Tạo worker stdin, stdout và stderr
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
            // nếu chưa có worker cho profile
            let (entry, use_tsx) =
                resolve_node_sidecar_entry(app.as_ref(), paths, "chrome-playwright")?;
            let sidecar_dir = entry
                .parent()
                .and_then(|p| p.parent())
                .ok_or_else(|| AppError::Config("Invalid sidecar path".to_string()))?;

            let mut cmd = Command::new("node");
            if use_tsx {
                cmd.arg("--import").arg("tsx");
            }
            if std::env::var_os("LOG_LEVEL").is_none() {
                cmd.env("LOG_LEVEL", sidecar_log_level());
            }
            tracing::debug!(
                profile_id = %profile_id,
                entry = %entry.display(),
                use_tsx,
                cwd = %sidecar_dir.display(),
                "Spawning chrome-playwright sidecar"
            );
            log_shell(
                &paths.logs_dir,
                "INFO",
                &format!(
                    "[chrome:{profile_id}] Spawning sidecar: {} (use_tsx={use_tsx}, cwd={})",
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
                .map_err(|e| AppError::Io(format!("Failed to launch Node sidecar: {e}")))?;

            let stdin = child
                .stdin
                .take()
                .ok_or_else(|| AppError::Io("Failed to open sidecar stdin".to_string()))?;
            let stdout = child
                .stdout
                .take()
                .ok_or_else(|| AppError::Io("Failed to open sidecar stdout".to_string()))?;
            let stderr = child.stderr.take();

            if let Some(stderr_stream) = stderr {
                let err_pid = profile_id.to_string();
                let err_logs_dir = paths.logs_dir.clone();
                std::thread::spawn(move || {
                    let reader = BufReader::new(stderr_stream);
                    for line in reader.lines().map_while(Result::ok) {
                        let trimmed = line.trim();
                        if !trimmed.is_empty() {
                            log_shell(
                                &err_logs_dir,
                                "ERROR",
                                &format!("[chrome:{err_pid}:stderr] {trimmed}"),
                            );
                        }
                    }
                });
            }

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

            // Tạo thread để đọc stdout từ Node -> Rust
            std::thread::spawn(move || {
                let reader = BufReader::new(stdout);
                for line in reader.lines().map_while(Result::ok) {
                    let trimmed = line.trim();
                    if trimmed.is_empty() {
                        continue;
                    }
                    let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
                        log_shell(&logs_dir, "WARN", &format!("[chrome:{pid}] {trimmed}"));
                        continue;
                    };

                    let ev_type = val
                        .get("type")
                        .and_then(Value::as_str)
                        .unwrap_or("log")
                        .to_string();
                    let ev_id = val.get("id").and_then(Value::as_str).map(String::from);
                    let ev_lane = TaskLane::from_str_opt(val.get("lane").and_then(Value::as_str));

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
                            let target_id = ev_id.clone().or_else(|| {
                                ev_lane.and_then(|l| worker.state.active_job_for_lane(l))
                            });
                            if let Some(tid) = target_id {
                                if let Some(tx) = worker.listeners.get(&tid) {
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
                            let lane = ev_lane.unwrap_or(TaskLane::Facebook);
                            worker.state.set_lane_status(lane, "paused_for_human");
                            let reason = val
                                .get("reason")
                                .and_then(Value::as_str)
                                .unwrap_or("fb_login");
                            let url = val.get("url").and_then(Value::as_str).map(String::from);
                            let target_id = ev_id
                                .clone()
                                .or_else(|| worker.state.active_job_for_lane(lane));
                            if let Some(tid) = target_id {
                                if let Some(tx) = worker.listeners.get(&tid) {
                                    let _ = tx.send(JobEvent::Paused(reason.to_string()));
                                }
                            }
                            if let Some(ref app_h) = worker.app {
                                emit_event(
                                    app_h,
                                    &pid,
                                    "paused_for_human",
                                    "WARN",
                                    &format!("Em đang tạm dừng để anh/chị kiểm tra thủ công ({reason})."),
                                    url,
                                    Some(reason.to_string()),
                                    None,
                                );
                            }
                        }
                        "browser_closed" => {
                            for active_id in worker.state.clear_all_active() {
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
                                    "Cửa sổ Chrome đã được đóng lại ạ.",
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
                            let target_id = ev_id.clone().or_else(|| {
                                ev_lane.and_then(|l| worker.state.active_job_for_lane(l))
                            });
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
                                let default_msg = match ev_type.as_str() {
                                    "completed" => "Em đã hoàn thành tác vụ Chrome rồi ạ.",
                                    "sgt_comment_result" => "Em đã nhận kết quả tác vụ bình luận.",
                                    "fb_share_latest_result" => "Em đã nhận kết quả tác vụ chia sẻ Facebook.",
                                    "wa_send_text_result" => "Em đã nhận kết quả gửi tin nhắn WhatsApp.",
                                    "error" => "Em gặp sự cố khi chạy tác vụ Chrome ạ.",
                                    _ => ev_type.as_str(),
                                };
                                let msg = val
                                    .get("message")
                                    .and_then(Value::as_str)
                                    .or_else(|| val.get("reason").and_then(Value::as_str))
                                    .unwrap_or(default_msg);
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
                            worker.dispatch_next();
                        }
                        "browser_opened" | "window_shown" | "ready" => {
                            if let Some(ref app_h) = worker.app {
                                let url = val.get("url").and_then(Value::as_str).map(String::from);
                                let msg = match ev_type.as_str() {
                                    "browser_opened" => "Em đã mở cửa sổ trình duyệt Chrome.",
                                    "window_shown" => "Em đã đưa cửa sổ Chrome lên màn hình chính.",
                                    "ready" => "Tiến trình Chrome đã sẵn sàng.",
                                    _ => ev_type.as_str(),
                                };
                                emit_event(
                                    app_h, &pid, &ev_type, "INFO", msg, url, None, None,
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
                                "Phiên làm việc Chrome sidecar đã kết thúc ạ.",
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

    /// Chỉ đóng Chrome nếu profile không còn job đang chạy hoặc đang chờ ở cả 2 lane.
    pub fn close_browser_if_idle(&self, app: &AppHandle, profile_id: &str) -> AppResult<()> {
        let is_idle = {
            let guard = self
                .workers
                .lock()
                .map_err(|_| AppError::State("Failed to lock sidecar workers".to_string()))?;
            guard
                .get(profile_id)
                .map(|w| w.state.overall_status() == "idle" && w.state.total_queue_len() == 0)
                .unwrap_or(false)
        };
        if is_idle {
            self.close_browser(app, profile_id)?;
        }
        Ok(())
    }
}

impl Drop for ChromeSidecarManager {
    fn drop(&mut self) {
        // Only terminate active sidecar processes when the final handle drops.
        // Clones handed to background commands share the same Arc and must NOT kill Chrome.
        tracing::debug!(
            strong_count = Arc::strong_count(&self.workers),
            "ChromeSidecarManager dropped"
        );
        if Arc::strong_count(&self.workers) == 1 {
            self.stop_all();
        }
    }
}

fn tier_for_chrome_event(event_type: &str, level: &str) -> LogTier {
    if level.eq_ignore_ascii_case("DEBUG") || level.eq_ignore_ascii_case("TRACE") {
        return LogTier::Debug;
    }
    match event_type {
        "paused_for_human" | "completed" | "error" | "stopped" => LogTier::Milestone,
        "window_shown" | "browser_opened" | "ready" => LogTier::Debug,
        _ => LogTier::from_level(level),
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
        tier: tier_for_chrome_event(event_type, level),
        message: message.to_string(),
        url,
        reason,
        actions_executed,
        timestamp: Utc::now().to_rfc3339(),
    };
    let _ = app.emit("chrome-playwright://event", event);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicBool, Ordering};

    fn job(id: &str, lane: TaskLane) -> QueuedJob {
        QueuedJob {
            id: id.to_string(),
            lane,
            payload: serde_json::json!({ "id": id, "lane": lane.as_str() }),
            record_actions_on_complete: false,
        }
    }

    #[test]
    fn multi_lane_queue_runs_fb_sequentially_and_crm_lead_in_parallel() {
        let mut q = ProfileQueueState::new();
        assert_eq!(q.overall_status(), "idle");
        assert!(q.pop_next_if_idle(TaskLane::Facebook).is_none());
        assert!(q.pop_next_if_idle(TaskLane::CrmLead).is_none());

        q.enqueue(job("fb1", TaskLane::Facebook));
        q.enqueue(job("fb2", TaskLane::Facebook));
        q.enqueue(job("wa1", TaskLane::CrmLead));

        // Pop fb1: Facebook becomes running and blocks fb2
        let first_fb = q
            .pop_next_if_idle(TaskLane::Facebook)
            .expect("should pop fb1");
        assert_eq!(first_fb.id, "fb1");
        assert!(q.pop_next_if_idle(TaskLane::Facebook).is_none());
        assert_eq!(q.overall_status(), "running");

        // CrmLead pops concurrently while Facebook is still running!
        let first_wa = q
            .pop_next_if_idle(TaskLane::CrmLead)
            .expect("should pop wa1 concurrently");
        assert_eq!(first_wa.id, "wa1");
        assert_eq!(
            q.active_job_for_lane(TaskLane::Facebook).as_deref(),
            Some("fb1")
        );
        assert_eq!(
            q.active_job_for_lane(TaskLane::CrmLead).as_deref(),
            Some("wa1")
        );

        // Finishing wa1 idles CrmLead while Facebook stays running
        assert_eq!(q.finish_job("wa1"), Some(TaskLane::CrmLead));
        assert_eq!(q.crm_lead.status, "idle");
        assert_eq!(q.facebook.status, "running");
        assert_eq!(q.overall_status(), "running");

        // Finishing fb1 idles Facebook and allows fb2 to run
        assert_eq!(q.finish_job("fb1"), Some(TaskLane::Facebook));
        let second_fb = q
            .pop_next_if_idle(TaskLane::Facebook)
            .expect("should pop fb2");
        assert_eq!(second_fb.id, "fb2");
    }

    #[test]
    fn cancel_queued_for_lane_only_affects_target_lane() {
        let mut q = ProfileQueueState::new();
        q.enqueue(job("fb1", TaskLane::Facebook));
        q.enqueue(job("fb2", TaskLane::Facebook));
        q.enqueue(job("wa1", TaskLane::CrmLead));
        q.enqueue(job("wa2", TaskLane::CrmLead));

        let cancelled = q.cancel_queued_for_lane(TaskLane::Facebook);
        assert_eq!(cancelled, vec!["fb1".to_string(), "fb2".to_string()]);
        assert_eq!(q.facebook.queue.len(), 0);
        assert_eq!(q.crm_lead.queue.len(), 2);
    }

    #[test]
    fn facebook_batch_coordinator_serializes_fifo_and_supports_cancel() {
        let mgr = ChromeSidecarManager::new();
        let guard1 = mgr
            .acquire_facebook_batch("sgt_comment", "SGT Auto Comment", || false, |_| {})
            .expect("first owner should acquire immediately");
        assert!(mgr.is_facebook_batch_owner("sgt_comment"));

        // Cancel while waiting should return None quickly without disturbing guard1
        let cancel_flag = Arc::new(AtomicBool::new(false));
        let cancel_clone = Arc::clone(&cancel_flag);
        let waited = Arc::new(AtomicBool::new(false));
        let waited_clone = Arc::clone(&waited);
        let mgr_clone = mgr.clone();

        let waiter = std::thread::spawn(move || {
            mgr_clone.acquire_facebook_batch(
                "fb_share",
                "FB Auto Share",
                || cancel_clone.load(Ordering::SeqCst),
                |holder| {
                    assert_eq!(holder, "SGT Auto Comment");
                    waited_clone.store(true, Ordering::SeqCst);
                },
            )
        });

        std::thread::sleep(Duration::from_millis(80));
        assert!(waited.load(Ordering::SeqCst));
        cancel_flag.store(true, Ordering::SeqCst);
        assert!(waiter.join().unwrap().is_none());
        assert!(mgr.is_facebook_batch_owner("sgt_comment"));

        // Dropping guard1 frees the Facebook batch for fb_share
        drop(guard1);
        let guard2 = mgr
            .acquire_facebook_batch("fb_share", "FB Auto Share", || false, |_| {})
            .expect("fb_share should acquire once sgt_comment finishes");
        assert!(mgr.is_facebook_batch_owner("fb_share"));
        drop(guard2);
    }

    #[test]
    fn fb_share_batch_acquire_and_cancel_do_not_deadlock() {
        let mgr = ChromeSidecarManager::new();
        mgr.reset_fb_share_cancel();

        // Immediate acquire using is_fb_share_cancelled() must not self-deadlock.
        let guard = mgr
            .acquire_facebook_batch(
                "fb_share",
                "FB Auto Share",
                || mgr.is_fb_share_cancelled(),
                |_| {},
            )
            .expect("fb_share should acquire immediately without deadlock");
        assert!(mgr.is_facebook_batch_owner("fb_share"));
        drop(guard);

        // Cancelling via request_fb_share_cancel() while queued must unblock cleanly.
        let holder = mgr
            .acquire_facebook_batch("sgt_comment", "SGT Auto Comment", || false, |_| {})
            .expect("sgt_comment should hold batch");
        let mgr_waiter = mgr.clone();
        let waiter = std::thread::spawn(move || {
            mgr_waiter.acquire_facebook_batch(
                "fb_share",
                "FB Auto Share",
                || mgr_waiter.is_fb_share_cancelled(),
                |_| {},
            )
        });
        std::thread::sleep(Duration::from_millis(60));
        mgr.request_fb_share_cancel();
        assert!(waiter.join().unwrap().is_none());
        drop(holder);
    }
}
