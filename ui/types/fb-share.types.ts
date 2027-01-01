import type { BotLogTier } from "./unified-logs.types";

export interface FbShareConfig {
  fanpageUrl: string;
  profileId: string;
}

export interface FbShareHistoryItem {
  id: string;
  fanpageUrl: string;
  profileId: string;
  postKey: string | null;
  postUrl: string | null;
  sharedPostUrl: string | null;
  isDuplicate: boolean;
  liked: boolean;
  shared: boolean;
  audiencePublicVerified: boolean;
  status: string;
  error: string | null;
  errorCode: string | null;
  ranAt: string;
}

export interface FbShareStoreData {
  config: FbShareConfig;
  history: FbShareHistoryItem[];
}

export interface FbShareRunOutcome {
  item: FbShareHistoryItem;
  duplicateWarning: string | null;
}

export interface FbShareEvent {
  profileId: string;
  kind: string;
  level: string;
  tier?: BotLogTier;
  message: string;
  isDuplicate: boolean | null;
  timestamp: string;
}
