import type { WaSendTextRequest, WaSendTextResult } from "./auto-crm-deal.types";
import type {
  ChromePlaywrightEvent,
  ChromeProfile,
  ChromeTaskConfig,
  CreateChromeProfileInput,
} from "./chrome-profiles.types";
import type {
  FbShareConfig,
  FbShareEvent,
  FbShareRunOutcome,
  FbShareStoreData,
} from "./fb-share.types";
import type { RecentLogs } from "./models";
import type { AuthUserInfo, OdooLoginPayload } from "./odoo.types";
import type {
  PendingCommentTask,
  RunHistoryEntry,
  RunSnapshot,
  S360StatusDto,
  SgtCommentEvent,
  SgtCommentRunOptions,
  SgtCommentTask,
} from "./sgt-comment.types";
import type {
  WaBaileysEvent,
  WaBaileysLogoutResultDto,
  WaBaileysStatusDto,
} from "./wa-baileys.types";

/**
 * Standardized error type serialized from `src-tauri/src/error.rs::AppError`.
 * Uses `#[serde(tag = "kind", content = "message")]`.
 */
export type AppError =
  | { kind: "Validation"; message: string }
  | { kind: "Config"; message: string }
  | { kind: "Network"; message: string }
  | { kind: "Api"; message: { status: number; message: string } }
  | { kind: "Auth"; message: string }
  | { kind: "Io"; message: string }
  | { kind: "State"; message: string }
  | { kind: "Other"; message: string };

export type AppErrorKind = AppError["kind"];

/**
 * Chuẩn hóa lỗi bất kỳ từ `invoke()` hoặc JS runtime về Discriminated Union `AppError`
 * khớp 1-1 với `src-tauri/src/error.rs::AppError`.
 */
export function toAppError(err: unknown): AppError {
  if (
    typeof err === "object" &&
    err !== null &&
    "kind" in err &&
    "message" in err
  ) {
    return err as AppError;
  }
  return {
    kind: "Other",
    message: err instanceof Error ? err.message : String(err),
  };
}

/**
 * Trích xuất thông điệp an toàn để hiển thị trên UI từ `AppError`.
 */
export function formatAppErrorMessage(error: AppError): string {
  if (error.kind === "Api") {
    return `${error.message.message} (HTTP ${error.message.status})`;
  }
  return error.message;
}

export interface GetRecentLogsArgs {
  maxLines?: number;
}

/**
 * Complete typed contract of all Tauri commands exposed by `src-tauri/src/lib.rs`.
 */
export interface TauriCommandMap {
  get_recent_logs: {
    args: GetRecentLogsArgs | undefined;
    result: RecentLogs;
  };
  open_logs_folder: {
    args: undefined;
    result: void;
  };
  quit_app: {
    args: undefined;
    result: void;
  };

  // Odoo Auth commands
  auth_login: {
    args: OdooLoginPayload;
    result: AuthUserInfo;
  };
  auth_logout: {
    args: undefined;
    result: void;
  };
  auth_restore_session: {
    args: undefined;
    result: AuthUserInfo | null;
  };

  // Auto CRM Lead Deal commands (WhatsApp Web via Chrome Playwright)
  auto_crm_wa_open_login: {
    args: { profileId: string };
    result: void;
  };
  auto_crm_wa_send_text: {
    args: { request: WaSendTextRequest };
    result: WaSendTextResult;
  };

  // Shared Chrome Playwright profile commands
  chrome_list_profiles: { args: undefined; result: ChromeProfile[] };
  chrome_create_profile: {
    args: { input: CreateChromeProfileInput };
    result: ChromeProfile;
  };
  chrome_delete_profile: { args: { profileId: string }; result: void };
  chrome_open_manual: {
    args: { profileId: string; url: string | null };
    result: void;
  };
  chrome_run_task: {
    args: { profileId: string; task: ChromeTaskConfig };
    result: void;
  };
  chrome_resume_task: { args: { profileId: string }; result: void };
  chrome_stop_task: { args: { profileId: string }; result: void };
  chrome_show_window: { args: { profileId: string }; result: void };
  chrome_close_browser: { args: { profileId: string }; result: void };

  // FB Auto Share commands
  fb_share_get_state: { args: undefined; result: FbShareStoreData };
  fb_share_save_config: {
    args: { config: FbShareConfig };
    result: FbShareConfig;
  };
  fb_share_run_latest: { args: undefined; result: FbShareRunOutcome };
  fb_share_stop: { args: { profileId: string }; result: void };
  fb_share_clear_history: { args: undefined; result: void };

  // SGT Auto Comment commands
  sgt_comment_get_snapshot: { args: undefined; result: RunSnapshot };
  sgt_comment_list_tasks: { args: undefined; result: SgtCommentTask[] };
  sgt_comment_list_pending: { args: undefined; result: PendingCommentTask[] };
  sgt_comment_list_history: { args: undefined; result: RunHistoryEntry[] };
  sgt_comment_start_run: {
    args: { options: SgtCommentRunOptions };
    result: RunSnapshot;
  };
  sgt_comment_stop_run: { args: undefined; result: void };
  sgt_comment_resume_run: { args: undefined; result: void };
  sgt_comment_resume_pending: { args: { taskId: number }; result: void };
  sgt_comment_clear_pending: { args: { taskId: number }; result: boolean };
  sgt_comment_s360_status: { args: undefined; result: S360StatusDto };
  sgt_comment_s360_login: {
    args: { url: string; database: string; login: string; password: string };
    result: S360StatusDto;
  };
  sgt_comment_s360_logout: { args: undefined; result: void };

  // WhatsApp Baileys read-only listener commands (single account)
  wa_baileys_connect: { args: { accountId: string }; result: void };
  wa_baileys_status: { args: undefined; result: WaBaileysStatusDto };
  wa_baileys_logout: { args: undefined; result: WaBaileysLogoutResultDto };
  wa_baileys_close: { args: undefined; result: void };
}

/**
 * Map of backend-to-frontend Tauri events emitted by `src-tauri/src/`.
 */
export interface TauriEventMap {
  "test-event": string;
  "chrome-playwright://event": ChromePlaywrightEvent;
  "fb-share:event": FbShareEvent;
  "sgt-comment://event": SgtCommentEvent;
  "wa-baileys://event": WaBaileysEvent;
}

export type UnlistenFn = () => void;
