use std::{
    fs::{self, File},
    io::Write,
    path::{Path, PathBuf},
    time::{Duration, SystemTime},
};

use chrono::{DateTime, Duration as ChronoDuration, Utc};
use serde::{de::DeserializeOwned, Serialize};

use crate::{
    error::{AppError, AppResult},
    models::sgt_comment::{
        PendingCommentTask, PendingStage, RunHistoryEntry, SgtCommentHistoryFile,
        SgtCommentStateFile, MAX_RUN_HISTORY_DAYS, MAX_RUN_HISTORY_ENTRIES,
        SGT_COMMENT_SCHEMA_VERSION,
    },
};

const STATE_FILE_NAME: &str = "sgt_comment_state.json";
const HISTORY_FILE_NAME: &str = "sgt_comment_history.json";
const TMP_MEDIA_DIR_NAME: &str = "tmp_media";

pub fn scope_key(sgt_url: &str, username: &str) -> String {
    format!(
        "{}|{}",
        sgt_url.trim().trim_end_matches('/').to_ascii_lowercase(),
        username.trim().to_ascii_lowercase()
    )
}

pub fn state_file_path(config_dir: &Path) -> PathBuf {
    config_dir.join(STATE_FILE_NAME)
}

pub fn history_file_path(config_dir: &Path) -> PathBuf {
    config_dir.join(HISTORY_FILE_NAME)
}

pub fn tmp_media_dir(temp_dir: &Path) -> PathBuf {
    temp_dir.join(TMP_MEDIA_DIR_NAME)
}

pub fn atomic_write_json<T: Serialize>(path: &Path, value: &T) -> AppResult<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| {
            AppError::Io(format!("Không tạo được thư mục {}: {e}", parent.display()))
        })?;
    }

    let payload = serde_json::to_vec_pretty(value)
        .map_err(|e| AppError::Config(format!("Lỗi serialize JSON {}: {e}", path.display())))?;

    let tmp_name = format!(
        "{}.tmp",
        path.file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("sgt_comment")
    );
    let tmp_path = path.with_file_name(tmp_name);

    {
        let mut file = File::create(&tmp_path).map_err(|e| {
            AppError::Io(format!("Không tạo được file tạm {}: {e}", tmp_path.display()))
        })?;
        file.write_all(&payload).map_err(|e| {
            AppError::Io(format!("Lỗi ghi file tạm {}: {e}", tmp_path.display()))
        })?;
        let _ = file.sync_all();
    }

    if let Err(rename_err) = fs::rename(&tmp_path, path) {
        if path.exists() {
            let _ = fs::remove_file(path);
        }
        fs::rename(&tmp_path, path).map_err(|e| {
            AppError::Io(format!(
                "Lỗi replace file {}: {rename_err} / {e}",
                path.display()
            ))
        })?;
    }

    Ok(())
}

fn read_json_or_default<T: DeserializeOwned + Default>(path: &Path) -> AppResult<T> {
    if !path.is_file() {
        return Ok(T::default());
    }
    let raw = fs::read_to_string(path)
        .map_err(|e| AppError::Io(format!("Không đọc được {}: {e}", path.display())))?;
    let parsed: T = serde_json::from_str(&raw)
        .map_err(|e| AppError::Config(format!("JSON không hợp lệ tại {}: {e}", path.display())))?;
    Ok(parsed)
}

pub fn load_state(config_dir: &Path) -> AppResult<SgtCommentStateFile> {
    let mut state: SgtCommentStateFile = read_json_or_default(&state_file_path(config_dir))?;
    state.schema_version = SGT_COMMENT_SCHEMA_VERSION;
    Ok(state)
}

pub fn save_state(config_dir: &Path, state: &SgtCommentStateFile) -> AppResult<()> {
    let mut normalized = state.clone();
    normalized.schema_version = SGT_COMMENT_SCHEMA_VERSION;
    atomic_write_json(&state_file_path(config_dir), &normalized)
}

pub fn list_pending(
    config_dir: &Path,
    sgt_url: &str,
    username: &str,
) -> AppResult<Vec<PendingCommentTask>> {
    let state = load_state(config_dir)?;
    let key = scope_key(sgt_url, username);
    let mut items: Vec<PendingCommentTask> = state
        .scopes
        .get(&key)
        .map(|s| s.pending.values().cloned().collect())
        .unwrap_or_default();
    items.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    Ok(items)
}

pub fn get_pending(
    config_dir: &Path,
    sgt_url: &str,
    username: &str,
    task_id: i64,
) -> AppResult<Option<PendingCommentTask>> {
    let state = load_state(config_dir)?;
    let key = scope_key(sgt_url, username);
    Ok(state
        .scopes
        .get(&key)
        .and_then(|s| s.pending.get(&task_id.to_string()).cloned()))
}

pub fn upsert_pending(
    config_dir: &Path,
    sgt_url: &str,
    username: &str,
    mut task: PendingCommentTask,
) -> AppResult<()> {
    let mut state = load_state(config_dir)?;
    let key = scope_key(sgt_url, username);
    task.updated_at = Utc::now().to_rfc3339();
    state
        .scopes
        .entry(key)
        .or_default()
        .pending
        .insert(task.task_id.to_string(), task);
    save_state(config_dir, &state)
}

