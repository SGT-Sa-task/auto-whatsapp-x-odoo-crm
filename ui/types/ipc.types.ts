import type {
  ClientStatus,
  ConnectionConfig,
  ConnectInstanceResponse,
  CreateInstanceResponse,
  GenericEvolutionResponse,
  HealthCheckResult,
  InstanceStateResponse,
  ListInstancesResponse,
  RecentLogs,
} from './models';

/**
 * Standardized error type serialized from `src-tauri/src/error.rs::AppError`.
 * Uses `#[serde(tag = "kind", content = "message")]`.
 */
export type AppError =
  | { kind: 'Validation'; message: string }
  | { kind: 'Config'; message: string }
  | { kind: 'Network'; message: string }
  | { kind: 'Api'; message: { status: number; message: string } }
  | { kind: 'Auth'; message: string }
  | { kind: 'Io'; message: string }
  | { kind: 'State'; message: string }
  | { kind: 'Other'; message: string };

export type AppErrorKind = AppError['kind'];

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

/**
 * Complete map of all `#[tauri::command]` handlers registered in `src-tauri/src/lib.rs`.
 */
export interface TauriCommandMap {
  get_client_status: { args: undefined; result: ClientStatus };
  get_connection_config: { args: undefined; result: ConnectionConfig };
  save_connection_config: { args: SaveConnectionConfigArgs; result: ConnectionConfig };
  test_connection: { args: undefined; result: HealthCheckResult };
  list_instances: { args: undefined; result: ListInstancesResponse };
  create_instance: { args: CreateInstanceArgs; result: CreateInstanceResponse };
  connect_instance: { args: InstanceNameArgs; result: ConnectInstanceResponse };
  get_instance_status: { args: InstanceNameArgs; result: InstanceStateResponse };
  logout_instance: { args: InstanceNameArgs; result: GenericEvolutionResponse };
  delete_instance: { args: InstanceNameArgs; result: GenericEvolutionResponse };
  send_test_message: { args: SendTestMessageArgs; result: GenericEvolutionResponse };
  get_recent_logs: { args: GetRecentLogsArgs; result: RecentLogs };
  open_logs_folder: { args: undefined; result: void };
  quit_app: { args: undefined; result: void };
}

/**
 * Map of backend-to-frontend Tauri events emitted by `src-tauri/src/`.
 */
export interface TauriEventMap {
  'client-status': ClientStatus;
  'test-event': string;
}

export type UnlistenFn = () => void;
