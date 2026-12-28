/**
 * Serializable directory summary exposed to the UI.
 * Mirrors `src-tauri/src/models/status.rs::AppPathsSummary`.
 */
export interface AppPathsSummary {
  dev_mode: boolean;
  config_dir: string;
  logs_dir: string;
  temp_dir: string;
}

/**
 * Recent client log snapshot returned to the Desktop UI.
 * Mirrors `src-tauri/src/models/status.rs::RecentLogs`.
 */
export interface RecentLogs {
  shell: string;
}
