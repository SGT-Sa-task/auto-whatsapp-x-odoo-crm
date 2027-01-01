import type { BotLogTier } from "./unified-logs.types";

export type RunState = "idle" | "running" | "paused_for_human" | "stopping";

export interface RunSnapshot {
  state: RunState;
  run_id: string | null;
  profile_id: string | null;
  current_task_id: number | null;
  done: number;
  total: number;
  pause_reason: string | null;
}

export type PendingStage = "posting" | "posted" | "sgt_done";

export interface PendingCommentTask {
  task_id: number;
  name: string;
  gb_sync_id: string | null;
  post_url: string;
  comment_url: string | null;
  stage: PendingStage;
  content_id: number | null;
  rolls: number;
  last_error: string | null;
  updated_at: string;
}

export interface RunTaskResult {
  task_id: number;
  name: string;
  status: string;
  comment_url: string | null;
  error: string | null;
  rerolls: number;
  timestamp: string;
}

export interface RunHistoryEntry {
  run_id: string;
  profile_id: string;
  started_at: string;
  ended_at: string;
  target: number;
  succeeded: number;
  failed: number;
  skipped: number;
  rerolled: number;
  results: RunTaskResult[];
}

export interface SgtCommentTask {
  id: number;
  name: string;
  project_id: number | null;
  project: string;
  post_url: string;
  post_id: string;
  gb_sync_id: string | null;
  rolls: number;
  max_rolls: number;
  completed: boolean;
  comment_url: string | null;
  create_date: string | null;
}

export interface SgtCommentRunOptions {
  profile_id: string;
  target: number;
  delay_min_ms?: number | null;
  delay_max_ms?: number | null;
}

export interface S360StatusDto {
  url: string;
  database: string;
  logged_in: boolean;
  uid: number | null;
}

export type SgtCommentEvent =
  | { kind: "snapshot"; snapshot: RunSnapshot }
  | {
      kind: "log";
      level: string;
      tier?: BotLogTier;
      message: string;
      task_id: number | null;
      timestamp: string;
    }
  | { kind: "pending_changed" }
  | { kind: "tasks_changed" }
  | { kind: "history_changed" };

export interface SgtCommentLogEntry {
  level: string;
  tier?: BotLogTier;
  message: string;
  task_id: number | null;
  timestamp: string;
}
