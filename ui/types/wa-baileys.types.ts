import type { BotLogTier } from "./unified-logs.types";

export type WaBaileysConnectionStatus =
  | "idle"
  | "connecting"
  | "open"
  | "close";

export interface WaBaileysStatusDto {
  activeAccountId: string | null;
  savedAccountId: string | null;
  status: WaBaileysConnectionStatus;
  phone: string | null;
}

export interface WaBaileysLogoutResultDto {
  ok: boolean;
  error: string | null;
}

export interface WaBaileysIncomingMessage {
  type: "incoming_message";
  accountId: string;
  id: string;
  from: string;
  phone?: string;
  pushName?: string;
  text: string;
  timestamp: number;
  fromMe: boolean;
  isGroup: boolean;
}

export type WaBaileysEvent =
  | { type: "ready"; service: string; mode: string }
  | { type: "qr"; accountId: string; qr: string }
  | {
      type: "connection";
      accountId: string;
      status: WaBaileysConnectionStatus;
      reason?: string;
      phone?: string;
    }
  | WaBaileysIncomingMessage
  | {
      type: "status_result";
      id?: string;
      accountId: string;
      status: WaBaileysConnectionStatus;
      phone?: string;
    }
  | { type: "logout_result"; id?: string; ok: boolean; error?: string }
  | {
      type: "log";
      level: "INFO" | "WARN" | "ERROR";
      tier?: BotLogTier;
      message: string;
    }
  | { type: "error"; id?: string; message: string };

export interface WaBaileysLogEntry {
  id: string;
  level: "INFO" | "WARN" | "ERROR";
  tier: BotLogTier;
  message: string;
  timestampMs: number;
}
