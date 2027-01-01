import fs from "node:fs";
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
  type WASocket,
} from "@whiskeysockets/baileys";
import pino from "pino";
import {
  startNdjsonReader,
  writeNdjson,
  writeStderrLog,
} from "../../shared/ndjson.js";
import {
  extractPhoneFromJid,
  mapIncomingMessage,
  parseWaBaileysCommand,
  type WaBaileysConnectionStatus,
} from "./events.js";

const SERVICE = "wa-baileys";
const BASE_RECONNECT_MS = 2_000;
const MAX_RECONNECT_MS = 30_000;

const silentLogger = pino({ level: "silent" });

let activeSocket: WASocket | null = null;
let currentAccountId: string | null = null;
let currentAuthDir: string | null = null;
let currentStatus: WaBaileysConnectionStatus = "idle";
let currentPhone: string | undefined;
let reconnectAttempt = 0;
let reconnectTimer: NodeJS.Timeout | null = null;
let intentionalClose = false;

type LogTier = "milestone" | "normal" | "debug";

function emitLog(
  level: "INFO" | "WARN" | "ERROR",
  message: string,
  tier?: LogTier,
): void {
  const resolvedTier: LogTier =
    tier ?? (level === "WARN" || level === "ERROR" ? "milestone" : "normal");
  writeStderrLog(SERVICE, level, message);
  writeNdjson({ type: "log", level, tier: resolvedTier, message });
}

