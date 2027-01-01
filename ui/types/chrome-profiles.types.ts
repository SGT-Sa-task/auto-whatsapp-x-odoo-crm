import type { BotLogTier } from "./unified-logs.types";

export type ChromeProfileStatus =
  | "idle"
  | "running"
  | "paused_for_human"
  | "error";

export interface ChromeProfile {
  id: string;
  name: string;
  userDataDir: string;
  notes: string;
  dailyLimit: number;
  actionsToday: number;
  lastRunDate: string | null;
  status: ChromeProfileStatus | string;
  createdAt: string;
}

export interface CreateChromeProfileInput {
  name: string;
  notes: string;
  dailyLimit?: number;
}

export type ChromeTaskAction =
  | "check_session"
  | "like_post"
  | "comment_post"
  | "create_post"
  | "group_action";

export interface ChromeTaskConfig {
  action: ChromeTaskAction;
  targetUrl?: string;
  content?: string;
  minDelayMs?: number;
  maxDelayMs?: number;
}

export interface ChromePlaywrightEvent {
  profileId: string;
  eventType: string;
  level: string;
  tier?: BotLogTier;
  message: string;
  url: string | null;
  reason: string | null;
  actionsExecuted: number | null;
  timestamp: string;
}
