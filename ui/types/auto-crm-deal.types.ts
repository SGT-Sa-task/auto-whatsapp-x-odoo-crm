import type { BotLogTier } from "./unified-logs.types";

export type WaDealStatus = "pending" | "sending" | "sent" | "error";

export interface MockCrmLeadDeal {
  id: number;
  name: string;
  partnerName: string;
  phone: string;
  stageName: string;
  isMock: boolean;
  waStatus: WaDealStatus;
  lastNormalizedPhone: string | null;
  lastError: string | null;
  lastSentAt: string | null;
}

export interface WaSendTextRequest {
  profileId: string;
  phone: string;
  text: string;
}

export interface WaSendTextResult {
  status: "sent" | "error" | string;
  normalizedPhone: string | null;
  error: string | null;
  errorCode: string | null;
}

export interface AutoCrmLogItem {
  id: string;
  level: "INFO" | "WARN" | "ERROR";
  tier?: BotLogTier;
  message: string;
  timestamp: string;
}
