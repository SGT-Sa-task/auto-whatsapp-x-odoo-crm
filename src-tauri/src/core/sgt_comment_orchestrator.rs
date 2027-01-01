use std::{
    fs,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
};

use chrono::Utc;
use tauri::{AppHandle, Emitter, Manager};

use crate::{
    core::{
        chrome_profile_store,
        chrome_sidecar::TaskLane,
        odoo_auth::{load_s360_auth_config, load_s360_session},
        sgt_comment_odoo, sgt_comment_store,
    },
    error::{AppError, AppResult},
    models::{
        sgt_comment::{
            PendingCommentTask, PendingStage, RunHistoryEntry, RunSnapshot, RunState,
            RunTaskResult, SgtCommentEvent, SgtCommentRunOptions, SgtCommentTask,
        },
        LogTier,
    },
    state::AppState,
};

#[derive(Default)]
pub struct SgtCommentOrchestrator {
    pub snapshot: Arc<Mutex<RunSnapshot>>,
    pub stop_flag: Arc<AtomicBool>,
}

impl SgtCommentOrchestrator {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn current_snapshot(&self) -> RunSnapshot {
        self.snapshot.lock().map(|g| g.clone()).unwrap_or_default()
    }

    fn emit_snapshot(&self, app: &AppHandle) {
        let snap = self.current_snapshot();
        let _ = app.emit(
            "sgt-comment://event",
            SgtCommentEvent::Snapshot { snapshot: snap },
        );
    }

    fn update_snapshot<F: FnOnce(&mut RunSnapshot)>(&self, app: &AppHandle, f: F) {
        if let Ok(mut g) = self.snapshot.lock() {
            f(&mut g);
        }
        self.emit_snapshot(app);
    }

    fn emit_log(app: &AppHandle, level: &str, message: &str, task_id: Option<i64>) {
        Self::emit_log_with_tier(app, level, LogTier::from_level(level), message, task_id);
    }

    fn emit_log_with_tier(
        app: &AppHandle,
        level: &str,
        tier: LogTier,
        message: &str,
        task_id: Option<i64>,
    ) {
        let _ = app.emit(
            "sgt-comment://event",
            SgtCommentEvent::Log {
                level: level.to_string(),
                tier,
                message: message.to_string(),
                task_id,
                timestamp: Utc::now().to_rfc3339(),
            },
        );
    }

    pub fn request_stop(&self, app: &AppHandle) -> AppResult<()> {
        self.stop_flag.store(true, Ordering::SeqCst);
        let profile_id = self.current_snapshot().profile_id;
        self.update_snapshot(app, |s| {
            if s.state == RunState::Running || s.state == RunState::PausedForHuman {
                s.state = RunState::Stopping;
                s.pause_reason = None;
            }
        });
        if let Some(pid) = profile_id {
            let state = app.state::<AppState>();
            if state.chrome_sidecar.is_facebook_batch_owner("sgt_comment") {
                let _ = state
                    .chrome_sidecar
                    .stop_lane(app, &pid, TaskLane::Facebook);
            }
        }
        Ok(())
    }

    pub fn resume_human_pause(&self, app: &AppHandle) -> AppResult<()> {
        let snap = self.current_snapshot();
        if snap.state != RunState::PausedForHuman {
            return Err(AppError::State(
                "Phiên chạy hiện không ở trạng thái tạm dừng".to_string(),
            ));
        }
        if let Some(pid) = snap.profile_id {
            let state = app.state::<AppState>();
            state
                .chrome_sidecar
                .resume_lane(app, &pid, TaskLane::Facebook)?;
        }
        self.update_snapshot(app, |s| {
            s.state = RunState::Running;
            s.pause_reason = None;
        });
        Ok(())
    }