pub fn update_pending_stage(
    config_dir: &Path,
    sgt_url: &str,
    username: &str,
    task_id: i64,
    stage: PendingStage,
    comment_url: Option<String>,
    last_error: Option<String>,
) -> AppResult<Option<PendingCommentTask>> {
    let mut state = load_state(config_dir)?;
    let key = scope_key(sgt_url, username);
    let updated = if let Some(entry) = state
        .scopes
        .get_mut(&key)
        .and_then(|s| s.pending.get_mut(&task_id.to_string()))
    {
        entry.stage = stage;
        if let Some(url) = comment_url {
            entry.comment_url = Some(url);
        }
        entry.last_error = last_error;
        entry.updated_at = Utc::now().to_rfc3339();
        Some(entry.clone())
    } else {
        None
    };

    if updated.is_some() {
        save_state(config_dir, &state)?;
    }
    Ok(updated)
}

pub fn remove_pending(
    config_dir: &Path,
    sgt_url: &str,
    username: &str,
    task_id: i64,
) -> AppResult<bool> {
    let mut state = load_state(config_dir)?;
    let key = scope_key(sgt_url, username);
    let removed = state
        .scopes
        .get_mut(&key)
        .and_then(|s| s.pending.remove(&task_id.to_string()))
        .is_some();
    if removed {
        save_state(config_dir, &state)?;
    }
    Ok(removed)
}

pub fn get_content_cursor(
    config_dir: &Path,
    sgt_url: &str,
    username: &str,
    project_key: &str,
) -> AppResult<Option<i64>> {
    let state = load_state(config_dir)?;
    let key = scope_key(sgt_url, username);
    Ok(state
        .scopes
        .get(&key)
        .and_then(|s| s.content_cursors.get(project_key).copied()))
}

pub fn set_content_cursor(
    config_dir: &Path,
    sgt_url: &str,
    username: &str,
    project_key: &str,
    content_id: i64,
) -> AppResult<()> {
    let mut state = load_state(config_dir)?;
    let key = scope_key(sgt_url, username);
    state
        .scopes
        .entry(key)
        .or_default()
        .content_cursors
        .insert(project_key.to_string(), content_id);
    save_state(config_dir, &state)
}

pub fn next_content_index(last_id: Option<i64>, content_ids: &[i64]) -> usize {
    if content_ids.is_empty() {
        return 0;
    }
    match last_id.and_then(|id| content_ids.iter().position(|c| *c == id)) {
        Some(idx) => (idx + 1) % content_ids.len(),
        None => 0,
    }
}

pub fn load_history(config_dir: &Path) -> AppResult<SgtCommentHistoryFile> {
    let mut history: SgtCommentHistoryFile = read_json_or_default(&history_file_path(config_dir))?;
    history.schema_version = SGT_COMMENT_SCHEMA_VERSION;
    Ok(history)
}

pub fn prune_history_entries(entries: &mut Vec<RunHistoryEntry>, now: DateTime<Utc>) {
    let cutoff = now - ChronoDuration::days(MAX_RUN_HISTORY_DAYS);
    entries.retain(|entry| {
        DateTime::parse_from_rfc3339(&entry.ended_at)
            .map(|dt| dt.with_timezone(&Utc) >= cutoff)
            .unwrap_or(true)
    });
    if entries.len() > MAX_RUN_HISTORY_ENTRIES {
        let drop_count = entries.len() - MAX_RUN_HISTORY_ENTRIES;
        entries.drain(0..drop_count);
    }
}

pub fn append_history(config_dir: &Path, entry: RunHistoryEntry) -> AppResult<()> {
    let mut history = load_history(config_dir)?;
    history.entries.push(entry);
    prune_history_entries(&mut history.entries, Utc::now());
    history.schema_version = SGT_COMMENT_SCHEMA_VERSION;
    atomic_write_json(&history_file_path(config_dir), &history)
}

pub fn list_history(config_dir: &Path) -> AppResult<Vec<RunHistoryEntry>> {
    let mut history = load_history(config_dir)?;
    history.entries.reverse();
    Ok(history.entries)
}

