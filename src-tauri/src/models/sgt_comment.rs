use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::models::LogTier;

pub const SGT_COMMENT_SCHEMA_VERSION: u32 = 1;
pub const MAX_RUN_HISTORY_ENTRIES: usize = 500;
pub const MAX_RUN_HISTORY_DAYS: i64 = 15;

/// Trạng thái vòng đời của một phiên chạy tự động comment.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum RunState {
    #[default]
    Idle,
    Running,
    PausedForHuman,
    Stopping,
}

/// Ảnh chụp (snapshot) tiến độ hiện tại của phiên chạy auto comment để hiển thị lên UI.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct RunSnapshot {
    pub state: RunState,
    pub run_id: Option<String>,
    pub profile_id: Option<String>,
    pub current_task_id: Option<i64>,
    pub done: usize,
    pub total: usize,
    pub pause_reason: Option<String>,
}

/// Giai đoạn xử lý dở dang của một task comment để hỗ trợ đồng bộ/khôi phục khi gián đoạn.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PendingStage {
    Posting,
    Posted,
    SgtDone,
}

/// Thông tin một task comment đang xử lý dở dang (chưa hoàn tất toàn bộ quy trình đăng và đồng bộ).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PendingCommentTask {
    pub task_id: i64,
    pub name: String,
    pub gb_sync_id: Option<String>,
    pub post_url: String,
    pub comment_url: Option<String>,
    pub stage: PendingStage,
    pub content_id: Option<i64>,
    pub rolls: u32,
    pub last_error: Option<String>,
    pub updated_at: String,
}

/// Trạng thái lưu trữ cục bộ theo từng phạm vi tài khoản (URL SGT + username).
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ScopedCommentState {
    pub pending: BTreeMap<String, PendingCommentTask>,
    pub content_cursors: BTreeMap<String, i64>,
}

/// Cấu trúc file JSON lưu toàn bộ trạng thái auto comment cục bộ theo phiên bản schema.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SgtCommentStateFile {
    pub schema_version: u32,
    pub scopes: BTreeMap<String, ScopedCommentState>,
}

impl Default for SgtCommentStateFile {
    fn default() -> Self {
        Self {
            schema_version: SGT_COMMENT_SCHEMA_VERSION,
            scopes: BTreeMap::new(),
        }
    }
}

/// Kết quả thực thi của một task đơn lẻ trong một phiên chạy auto comment.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RunTaskResult {
    pub task_id: i64,
    pub name: String,
    pub status: String,
    pub comment_url: Option<String>,
    pub error: Option<String>,
    pub rerolls: u32,
    pub timestamp: String,
}

/// Bản ghi lịch sử tổng hợp của một phiên chạy auto comment (số lượng thành công, lỗi, bỏ qua, reroll và chi tiết từng task).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RunHistoryEntry {
    pub run_id: String,
    pub profile_id: String,
    pub started_at: String,
    pub ended_at: String,
    pub target: usize,
    pub succeeded: usize,
    pub failed: usize,
    pub skipped: usize,
    pub rerolled: usize,
    pub results: Vec<RunTaskResult>,
}

/// Cấu trúc file JSON lưu danh sách lịch sử các phiên chạy auto comment.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SgtCommentHistoryFile {
    pub schema_version: u32,
    pub entries: Vec<RunHistoryEntry>,
}

impl Default for SgtCommentHistoryFile {
    fn default() -> Self {
        Self {
            schema_version: SGT_COMMENT_SCHEMA_VERSION,
            entries: Vec::new(),
        }
    }
}

/// Thông tin tệp media đính kèm (ảnh/video) của một nội dung comment lấy từ Social360.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SgtCommentMedia {
    pub id: i64,
    pub name: String,
    #[serde(rename = "type")]
    pub media_type: String,
    pub mime_type: Option<String>,
}

/// Nội dung comment (văn bản và danh sách media đính kèm) dùng để đăng lên Facebook.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SgtCommentContent {
    pub id: i64,
    pub text: String,
    #[serde(default)]
    pub media: Vec<SgtCommentMedia>,
}

/// Thông tin một task comment được lấy từ hệ thống SGT (liên kết bài viết, trạng thái hoàn thành và số lần reroll).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SgtCommentTask {
    pub id: i64,
    pub name: String,
    pub project_id: Option<i64>,
    pub project: String,
    pub post_url: String,
    pub post_id: String,
    pub gb_sync_id: Option<String>,
    pub rolls: u32,
    pub max_rolls: u32,
    pub completed: bool,
    pub comment_url: Option<String>,
    pub create_date: Option<String>,
}

/// Cấu hình kết nối tới máy chủ Social360 (URL và tên database).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct S360AuthConfig {
    pub url: String,
    pub database: String,
}

impl Default for S360AuthConfig {
    fn default() -> Self {
        Self {
            url: "https://social360.sge.vn".to_string(),
            database: "social360".to_string(),
        }
    }
}

/// Tham số đầu vào khi khởi chạy một phiên auto comment từ UI.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SgtCommentRunOptions {
    pub profile_id: String,
    pub target: usize,
    pub delay_min_ms: Option<u64>,
    pub delay_max_ms: Option<u64>,
}

/// Kết quả trả về từ Chrome Playwright sidecar sau khi thực hiện thao tác comment trên bài viết.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SidecarCommentResult {
    pub status: String, // "posted" | "not_posted" | "uncertain" | "paused_for_human" | "error"
    pub comment_url: Option<String>,
    pub error: Option<String>,
    pub error_code: Option<String>,
    pub rerollable: bool,
}

/// Sự kiện thời gian thực do backend phát lên frontend để cập nhật UI (snapshot, log, dữ liệu thay đổi).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SgtCommentEvent {
    Snapshot {
        snapshot: RunSnapshot,
    },
    Log {
        level: String,
        #[serde(default)]
        tier: LogTier,
        message: String,
        task_id: Option<i64>,
        timestamp: String,
    },
    PendingChanged,
    TasksChanged,
    HistoryChanged,
}