    pub fn start_run(
        &self,
        app: &AppHandle,
        options: SgtCommentRunOptions,
    ) -> AppResult<RunSnapshot> {
        {
            let guard = self.snapshot.lock().map_err(|_| {
                AppError::State("Không khóa được trạng thái orchestrator".to_string())
            })?;
            if guard.state != RunState::Idle {
                return Err(AppError::State(
                    "Đang có một phiên Auto Comment chạy dở".to_string(),
                ));
            }
        }

        let target = options.target.clamp(1, 50);
        let run_id = format!("run-{}", Utc::now().timestamp_millis());
        self.stop_flag.store(false, Ordering::SeqCst);

        self.update_snapshot(app, |s| {
            s.state = RunState::Running;
            s.run_id = Some(run_id.clone());
            s.profile_id = Some(options.profile_id.clone());
            s.current_task_id = None;
            s.done = 0;
            s.total = target;
            s.pause_reason = None;
        });

        let app_handle = app.clone();
        std::thread::spawn(move || {
            execute_run_loop(&app_handle, run_id, options, target);
        });

        Ok(self.current_snapshot())
    }
}

fn sgt_auth_pair(app: &AppHandle) -> AppResult<(String, String, String)> {
    let state = app.state::<AppState>();
    let base_url = state.odoo_auth_config.url.clone();
    let session = state
        .auth_session
        .lock()
        .map_err(|_| AppError::State("Không khóa được auth_session".to_string()))?
        .clone()
        .ok_or_else(|| AppError::Auth("Bạn chưa đăng nhập Odoo SGT".to_string()))?;
    let username = format!("uid_{}", session.uid);
    Ok((base_url, session.session_id, username))
}

fn submit_to_systems(
    app: &AppHandle,
    config_dir: &std::path::Path,
    sgt_url: &str,
    sgt_session_id: &str,
    username: &str,
    task_id: i64,
    task_project: &str,
    gb_sync_id: Option<&str>,
    comment_url: &str,
    initial_stage: PendingStage,
) -> AppResult<()> {
    // Stage 1: Submit to SGT if not already done
    if initial_stage != PendingStage::SgtDone {
        let fresh = sgt_comment_odoo::fetch_my_tasks(sgt_url, sgt_session_id, 7)?;
        let already = fresh.iter().any(|t| {
            t.id == task_id
                && t.comment_url
                    .as_deref()
                    .map(|u| u.trim() == comment_url.trim())
                    .unwrap_or(false)
        });
        if !already {
            sgt_comment_odoo::submit_comment_link(sgt_url, sgt_session_id, task_id, comment_url)?;
        }
        sgt_comment_store::update_pending_stage(
            config_dir,
            sgt_url,
            username,
            task_id,
            PendingStage::SgtDone,
            Some(comment_url.to_string()),
            None,
        )?;
        let _ = app.emit("sgt-comment://event", SgtCommentEvent::PendingChanged);
    }

    // Stage 2: Sync to Social360 if task carries gb_sync_id
    if let Some(sync_id) = gb_sync_id.filter(|s| !s.trim().is_empty()) {
        let s360_cfg = load_s360_auth_config(config_dir);
        let s360_sess = load_s360_session(config_dir)?.ok_or_else(|| {
            AppError::Auth("Task có gb_sync_id nhưng chưa đăng nhập Social360".to_string())
        })?;
        let schema = sgt_comment_odoo::detect_task_report(&s360_cfg.url, &s360_sess.session_id)?;
        if let Some(twin_id) =
            sgt_comment_odoo::find_twin_task_id(&s360_cfg.url, &s360_sess.session_id, sync_id)?
        {
            let exists = sgt_comment_odoo::has_report_line(
                &s360_cfg.url,
                &s360_sess.session_id,
                &schema,
                twin_id,
                comment_url,
            )?;
            if !exists {
                let title = if task_project.trim().is_empty() {
                    "Comment - GB".to_string()
                } else {
                    format!("Comment - {task_project}")
                };
                sgt_comment_odoo::add_report_line(
                    &s360_cfg.url,
                    &s360_sess.session_id,
                    &schema,
                    twin_id,
                    comment_url,
                    &title,
                )?;
            }
            let _ = sgt_comment_odoo::close_task_if_full(
                &s360_cfg.url,
                &s360_sess.session_id,
                &schema,
                twin_id,
            );
        }
    }

    sgt_comment_store::remove_pending(config_dir, sgt_url, username, task_id)?;
    let _ = app.emit("sgt-comment://event", SgtCommentEvent::PendingChanged);
    Ok(())
}

