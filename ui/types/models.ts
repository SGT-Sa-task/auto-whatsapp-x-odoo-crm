import type {
  AppPathsSummary,
  ClientStatus,
  ConnectionConfig,
  HealthCheckResult,
  RecentLogs,
} from "@/services/bindings.generated";

export type {
  AppPathsSummary,
  ClientStatus,
  ConnectionConfig,
  HealthCheckResult,
  RecentLogs,
};

export const ENV_LOCAL_DOCKER = "local-docker" as const;
export const ENV_VPS = "vps" as const;

export type EnvironmentType =
  | typeof ENV_LOCAL_DOCKER
  | typeof ENV_VPS
  | (string & {});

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
