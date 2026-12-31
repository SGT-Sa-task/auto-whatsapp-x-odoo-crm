import type { WAMessage, proto } from "@whiskeysockets/baileys";
import { normalizeWaPhone } from "../../shared/phone.js";

export type WaBaileysConnectionStatus =
  | "idle"
  | "connecting"
  | "open"
  | "close";

export type WaBaileysCommand =
  | {
      id?: string;
      cmd: "connect";
      accountId: string;
      authDir: string;
    }
  | { id?: string; cmd: "status" }
  | { id?: string; cmd: "logout" }
  | { id?: string; cmd: "close" };

export interface IncomingWaMessageEvent {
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

const READ_ONLY_COMMANDS = new Set(["connect", "status", "logout", "close"]);

export function parseWaBaileysCommand(
  raw: Record<string, unknown>,
): { ok: true; command: WaBaileysCommand } | { ok: false; error: string } {
  const cmd = typeof raw.cmd === "string" ? raw.cmd.trim() : "";
  const id = typeof raw.id === "string" ? raw.id : undefined;

  if (!cmd) {
    return { ok: false, error: "Missing cmd field" };
  }
  if (!READ_ONLY_COMMANDS.has(cmd)) {
    return {
      ok: false,
      error: `Unsupported or disallowed command '${cmd}'. wa-baileys is strictly read-only (no messaging or group actions).`,
    };
  }

  if (cmd === "connect") {
    const accountId =
      typeof raw.accountId === "string" ? raw.accountId.trim() : "";
    const authDir = typeof raw.authDir === "string" ? raw.authDir.trim() : "";
    if (!accountId || !authDir) {
      return {
        ok: false,
        error: "connect requires non-empty accountId and authDir",
      };
    }
    return { ok: true, command: { id, cmd: "connect", accountId, authDir } };
  }

  if (cmd === "status") {
    return { ok: true, command: { id, cmd: "status" } };
  }
  if (cmd === "logout") {
    return { ok: true, command: { id, cmd: "logout" } };
  }
  return { ok: true, command: { id, cmd: "close" } };
}

export function extractPhoneFromJid(jid: string | null | undefined): string {
  if (!jid) return "";
  const userPart = jid.split("@")[0]?.split(":")[0] ?? "";
  if (!userPart || jid.endsWith("@g.us")) {
    return "";
  }
  return normalizeWaPhone(userPart);
}

export function extractMessageText(
  message: proto.IMessage | null | undefined,
): string {
  if (!message) return "";
  if (typeof message.conversation === "string" && message.conversation) {
    return message.conversation;
  }
  if (message.extendedTextMessage?.text) {
    return message.extendedTextMessage.text;
  }
  if (message.imageMessage?.caption) {
    return message.imageMessage.caption;
  }
  if (message.videoMessage?.caption) {
    return message.videoMessage.caption;
  }
  if (message.documentMessage?.caption) {
    return message.documentMessage.caption;
  }
  if (message.ephemeralMessage?.message) {
    return extractMessageText(message.ephemeralMessage.message);
  }
  if (message.viewOnceMessage?.message) {
    return extractMessageText(message.viewOnceMessage.message);
  }
  return "";
}

function toUnixSeconds(raw: WAMessage["messageTimestamp"]): number {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw;
  }
  if (typeof raw === "bigint") {
    return Number(raw);
  }
  if (raw && typeof raw === "object" && "toNumber" in raw) {
    return raw.toNumber();
  }
  return Math.floor(Date.now() / 1000);
}

export function mapIncomingMessage(
  accountId: string,
  msg: WAMessage,
): IncomingWaMessageEvent | null {
  const remoteJid = msg.key?.remoteJid ?? "";
  const msgId = msg.key?.id ?? "";
  if (!remoteJid || !msgId || remoteJid === "status@broadcast") {
    return null;
  }

  const text = extractMessageText(msg.message);
  if (!text) {
    return null;
  }

  const isGroup = remoteJid.endsWith("@g.us");
  const senderJid = isGroup ? msg.key?.participant ?? remoteJid : remoteJid;
  const phone = extractPhoneFromJid(senderJid);

  return {
    type: "incoming_message",
    accountId,
    id: msgId,
    from: remoteJid,
    ...(phone ? { phone } : {}),
    ...(msg.pushName ? { pushName: msg.pushName } : {}),
    text,
    timestamp: toUnixSeconds(msg.messageTimestamp),
    fromMe: Boolean(msg.key?.fromMe),
    isGroup,
  };
}