pub fn resume_pending_task(app: &AppHandle, task_id: i64) -> AppResult<()> {
    let state = app.state::<AppState>();
    let config_dir = state.paths.config_dir.clone();
    let (sgt_url, sgt_session_id, username) = sgt_auth_pair(app)?;
    let pending = sgt_comment_store::get_pending(&config_dir, &sgt_url, &username, task_id)?
        .ok_or_else(|| AppError::Validation(format!("Không tìm thấy task pending {task_id}")))?;
    let comment_url = pending.comment_url.clone().ok_or_else(|| {
        AppError::Validation("Task chưa có link comment_id để nộp tiếp".to_string())
    })?;

    submit_to_systems(
        app,
        &config_dir,
        &sgt_url,
        &sgt_session_id,
        &username,
        pending.task_id,
        &pending.name,
        pending.gb_sync_id.as_deref(),
        &comment_url,
        pending.stage,
    )?;

    SgtCommentOrchestrator::emit_log_with_tier(
        app,
        "INFO",
        LogTier::Milestone,
        &format!("Em đã nộp tiếp thành công task {} rồi ạ.", pending.name),
        Some(task_id),
    );
    let _ = app.emit("sgt-comment://event", SgtCommentEvent::TasksChanged);
    Ok(())
}

fn cleanup_files(paths: &[PathBuf]) {
    for p in paths {
        let _ = fs::remove_file(p);
    }
}