function clearReconnectTimer(): void {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function cleanupSocket(): void {
  if (!activeSocket) return;
  try {
    activeSocket.end(undefined);
  } catch {
    // Bỏ qua lỗi khi đóng socket trong lúc dọn dẹp.
  }
  activeSocket = null;
}

function emitConnection(
  status: WaBaileysConnectionStatus,
  extra?: { reason?: string; phone?: string },
): void {
  currentStatus = status;
  if (extra?.phone) {
    currentPhone = extra.phone;
  }
  writeNdjson({
    type: "connection",
    accountId: currentAccountId ?? "",
    status,
    ...(extra?.reason ? { reason: extra.reason } : {}),
    ...(currentPhone ? { phone: currentPhone } : {}),
  });
}

function scheduleReconnect(reason: string): void {
  if (intentionalClose || !currentAccountId || !currentAuthDir) {
    return;
  }
  clearReconnectTimer();
  const delayMs = Math.min(
    BASE_RECONNECT_MS * 2 ** reconnectAttempt,
    MAX_RECONNECT_MS,
  );
  reconnectAttempt += 1;
  emitLog(
    "WARN",
    `Em bị mất kết nối (${reason}). Em sẽ thử kết nối lại sau ${Math.round(delayMs / 1000)} giây (lần ${reconnectAttempt})...`,
  );
  reconnectTimer = setTimeout(() => {
    if (!intentionalClose && currentAccountId && currentAuthDir) {
      startSession(currentAccountId, currentAuthDir).catch((err) => {
        emitLog(
          "ERROR",
          `Em kết nối lại chưa thành công: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
    }
  }, delayMs);
}

async function startSession(accountId: string, authDir: string): Promise<void> {
  intentionalClose = false;
  clearReconnectTimer();
  cleanupSocket();

  currentAccountId = accountId;
  currentAuthDir = authDir;
  fs.mkdirSync(authDir, { recursive: true });

  emitConnection("connecting");

  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  let version: [number, number, number] | undefined;
  try {
    const latest = await fetchLatestBaileysVersion();
    version = latest.version;
  } catch (err) {
    emitLog(
      "WARN",
      `Em chưa lấy được phiên bản WhatsApp mới nhất nên tạm dùng mặc định: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  // Bộ lắng nghe thụ động chỉ đọc: không bao giờ gửi tin nhắn hay thao tác nhóm.
  const sock = makeWASocket({
    ...(version ? { version } : {}),
    auth: state,
    logger: silentLogger,
    markOnlineOnConnect: false,
    syncFullHistory: false,
  });

  activeSocket = sock;

  sock.ev.on("creds.update", () => {
    saveCreds().catch((err) => {
      emitLog(
        "ERROR",
        `Em chưa lưu được thông tin đăng nhập: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  });

  sock.ev.on("connection.update", (update) => {
    if (activeSocket !== sock) return;
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      writeNdjson({ type: "qr", accountId, qr });
    }

    if (connection === "open") {
      reconnectAttempt = 0;
      const phone = extractPhoneFromJid(sock.user?.id);
      emitConnection("open", phone ? { phone } : undefined);
      emitLog(
        "INFO",
        `Em đã kết nối WhatsApp (chế độ chỉ đọc) cho tài khoản ${accountId}${phone ? ` (${phone})` : ""} rồi ạ.`,
        "milestone",
      );
      return;
    }

    if (connection === "close") {
      const statusCode = (
        lastDisconnect?.error as
          | { output?: { statusCode?: number } }
          | undefined
      )?.output?.statusCode;
      const isLoggedOut = statusCode === DisconnectReason.loggedOut;
      const reason = isLoggedOut
        ? "logged_out"
        : statusCode !== undefined
          ? `status_${statusCode}`
          : "connection_closed";

      activeSocket = null;
      if (isLoggedOut) {
        currentPhone = undefined;
        emitConnection("close", { reason });
        emitLog(
          "WARN",
          `Tài khoản ${accountId} đã đăng xuất, anh/chị kết nối lại giúp em khi cần nhé.`,
        );
        return;
      }

      emitConnection("close", { reason });
      if (!intentionalClose) {
        scheduleReconnect(reason);
      }
    }
  });

  sock.ev.on("messages.upsert", ({ messages }) => {
    if (activeSocket !== sock) return;
    for (const msg of messages) {
      const mapped = mapIncomingMessage(accountId, msg);
      if (mapped) {
        writeNdjson(mapped as unknown as Record<string, unknown>);
      }
    }
  });
}

async function handleLogout(id?: string): Promise<void> {
  intentionalClose = true;
  clearReconnectTimer();
  try {
    if (activeSocket) {
      await activeSocket.logout().catch(() => {});
    }
    cleanupSocket();
    if (currentAuthDir && fs.existsSync(currentAuthDir)) {
      fs.rmSync(currentAuthDir, { recursive: true, force: true });
    }
    currentPhone = undefined;
    emitConnection("close", { reason: "logged_out" });
    writeNdjson({ type: "logout_result", id, ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    writeNdjson({ type: "logout_result", id, ok: false, error: message });
  }
}

function handleClose(): void {
  intentionalClose = true;
  clearReconnectTimer();
  cleanupSocket();
  emitConnection("close", { reason: "closed" });
  process.exit(0);
}

writeNdjson({ type: "ready", service: SERVICE, mode: "read_only" });

startNdjsonReader(
  async (raw) => {
    const parsed = parseWaBaileysCommand(raw);
    const id = typeof raw.id === "string" ? raw.id : undefined;
    if (!parsed.ok) {
      writeNdjson({ type: "error", id, message: parsed.error });
      return;
    }

    const command = parsed.command;
    switch (command.cmd) {
      case "connect":
        await startSession(command.accountId, command.authDir);
        break;
      case "status":
        writeNdjson({
          type: "status_result",
          id: command.id,
          accountId: currentAccountId ?? "",
          status: currentStatus,
          ...(currentPhone ? { phone: currentPhone } : {}),
        });
        break;
      case "logout":
        await handleLogout(command.id);
        break;
      case "close":
        handleClose();
        break;
    }
  },
  (_raw, error) => {
    writeNdjson({ type: "error", message: `Invalid NDJSON input: ${error}` });
  },
  () => {
    intentionalClose = true;
    clearReconnectTimer();
    cleanupSocket();
    process.exit(0);
  },
);
