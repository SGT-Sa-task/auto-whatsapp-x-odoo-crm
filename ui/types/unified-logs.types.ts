export type BotId = "crm_wa" | "facebook" | "chrome";

export type BotChannelId = "all" | BotId;

export type BotLogSourceTag = "CRM" | "WA" | "FB" | "CMT" | "CHROME";

export type BotLogLevel = "INFO" | "WARN" | "ERROR" | "PAUSED";

export type BotLogTier = "milestone" | "normal" | "debug";

export type BotLogLevelFilter = "ALL" | "INFO" | "WARN" | "ERROR";

export interface BotLogMetadataChip {
  label: string;
  value: string;
}

export interface BotChannelMeta {
  id: BotChannelId;
  name: string;
  avatarCode: string;
  avatarBgClass: string;
  subTags: BotLogSourceTag[];
  description: string;
}

export interface UnifiedLogEntry {
  id: string;
  botId: BotId;
  botName: string;
  avatarCode: string;
  avatarBgClass: string;
  sourceTag: BotLogSourceTag;
  level: BotLogLevel;
  tier: BotLogTier;
  message: string;
  timestampMs: number;
  timeLabel: string;
  dateKey: string;
  metadata: BotLogMetadataChip[];
}

export interface UnifiedLogDateGroup {
  dateKey: string;
  dateLabel: string;
  items: UnifiedLogEntry[];
}

export interface BotChannelSummary {
  id: BotChannelId;
  name: string;
  avatarCode: string;
  avatarBgClass: string;
  lastMessage: string;
  lastTimeLabel: string;
  totalCount: number;
  alertCount: number;
  statusPill: string | null;
  statusSubtitle: string;
}

export interface UnifiedLogFilterOptions {
  channelId: BotChannelId;
  levelFilter: BotLogLevelFilter;
  query: string;
  debugEnabled: boolean;
}

export type RightPanelTabId = "tasks" | "alerts";

export type BotTaskStatus =
  | "running"
  | "paused_for_human"
  | "waiting_queue"
  | "stopping"
  | "connected"
  | "connecting"
  | "idle"
  | "error";

export type BotTaskActionKind = "run" | "resume" | "stop" | "show";

export interface UnifiedBotTask {
  id: string;
  botId: BotId;
  botName: string;
  avatarCode: string;
  avatarBgClass: string;
  sourceTag: BotLogSourceTag;
  status: BotTaskStatus;
  statusLabel: string;
  isActive: boolean;
  title: string;
  subtitle: string;
  progress?: {
    done: number;
    total: number;
  };
  routeTo: string;
  canRun: boolean;
  canResume: boolean;
  canStop: boolean;
  canShow: boolean;
  runLabel?: string;
}