fn execute_run_loop(app: &AppHandle, run_id: String, options: SgtCommentRunOptions, target: usize) {
    let state = app.state::<AppState>();
    let orch = &state.sgt_comment_orchestrator;
    let config_dir = state.paths.config_dir.clone();
    let temp_dir = state.paths.temp_dir.clone();
    let started_at = Utc::now().to_rfc3339();
    let min_delay = options.delay_min_ms.unwrap_or(1500);
    let max_delay = options.delay_max_ms.unwrap_or(3200);

    let mut succeeded = 0usize;
    let mut failed = 0usize;
    let mut skipped = 0usize;
    let mut rerolled = 0usize;
    let mut results: Vec<RunTaskResult> = Vec::new();

    let (sgt_url, sgt_session_id, username) = match sgt_auth_pair(app) {
        Ok(pair) => pair,
        Err(err) => {
            SgtCommentOrchestrator::emit_log(app, "ERROR", &err.to_string(), None);
            orch.update_snapshot(app, |s| {
                s.state = RunState::Idle;
                s.pause_reason = None;
            });
            return;
        }
    };

    let profile = match chrome_profile_store::get_profile(&config_dir, &options.profile_id) {
        Ok(p) => p,
        Err(err) => {
            SgtCommentOrchestrator::emit_log(app, "ERROR", &err.to_string(), None);
            orch.update_snapshot(app, |s| {
                s.state = RunState::Idle;
                s.pause_reason = None;
            });
            return;
        }
    };

    let _fb_batch_guard = match state.chrome_sidecar.acquire_facebook_batch(
        "sgt_comment",
        "SGT Auto Comment",
        || orch.stop_flag.load(Ordering::SeqCst),
        |holder| {
            SgtCommentOrchestrator::emit_log(
                app,
                "INFO",
                &format!("Em đang xếp hàng chờ tác vụ Facebook '{holder}' chạy xong..."),
                None,
            );
        },
    ) {
        Some(g) => g,
        None => {
            SgtCommentOrchestrator::emit_log(
                app,
                "WARN",
                "Em đã hủy tự động bình luận khi đang chờ hàng đợi Facebook.",
                None,
            );
            orch.update_snapshot(app, |s| {
                s.state = RunState::Idle;
                s.current_task_id = None;
                s.pause_reason = None;
            });
            return;
        }
    };

    let _ = sgt_comment_store::cleanup_stale_media(&temp_dir, 24);

    let open_tasks: Vec<SgtCommentTask> =
        match sgt_comment_odoo::fetch_my_tasks(&sgt_url, &sgt_session_id, 7) {
            Ok(list) => list
                .into_iter()
                .filter(|t| !t.completed && !t.post_url.is_empty())
                .take(target)
                .collect(),
            Err(err) => {
                SgtCommentOrchestrator::emit_log(
                    app,
                    "ERROR",
                    &format!("Em chưa tải được danh sách task SGT: {err}"),
                    None,
                );
                orch.update_snapshot(app, |s| {
                    s.state = RunState::Idle;
                    s.pause_reason = None;
                });
                return;
            }
        };

    orch.update_snapshot(app, |s| {
        s.total = open_tasks.len();
        s.done = 0;
    });
    SgtCommentOrchestrator::emit_log(
        app,
        "INFO",
        &format!(
            "Em bắt đầu chạy {} task bình luận với hồ sơ {} nhé.",
            open_tasks.len(),
            profile.name
        ),
        None,
    );

    for (idx, mut task) in open_tasks.into_iter().enumerate() {
        if orch.stop_flag.load(Ordering::SeqCst) {
            SgtCommentOrchestrator::emit_log(app, "WARN", "Em đã dừng vòng lặp theo yêu cầu ạ.", None);
            break;
        }

        orch.update_snapshot(app, |s| {
            s.current_task_id = Some(task.id);
            s.done = idx;
        });

        // Skip if already pending
        if matches!(
            sgt_comment_store::get_pending(&config_dir, &sgt_url, &username, task.id),
            Ok(Some(_))
        ) {
            skipped += 1;
            SgtCommentOrchestrator::emit_log(
                app,
                "WARN",
                &format!("Em tạm bỏ qua task {} (đang nằm trong mục Cần kiểm tra).", task.name),
                Some(task.id),
            );
            results.push(RunTaskResult {
                task_id: task.id,
                name: task.name.clone(),
                status: "skipped".to_string(),
                comment_url: None,
                error: Some("pending_exists".to_string()),
                rerolls: task.rolls,
                timestamp: Utc::now().to_rfc3339(),
            });
            continue;
        }

        let contents =
            match sgt_comment_odoo::fetch_task_contents(&sgt_url, &sgt_session_id, task.id, 5) {
                Ok(c) => c,
                Err(AppError::Auth(msg)) => {
                    SgtCommentOrchestrator::emit_log(
                        app,
                        "ERROR",
                        &format!("Phiên SGT đã hết hạn, anh/chị đăng nhập lại giúp em nhé: {msg}"),
                        Some(task.id),
                    );
                    break;
                }
                Err(err) => {
                    failed += 1;
                    SgtCommentOrchestrator::emit_log(
                        app,
                        "ERROR",
                        &format!("Em chưa lấy được nội dung bình luận: {err}"),
                        Some(task.id),
                    );
                    results.push(RunTaskResult {
                        task_id: task.id,
                        name: task.name.clone(),
                        status: "failed".to_string(),
                        comment_url: None,
                        error: Some(err.to_string()),
                        rerolls: task.rolls,
                        timestamp: Utc::now().to_rfc3339(),
                    });
                    continue;
                }
            };
        tracing::debug!(
            task_id = task.id,
            task_name = %task.name,
            approved_contents = contents.len(),
            "Loaded approved comment contents"
        );

        if contents.is_empty() {
            skipped += 1;
            SgtCommentOrchestrator::emit_log(
                app,
                "WARN",
                &format!("Task {} chưa có nội dung được duyệt, em xin phép bỏ qua.", task.name),
                Some(task.id),
            );
            results.push(RunTaskResult {
                task_id: task.id,
                name: task.name.clone(),
                status: "skipped".to_string(),
                comment_url: None,
                error: Some("no_approved_content".to_string()),
                rerolls: task.rolls,
                timestamp: Utc::now().to_rfc3339(),
            });
            continue;
        }

        let project_key = task
            .project_id
            .map(|id| id.to_string())
            .unwrap_or_else(|| task.project.clone());
        let last_id =
            sgt_comment_store::get_content_cursor(&config_dir, &sgt_url, &username, &project_key)
                .ok()
                .flatten();
        let ids: Vec<i64> = contents.iter().map(|c| c.id).collect();
        let chosen = &contents[sgt_comment_store::next_content_index(last_id, &ids)];

        let mut media_files: Vec<PathBuf> = Vec::new();
        for media in &chosen.media {
            match sgt_comment_odoo::fetch_content_media_to_file(
                &sgt_url,
                &sgt_session_id,
                &temp_dir,
                task.id,
                media,
            ) {
                Ok(path) => {
                    SgtCommentOrchestrator::emit_log(
                        app,
                        "INFO",
                        &format!(
                            "Em đã tải tệp đính kèm {} ({}) cho task {}.",
                            media.id,
                            path.display(),
                            task.name
                        ),
                        Some(task.id),
                    );
                    media_files.push(path);
                }
                Err(err) => {
                    SgtCommentOrchestrator::emit_log(
                        app,
                        "WARN",
                        &format!(
                            "Em chưa tải được tệp đính kèm {} cho task {}: {err}",
                            media.id, task.name
                        ),
                        Some(task.id),
                    );
                }
            }
        }
        let media_strings: Vec<String> = media_files
            .iter()
            .map(|p| p.to_string_lossy().to_string())
            .collect();

        // Persist pending = posting BEFORE clicking submit
        let _ = sgt_comment_store::upsert_pending(
            &config_dir,
            &sgt_url,
            &username,
            PendingCommentTask {
                task_id: task.id,
                name: task.name.clone(),
                gb_sync_id: task.gb_sync_id.clone(),
                post_url: task.post_url.clone(),
                comment_url: None,
                stage: PendingStage::Posting,
                content_id: Some(chosen.id),
                rolls: task.rolls,
                last_error: None,
                updated_at: Utc::now().to_rfc3339(),
            },
        );
        let _ = app.emit("sgt-comment://event", SgtCommentEvent::PendingChanged);

        let mut task_rerolls = 0u32;
        let outcome = loop {
            let res = state.chrome_sidecar.run_sgt_comment_blocking(
                &state.paths,
                &profile,
                &task.post_url,
                &task.post_id,
                &chosen.text,
                &media_strings,
                min_delay,
                max_delay,
                |level, msg| SgtCommentOrchestrator::emit_log(app, level, msg, Some(task.id)),
                |reason| {
                    orch.update_snapshot(app, |s| {
                        s.state = RunState::PausedForHuman;
                        s.pause_reason = Some(reason.to_string());
                    });
                },
            );

            orch.update_snapshot(app, |s| {
                if s.state == RunState::PausedForHuman {
                    s.state = RunState::Running;
                    s.pause_reason = None;
                }
            });

            match res {
                Ok(out) => {
                    if out.status == "not_posted"
                        && out.rerollable
                        && task.max_rolls > task.rolls
                        && !task.completed
                        && !orch.stop_flag.load(Ordering::SeqCst)
                    {
                        let reason = out.error.as_deref().unwrap_or("post_unavailable");
                        SgtCommentOrchestrator::emit_log(
                            app,
                            "WARN",
                            &format!("Em đang đổi bài (reroll) cho task {} ({reason}).", task.name),
                            Some(task.id),
                        );
                        match sgt_comment_odoo::reroll_task(
                            &sgt_url,
                            &sgt_session_id,
                            task.id,
                            reason,
                        ) {
                            Ok(val) => {
                                task_rerolls += 1;
                                rerolled += 1;
                                task.rolls += 1;
                                if let Some(new_url) = val
                                    .get("postUrl")
                                    .or_else(|| val.get("post_url"))
                                    .and_then(|v| v.as_str())
                                {
                                    task.post_url = new_url.to_string();
                                }
                                if let Some(new_id) = val
                                    .get("postId")
                                    .or_else(|| val.get("post_id"))
                                    .and_then(|v| v.as_str())
                                {
                                    task.post_id = new_id.to_string();
                                }
                                continue;
                            }
                            Err(e) => {
                                SgtCommentOrchestrator::emit_log(
                                    app,
                                    "ERROR",
                                    &format!("Em chưa đổi bài (reroll) được ạ: {e}"),
                                    Some(task.id),
                                );
                            }
                        }
                    }
                    break out;
                }
                Err(e) => {
                    break crate::models::sgt_comment::SidecarCommentResult {
                        status: "not_posted".to_string(),
                        comment_url: None,
                        error: Some(e.to_string()),
                        error_code: Some("sidecar_spawn_error".to_string()),
                        rerollable: false,
                    };
                }
            }
        };

        cleanup_files(&media_files);

        match outcome.status.as_str() {
            "posted" => {
                let Some(url) = outcome.comment_url.clone() else {
                    failed += 1;
                    continue;
                };
                let _ = sgt_comment_store::update_pending_stage(
                    &config_dir,
                    &sgt_url,
                    &username,
                    task.id,
                    PendingStage::Posted,
                    Some(url.clone()),
                    None,
                );
                let _ = sgt_comment_store::set_content_cursor(
                    &config_dir,
                    &sgt_url,
                    &username,
                    &project_key,
                    chosen.id,
                );
                let _ = app.emit("sgt-comment://event", SgtCommentEvent::PendingChanged);

                match submit_to_systems(
                    app,
                    &config_dir,
                    &sgt_url,
                    &sgt_session_id,
                    &username,
                    task.id,
                    &task.project,
                    task.gb_sync_id.as_deref(),
                    &url,
                    PendingStage::Posted,
                ) {
                    Ok(()) => {
                        succeeded += 1;
                        SgtCommentOrchestrator::emit_log_with_tier(
                            app,
                            "INFO",
                            LogTier::Milestone,
                            &format!("Em đã hoàn thành task bình luận {} rồi ạ.", task.name),
                            Some(task.id),
                        );
                        results.push(RunTaskResult {
                            task_id: task.id,
                            name: task.name.clone(),
                            status: "submitted".to_string(),
                            comment_url: Some(url),
                            error: None,
                            rerolls: task_rerolls,
                            timestamp: Utc::now().to_rfc3339(),
                        });
                    }
                    Err(err) => {
                        failed += 1;
                        let _ = sgt_comment_store::update_pending_stage(
                            &config_dir,
                            &sgt_url,
                            &username,
                            task.id,
                            PendingStage::Posted,
                            Some(url.clone()),
                            Some(err.to_string()),
                        );
                        let _ = app.emit("sgt-comment://event", SgtCommentEvent::PendingChanged);
                        SgtCommentOrchestrator::emit_log(
                            app,
                            "ERROR",
                            &format!("Em đã bình luận xong nhưng chưa nộp lên hệ thống được: {err}"),
                            Some(task.id),
                        );
                        results.push(RunTaskResult {
                            task_id: task.id,
                            name: task.name.clone(),
                            status: "failed".to_string(),
                            comment_url: Some(url),
                            error: Some(err.to_string()),
                            rerolls: task_rerolls,
                            timestamp: Utc::now().to_rfc3339(),
                        });
                        if matches!(err, AppError::Auth(_)) {
                            break;
                        }
                    }
                }
            }
            "not_posted" => {
                let _ =
                    sgt_comment_store::remove_pending(&config_dir, &sgt_url, &username, task.id);
                let _ = app.emit("sgt-comment://event", SgtCommentEvent::PendingChanged);
                failed += 1;
                results.push(RunTaskResult {
                    task_id: task.id,
                    name: task.name.clone(),
                    status: "failed".to_string(),
                    comment_url: None,
                    error: outcome.error.clone(),
                    rerolls: task_rerolls,
                    timestamp: Utc::now().to_rfc3339(),
                });
                if outcome.error_code.as_deref() == Some("tab_closed") {
                    break;
                }
            }
            _ => {
                // uncertain or error after submit attempt: keep pending for manual review
                let _ = sgt_comment_store::update_pending_stage(
                    &config_dir,
                    &sgt_url,
                    &username,
                    task.id,
                    PendingStage::Posting,
                    outcome.comment_url.clone(),
                    outcome.error.clone(),
                );
                let _ = app.emit("sgt-comment://event", SgtCommentEvent::PendingChanged);
                failed += 1;
                results.push(RunTaskResult {
                    task_id: task.id,
                    name: task.name.clone(),
                    status: "uncertain".to_string(),
                    comment_url: outcome.comment_url,
                    error: outcome.error,
                    rerolls: task_rerolls,
                    timestamp: Utc::now().to_rfc3339(),
                });
            }
        }
    }

    let ended_at = Utc::now().to_rfc3339();
    let _ = sgt_comment_store::append_history(
        &config_dir,
        RunHistoryEntry {
            run_id,
            profile_id: options.profile_id,
            started_at,
            ended_at,
            target,
            succeeded,
            failed,
            skipped,
            rerolled,
            results,
        },
    );
    let _ = app.emit("sgt-comment://event", SgtCommentEvent::HistoryChanged);
    let _ = app.emit("sgt-comment://event", SgtCommentEvent::TasksChanged);

    orch.update_snapshot(app, |s| {
        s.state = RunState::Idle;
        s.current_task_id = None;
        s.pause_reason = None;
        s.done = s.total;
    });
}
