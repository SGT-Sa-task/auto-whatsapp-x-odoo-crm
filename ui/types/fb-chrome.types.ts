export type FbProfileStatus = "idle" | "running" | "paused_for_human" | "error";

export interface FbProfile {
  id: string;
  name: string;
  userDataDir: string;
  notes: string;
  dailyLimit: number;
  actionsToday: number;
  lastRunDate: string | null;
  status: FbProfileStatus | string;
  createdAt: string;
}

export interface CreateFbProfileInput {
  name: string;
  notes: string;
  dailyLimit?: number;
}

export type FbTaskAction =
  | "check_session"
  | "like_post"
  | "comment_post"
  | "create_post"
  | "group_action";

export interface FbTaskConfig {
  action: FbTaskAction;
  targetUrl?: string;
  content?: string;
  minDelayMs?: number;
  maxDelayMs?: number;
}

export interface FbChromeEvent {
  profileId: string;
  eventType: string;
  level: string;
  message: string;
  url: string | null;
  reason: string | null;
  actionsExecuted: number | null;
  timestamp: string;
}
