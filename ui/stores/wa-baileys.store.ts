import { defineStore } from "pinia";
import QRCode from "qrcode";
import { ref } from "vue";
import {
  waBaileysClose,
  waBaileysConnect,
  waBaileysListenEvents,
  waBaileysLogout,
  waBaileysStatus,
} from "@/services/commands/wa-baileys.commands";
import {
  formatAppErrorMessage,
  toAppError,
  type AppError,
  type UnlistenFn,
} from "@/types/ipc.types";
import type { BotLogTier } from "@/types/unified-logs.types";
import type {
  WaBaileysConnectionStatus,
  WaBaileysEvent,
  WaBaileysIncomingMessage,
  WaBaileysLogEntry,
} from "@/types/wa-baileys.types";

const MAX_MESSAGES = 200;
const MAX_LOGS = 100;

export const useWaBaileysStore = defineStore("wa_baileys", () => {
  const accountId = ref("default");
  const activeAccountId = ref<string | null>(null);
  const savedAccountId = ref<string | null>(null);
  const status = ref<WaBaileysConnectionStatus>("idle");
  const phone = ref<string | null>(null);
  const disconnectReason = ref<string | null>(null);
  const qrRaw = ref<string | null>(null);
  const qrDataUrl = ref<string | null>(null);
  const messages = ref<WaBaileysIncomingMessage[]>([]);
  const logs = ref<string[]>([]);
  const logEntries = ref<WaBaileysLogEntry[]>([]);
  const isBusy = ref(false);
  let logSeq = 0;
  const lastError = ref<AppError | null>(null);
  const errorMessage = ref("");
  const infoMessage = ref("");

  let unlisten: UnlistenFn | null = null;
  let listenerPromise: Promise<void> | null = null;

  function setError(err: unknown): void {
    const appErr = toAppError(err);
    lastError.value = appErr;
    errorMessage.value = formatAppErrorMessage(appErr);
  }

  function clearError(): void {
    lastError.value = null;
    errorMessage.value = "";
  }

  async function renderQr(raw: string): Promise<void> {
    qrRaw.value = raw;
    try {
      qrDataUrl.value = await QRCode.toDataURL(raw, {
        width: 220,
        margin: 1,
        color: {
          dark: "#000000",
          light: "#ffffff",
        },
      });
    } catch {
      qrDataUrl.value = null;
    }
  }

  function clearQr(): void {
    qrRaw.value = null;
    qrDataUrl.value = null;
  }

  function pushLog(
    line: string,
    level: "INFO" | "WARN" | "ERROR" = "INFO",
    tier: BotLogTier = "normal",
    message?: string,
  ): void {
    logs.value.unshift(line);
    if (logs.value.length > MAX_LOGS) {
      logs.value.length = MAX_LOGS;
    }
    const cleanMessage = message ?? line.replace(/^\[(INFO|WARN|ERROR)\]\s*/i, "");
    logEntries.value.unshift({
      id: `wa-${Date.now()}-${++logSeq}`,
      level,
      tier,
      message: cleanMessage,
      timestampMs: Date.now(),
    });
    if (logEntries.value.length > MAX_LOGS) {
      logEntries.value.length = MAX_LOGS;
    }
  }

  function handleEvent(event: WaBaileysEvent): void {
    switch (event.type) {
      case "ready":
        pushLog(
          `[INFO] Tiến trình WhatsApp đã sẵn sàng (chế độ chỉ đọc).`,
          "INFO",
          "debug",
          `Tiến trình WhatsApp đã sẵn sàng (chế độ chỉ đọc).`,
        );
        break;
      case "qr":
        activeAccountId.value = event.accountId || activeAccountId.value;
        status.value = "connecting";
        disconnectReason.value = null;
        void renderQr(event.qr);
        pushLog(
          `[INFO] Em đã nhận mã QR cho tài khoản '${event.accountId}', anh/chị quét giúp em nhé.`,
          "INFO",
          "normal",
          `Em đã nhận mã QR cho tài khoản '${event.accountId}', anh/chị quét giúp em nhé.`,
        );
        break;
      case "connection":
        if (event.accountId) {
          activeAccountId.value = event.accountId;
        }
        status.value = event.status;
        disconnectReason.value = event.reason ?? null;
        if (event.phone) {
          phone.value = event.phone;
        }
        if (event.status === "open") {
          clearQr();
          infoMessage.value = event.phone
            ? `Đã kết nối thành công (${event.phone}).`
            : "Đã kết nối thành công.";
        } else if (event.status === "close" && event.reason === "logged_out") {
          phone.value = null;
          clearQr();
          activeAccountId.value = null;
          savedAccountId.value = null;
          infoMessage.value = "Tài khoản đã đăng xuất.";
        }
        {
          const connTier: BotLogTier =
            event.status === "open" || event.status === "close"
              ? "milestone"
              : "normal";
          const connMsg =
            event.status === "open"
              ? `Em đã kết nối WhatsApp thành công${event.phone ? ` (${event.phone})` : ""} rồi ạ.`
              : event.status === "connecting"
                ? "Em đang kết nối tới WhatsApp..."
                : event.reason === "logged_out"
                  ? "Em đã đăng xuất tài khoản WhatsApp rồi ạ."
                  : event.reason === "closed"
                    ? "Em đã ngắt kết nối WhatsApp (vẫn giữ phiên đăng nhập)."
                    : `Kết nối WhatsApp đã đóng${event.reason ? ` (${event.reason})` : ""}.`;
          pushLog(`[INFO] ${connMsg}`, "INFO", connTier, connMsg);
        }
        break;
      case "incoming_message":
        messages.value.unshift(event);
        if (messages.value.length > MAX_MESSAGES) {
          messages.value.length = MAX_MESSAGES;
        }
        break;
      case "log":
        pushLog(
          `[${event.level}] ${event.message}`,
          event.level,
          event.tier ??
            (event.level === "WARN" || event.level === "ERROR"
              ? "milestone"
              : "normal"),
          event.message,
        );
        break;
      case "error":
        setError({ kind: "Other", message: event.message });
        pushLog(`[ERROR] ${event.message}`, "ERROR", "milestone", event.message);
        break;
      default:
        break;
    }
  }

  async function initEventListener(): Promise<void> {
    if (unlisten) return;
    if (!listenerPromise) {
      listenerPromise = waBaileysListenEvents(handleEvent)
        .then((fn) => {
          unlisten = fn;
        })
        .finally(() => {
          listenerPromise = null;
        });
    }
    await listenerPromise;
  }

  async function refreshStatus(): Promise<void> {
    clearError();
    try {
      const res = await waBaileysStatus();
      activeAccountId.value = res.activeAccountId;
      savedAccountId.value = res.savedAccountId;
      status.value = res.status;
      phone.value = res.phone;
      if (res.activeAccountId) {
        accountId.value = res.activeAccountId;
      } else if (res.savedAccountId) {
        accountId.value = res.savedAccountId;
      }
      if (res.status === "open") {
        clearQr();
      }
    } catch (err) {
      setError(err);
    }
  }

  async function connect(): Promise<void> {
    const trimmed = accountId.value.trim();
    if (!trimmed) {
      setError({
        kind: "Validation",
        message: "Vui lòng nhập accountId (chữ, số, '-' hoặc '_').",
      });
      return;
    }

    clearError();
    infoMessage.value = "";
    isBusy.value = true;
    try {
      await initEventListener();
      await waBaileysConnect(trimmed);
      activeAccountId.value = trimmed;
      status.value = "connecting";
      disconnectReason.value = null;
      infoMessage.value = `Đang khởi tạo listener cho '${trimmed}'...`;
    } catch (err) {
      setError(err);
    } finally {
      isBusy.value = false;
    }
  }

  async function closeSession(): Promise<void> {
    clearError();
    infoMessage.value = "";
    isBusy.value = true;
    try {
      await waBaileysClose();
      activeAccountId.value = null;
      status.value = "idle";
      disconnectReason.value = "closed";
      clearQr();
      infoMessage.value = "Đã ngắt kết nối (vẫn giữ phiên đăng nhập trên đĩa).";
    } catch (err) {
      setError(err);
    } finally {
      isBusy.value = false;
    }
  }

  async function logoutSession(): Promise<void> {
    clearError();
    infoMessage.value = "";
    isBusy.value = true;
    try {
      const res = await waBaileysLogout();
      if (!res.ok) {
        setError({
          kind: "State",
          message: res.error ?? "Đăng xuất thất bại.",
        });
        return;
      }
      activeAccountId.value = null;
      savedAccountId.value = null;
      status.value = "idle";
      phone.value = null;
      disconnectReason.value = "logged_out";
      clearQr();
      infoMessage.value = "Đã đăng xuất và xóa phiên đăng nhập cục bộ.";
    } catch (err) {
      setError(err);
    } finally {
      isBusy.value = false;
    }
  }

  function clearMessages(): void {
    messages.value = [];
  }

  function clearLogs(): void {
    logs.value = [];
    logEntries.value = [];
  }

  return {
    accountId,
    activeAccountId,
    savedAccountId,
    status,
    phone,
    disconnectReason,
    qrRaw,
    qrDataUrl,
    messages,
    logs,
    logEntries,
    isBusy,
    lastError,
    errorMessage,
    infoMessage,
    initEventListener,
    refreshStatus,
    connect,
    closeSession,
    logoutSession,
    clearMessages,
    clearLogs,
  };
});
