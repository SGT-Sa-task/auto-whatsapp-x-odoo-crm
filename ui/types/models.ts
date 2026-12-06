export const ENV_LOCAL_DOCKER = "local-docker" as const;
export const ENV_VPS = "vps" as const;

export type EnvironmentType =
  | typeof ENV_LOCAL_DOCKER
  | typeof ENV_VPS
  | (string & {});

/**
 * Persistent connection profile stored in `%LOCALAPPDATA%\AutoWhatsApp\config\client.json`.
 * Mirrors `src-tauri/src/models/config.rs::ConnectionConfig`.
 */
export interface ConnectionConfig {
  server_url: string;
  api_key: string;
  profile_name: string;
  environment: EnvironmentType;
}

/**
 * Serializable thin-client directory summary exposed to the UI.
 * Mirrors `src-tauri/src/models/status.rs::AppPathsSummary`.
 */
export interface AppPathsSummary {
  dev_mode: boolean;
  config_dir: string;
  logs_dir: string;
  temp_dir: string;
}

/**
 * Snapshot of client connection state returned to the UI and emitted via events.
 * Mirrors `src-tauri/src/models/status.rs::ClientStatus`.
 */
export interface ClientStatus {
  connected: boolean;
  authenticated: boolean;
  server_url: string;
  profile_name: string;
  environment: string;
  has_api_key: boolean;
  server_version: string | null;
  latency_ms: number | null;
  message: string;
  paths: AppPathsSummary;
}

/**
 * Result of checking connectivity & API key authentication against Evolution API.
 * Mirrors `src-tauri/src/models/status.rs::HealthCheckResult`.
 */
export interface HealthCheckResult {
  reachable: boolean;
  authenticated: boolean;
  status_code: number;
  version: string | null;
  latency_ms: number;
  message: string;
}

/**
 * Recent client log snapshot returned to the Desktop UI.
 * Mirrors `src-tauri/src/models/status.rs::RecentLogs`.
 */
export interface RecentLogs {
  shell: string;
}

/**
 * Evolution API v2 instance item (flexible shape across Evolution API endpoints).
 */
export interface EvolutionInstanceItem {
  name?: string;
  instanceName?: string;
  connectionStatus?: string;
  state?: string;
  instance?: {
    instanceName?: string;
    status?: string;
    state?: string;
  };
  [key: string]: unknown;
}

export type ListInstancesResponse =
  | EvolutionInstanceItem[]
  | { instances: EvolutionInstanceItem[]; [key: string]: unknown };

export interface QrCodePayload {
  base64?: string;
  code?: string;
  pairingCode?: string;
  count?: number;
}

export interface ConnectInstanceResponse extends QrCodePayload {
  /**
   * response dạng 1 khi chưa quét mã liên kết @see QrCodePayload
   *
   * response dạng 2 khi đã quét mã liên kết @see EvolutionInstanceItem.instance
   */
  instance?: EvolutionInstanceItem["instance"];

  /** @deprecated TODO: có thể bị xóa*/
  qrcode?: QrCodePayload;
}

export interface CreateInstanceResponse {
  instance?: EvolutionInstanceItem["instance"];
  qrcode?: QrCodePayload;
}

export interface InstanceStateResponse {
  instance?: {
    instanceName?: string;
    state?: string;
    status?: string;
  };
  [key: string]: unknown;
}

export type GenericEvolutionResponse = Record<string, unknown>;
