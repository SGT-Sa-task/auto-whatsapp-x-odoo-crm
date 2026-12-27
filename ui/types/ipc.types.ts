import type {
  CrmDeal,
  OdooConnectionConfig,
  OdooDealFilter,
  OdooTestResult,
  WaCheckResult,
} from "./crm.types";
import type {
  ClientStatus,
  ConnectInstanceResponse,
  ConnectionConfig,
  CreateInstanceResponse,
  GenericEvolutionResponse,
  HealthCheckResult,
  InstanceStateResponse,
  ListInstancesResponse,
  RecentLogs,
} from "./models";
import { AuthUserInfo, OdooLoginPayload } from "./odoo.types";
import type {
  CreateFbProfileInput,
  FbChromeEvent,
  FbProfile,
  FbTaskConfig,
} from "./fb-chrome.types";
import type {
  FbShareConfig,
  FbShareEvent,
  FbShareRunOutcome,
  FbShareStoreData,
} from "./fb-share.types";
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
  WaCheckerConfig,
  WaCrmDealFilter,
  WaCrmLead,
  WaCrmMetadata,
  WaGuardDealResult,
  WaSendOutreachRequest,
  WaSendOutreachResult,
  WaSyncOdooRequest,
  WaSyncOdooResult,
  WaVerifyItem,
} from "./wa-crm.types";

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

export interface SaveConnectionConfigArgs {
  config: ConnectionConfig;
}

export interface CreateInstanceArgs {
  instanceName: string;
  qrcode?: boolean;
}

export interface InstanceNameArgs {
  instanceName: string;
}

export interface SendTestMessageArgs {
  instanceName: string;
  number: string;
  text: string;
}

export interface GetRecentLogsArgs {
  maxLines?: number;
}

export interface OdooTestConnectionArgs {
  config: OdooConnectionConfig;
}

export interface OdooFetchDealsArgs {
  config: OdooConnectionConfig;
  filter: OdooDealFilter;
}

export interface WaCheckNumberArgs {
  instanceName: string;
  phone: string;
}

export interface WaSendMessageArgs {
  instanceName: string;
  phone: string;
  text: string;
}

export interface OdooUpdateDealArgs {
  config: OdooConnectionConfig;
  dealId: number;
  note: string;
  targetStageId?: number | null;
}

/**
 * Complete map of all `#[tauri::command]` handlers registered in `src-tauri/src/lib.rs`.
 */
export interface TauriCommandMap {
  get_client_status: { args: undefined; result: ClientStatus };
  get_connection_config: { args: undefined; result: ConnectionConfig };
  save_connection_config: {
    args: SaveConnectionConfigArgs;
    result: ConnectionConfig;
  };
  test_connection: { args: undefined; result: HealthCheckResult };
  list_instances: { args: undefined; result: ListInstancesResponse };
  create_instance: { args: CreateInstanceArgs; result: CreateInstanceResponse };
  connect_instance: { args: InstanceNameArgs; result: ConnectInstanceResponse };
  get_instance_status: {
    args: InstanceNameArgs;
    result: InstanceStateResponse;
  };
  logout_instance: { args: InstanceNameArgs; result: GenericEvolutionResponse };
  delete_instance: { args: InstanceNameArgs; result: GenericEvolutionResponse };
  send_test_message: {
    args: SendTestMessageArgs;
    result: GenericEvolutionResponse;
  };
  get_recent_logs: { args: GetRecentLogsArgs; result: RecentLogs };
  open_logs_folder: { args: undefined; result: void };
  quit_app: { args: undefined; result: void };
  // Phase 2 Rust/Odoo CRM commands
  odoo_test_connection: {
    args: OdooTestConnectionArgs;
    result: OdooTestResult;
  };
  odoo_fetch_deals: { args: OdooFetchDealsArgs; result: CrmDeal[] };
  wa_check_number: { args: WaCheckNumberArgs; result: WaCheckResult };
  wa_send_message: {
    args: WaSendMessageArgs;
    result: GenericEvolutionResponse;
  };
  odoo_update_deal: {
    args: OdooUpdateDealArgs;
    result: { ok: boolean; message: string };
  };

  // Odoo commands
  auth_restore_session: { args: undefined; result: AuthUserInfo | null };
  auth_login: { args: OdooLoginPayload; result: AuthUserInfo };
  auth_logout: {
    args: undefined;
    result: void;
  };

  // Auto WhatsApp CRM (Odoo Web Session) commands - Phase 1, 2 & 3
  wa_crm_load_metadata: { args: undefined; result: WaCrmMetadata };
  wa_crm_fetch_deals: {
    args: { filter: WaCrmDealFilter };
    result: WaCrmLead[];
  };
  wa_crm_verify_numbers: {
    args: { numbers: string[]; config: WaCheckerConfig };
    result: WaVerifyItem[];
  };
  wa_crm_guard_deal: {
    args: {
      dealId: number;
      allowedStageIds: number[];
      onlyMyDeals: boolean;
    };
    result: WaGuardDealResult;
  };
  wa_crm_send_outreach: {
    args: { request: WaSendOutreachRequest };
    result: WaSendOutreachResult;
  };
  wa_crm_sync_outreach_odoo: {
    args: { request: WaSyncOdooRequest };
    result: WaSyncOdooResult;
  };

  // Chrome & Facebook Automation commands
  fb_list_profiles: { args: undefined; result: FbProfile[] };
  fb_create_profile: { args: { input: CreateFbProfileInput }; result: FbProfile };
  fb_delete_profile: { args: { profileId: string }; result: void };
  fb_open_manual: { args: { profileId: string; url: string | null }; result: void };
  fb_run_task: { args: { profileId: string; task: FbTaskConfig }; result: void };
  fb_resume_task: { args: { profileId: string }; result: void };
  fb_stop_task: { args: { profileId: string }; result: void };
  fb_show_window: { args: { profileId: string }; result: void };

  // FB Auto Share commands
  fb_share_get_state: { args: undefined; result: FbShareStoreData };
  fb_share_save_config: {
    args: { config: FbShareConfig };
    result: FbShareConfig;
  };
  fb_share_run_latest: { args: undefined; result: FbShareRunOutcome };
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
}

/**
 * Map of backend-to-frontend Tauri events emitted by `src-tauri/src/`.
 */
export interface TauriEventMap {
  "client-status": ClientStatus;
  "test-event": string;
  "fb-chrome://event": FbChromeEvent;
  "fb-share:event": FbShareEvent;
  "sgt-comment://event": SgtCommentEvent;
}

export type UnlistenFn = () => void;