pub fn cleanup_stale_media(temp_dir: &Path, max_age_hours: u64) -> AppResult<usize> {
    let dir = tmp_media_dir(temp_dir);
    if !dir.is_dir() {
        return Ok(0);
    }
    let threshold = SystemTime::now()
        .checked_sub(Duration::from_secs(max_age_hours * 3600))
        .unwrap_or(SystemTime::UNIX_EPOCH);
    let mut removed = 0;

    for entry in fs::read_dir(&dir)
        .map_err(|e| AppError::Io(format!("Không đọc được {}: {e}", dir.display())))?
    {
        let Ok(entry) = entry else { continue };
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Ok(meta) = entry.metadata() else { continue };
        let Ok(modified) = meta.modified() else { continue };
        if modified < threshold && fs::remove_file(&path).is_ok() {
            removed += 1;
        }
    }
    Ok(removed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn sample_pending(task_id: i64, stage: PendingStage) -> PendingCommentTask {
        PendingCommentTask {
            task_id,
            name: format!("Task {task_id}"),
            gb_sync_id: Some("sync-1".to_string()),
            post_url: format!("https://www.facebook.com/groups/123/posts/{task_id}"),
            comment_url: None,
            stage,
            content_id: Some(99),
            rolls: 0,
            last_error: None,
            updated_at: Utc::now().to_rfc3339(),
        }
    }

    #[test]
    fn scope_isolation_and_pending_transitions() {
        let tmp = TempDir::new().unwrap();
        let cfg = tmp.path();

        upsert_pending(
            cfg,
            "https://sgt.example.com/",
            "alice",
            sample_pending(10, PendingStage::Posting),
        )
        .unwrap();
        upsert_pending(
            cfg,
            "https://sgt.example.com",
            "bob",
            sample_pending(10, PendingStage::Posted),
        )
        .unwrap();

        let alice_list = list_pending(cfg, "https://sgt.example.com", "ALICE").unwrap();
        let bob_list = list_pending(cfg, "https://sgt.example.com", "bob").unwrap();
        assert_eq!(alice_list.len(), 1);
        assert_eq!(alice_list[0].stage, PendingStage::Posting);
        assert_eq!(bob_list.len(), 1);
        assert_eq!(bob_list[0].stage, PendingStage::Posted);

        update_pending_stage(
            cfg,
            "https://sgt.example.com",
            "alice",
            10,
            PendingStage::Posted,
            Some("https://www.facebook.com/groups/123/posts/10?comment_id=55".to_string()),
            None,
        )
        .unwrap();
        let alice_item = get_pending(cfg, "https://sgt.example.com", "alice", 10)
            .unwrap()
            .unwrap();
        assert_eq!(alice_item.stage, PendingStage::Posted);
        assert!(alice_item.comment_url.is_some());

        update_pending_stage(
            cfg,
            "https://sgt.example.com",
            "alice",
            10,
            PendingStage::SgtDone,
            None,
            None,
        )
        .unwrap();
        assert_eq!(
            get_pending(cfg, "https://sgt.example.com", "alice", 10)
                .unwrap()
                .unwrap()
                .stage,
            PendingStage::SgtDone
        );

        assert!(remove_pending(cfg, "https://sgt.example.com", "alice", 10).unwrap());
        assert!(list_pending(cfg, "https://sgt.example.com", "alice")
            .unwrap()
            .is_empty());
        assert_eq!(
            list_pending(cfg, "https://sgt.example.com", "bob")
                .unwrap()
                .len(),
            1
        );
    }

    #[test]
    fn content_cursor_rotates_per_project() {
        let tmp = TempDir::new().unwrap();
        let cfg = tmp.path();

        assert_eq!(next_content_index(None, &[11, 22, 33]), 0);
        assert_eq!(next_content_index(Some(11), &[11, 22, 33]), 1);
        assert_eq!(next_content_index(Some(33), &[11, 22, 33]), 0);
        assert_eq!(next_content_index(Some(999), &[11, 22, 33]), 0);

        set_content_cursor(cfg, "https://sgt.example.com", "alice", "proj-1", 22).unwrap();
        let loaded = get_content_cursor(cfg, "https://sgt.example.com", "alice", "proj-1").unwrap();
        assert_eq!(loaded, Some(22));
        let other = get_content_cursor(cfg, "https://sgt.example.com", "bob", "proj-1").unwrap();
        assert_eq!(other, None);
    }

    #[test]
    fn history_prunes_old_and_excess_entries() {
        let now = Utc::now();
        let old = (now - ChronoDuration::days(MAX_RUN_HISTORY_DAYS + 2)).to_rfc3339();
        let recent = (now - ChronoDuration::days(1)).to_rfc3339();

        let mut entries = vec![RunHistoryEntry {
            run_id: "old".to_string(),
            profile_id: "p1".to_string(),
            started_at: old.clone(),
            ended_at: old,
            target: 1,
            succeeded: 1,
            failed: 0,
            skipped: 0,
            rerolled: 0,
            results: vec![],
        }];

        for i in 0..(MAX_RUN_HISTORY_ENTRIES + 5) {
            entries.push(RunHistoryEntry {
                run_id: format!("r-{i}"),
                profile_id: "p1".to_string(),
                started_at: recent.clone(),
                ended_at: recent.clone(),
                target: 1,
                succeeded: 1,
                failed: 0,
                skipped: 0,
                rerolled: 0,
                results: vec![],
            });
        }

        prune_history_entries(&mut entries, now);
        assert_eq!(entries.len(), MAX_RUN_HISTORY_ENTRIES);
        assert_eq!(entries.first().unwrap().run_id, "r-5");
        assert_eq!(entries.last().unwrap().run_id, format!("r-{}", MAX_RUN_HISTORY_ENTRIES + 4));
    }
}
