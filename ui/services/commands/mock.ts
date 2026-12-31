import type { RecentLogs } from "@/types/models";
import type { AuthUserInfo, OdooLoginPayload } from "@/types/odoo.types";
import type {
  WaBaileysEvent,
  WaBaileysLogoutResultDto,
  WaBaileysStatusDto,
} from "@/types/wa-baileys.types";

const MOCK_AUTH_STORAGE_KEY = "auto_crm_lead_deal_mock_auth_user";

function loadMockAuthUser(): AuthUserInfo | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(MOCK_AUTH_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AuthUserInfo) : null;
  } catch {
    return null;
  }
}

function saveMockAuthUser(user: AuthUserInfo | null): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    if (user) {
      window.localStorage.setItem(MOCK_AUTH_STORAGE_KEY, JSON.stringify(user));
    } else {
      window.localStorage.removeItem(MOCK_AUTH_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted browser contexts
  }
}

const mockState: {
  logs: string[];
  authUser: AuthUserInfo | null;
} = {
  logs: [
    "[INFO] Browser preview mode active (Tauri IPC mocked)",
    "[INFO] Auto CRM Lead Deal ready for UI preview",
  ],
  authUser: loadMockAuthUser(),
};

function appendMockLog(level: "INFO" | "WARN" | "ERROR", message: string): void {
  mockState.logs.push(`[${level}] ${message}`);
  if (mockState.logs.length > 200) {
    mockState.logs.shift();
  }
}

export function mockGetRecentLogs(maxLines = 100): RecentLogs {
  return {
    shell: mockState.logs.slice(-maxLines).join("\n"),
  };
}

export function mockOpenLogsFolder(): void {
  appendMockLog("INFO", "open_logs_folder requested (mock)");
}

export function mockQuitApp(): void {
  appendMockLog("INFO", "quit_app requested (mock)");
}

export function mockAuthLogin(payload: OdooLoginPayload): AuthUserInfo {
  const login = payload.login?.trim() || "demo@saigontrade.local";
  const user: AuthUserInfo = {
    uid: 1,
    name: "Demo User (Mock)",
    login,
  };
  mockState.authUser = user;
  saveMockAuthUser(user);
  appendMockLog("INFO", `Mock Odoo login as ${login}`);
  return user;
}

export function mockAuthLogout(): void {
  mockState.authUser = null;
  saveMockAuthUser(null);
  appendMockLog("INFO", "Mock Odoo logout");
}

export function mockAuthRestoreSession(): AuthUserInfo | null {
  return mockState.authUser;
}

const mockWaBaileysState: {
  accountId: string | null;
  status: WaBaileysStatusDto["status"];
  phone: string | null;
  listeners: Set<(event: WaBaileysEvent) => void>;
} = {
  accountId: null,
  status: "idle",
  phone: null,
  listeners: new Set(),
};

function emitMockWaBaileys(event: WaBaileysEvent): void {
  for (const listener of mockWaBaileysState.listeners) {
    listener(event);
  }
}

export function mockWaBaileysSubscribe(
  handler: (event: WaBaileysEvent) => void,
): () => void {
  mockWaBaileysState.listeners.add(handler);
  return () => {
    mockWaBaileysState.listeners.delete(handler);
  };
}

export function mockWaBaileysConnect(accountId: string): void {
  const trimmed = accountId.trim();
  if (mockWaBaileysState.accountId && mockWaBaileysState.accountId !== trimmed) {
    throw {
      kind: "Validation",
      message: `Chỉ cho phép 1 tài khoản wa-baileys cùng lúc. Hãy đóng hoặc đăng xuất '${mockWaBaileysState.accountId}' trước.`,
    };
  }
  mockWaBaileysState.accountId = trimmed;
  mockWaBaileysState.status = "connecting";
  mockWaBaileysState.phone = null;
  emitMockWaBaileys({
    type: "connection",
    accountId: trimmed,
    status: "connecting",
  });
  emitMockWaBaileys({
    type: "qr",
    accountId: trimmed,
    qr: `MOCK_WA_QR_${trimmed}_${Date.now()}`,
  });
  appendMockLog("INFO", `Mock wa-baileys connected for '${trimmed}'`);
}

export function mockWaBaileysStatus(): WaBaileysStatusDto {
  return {
    activeAccountId: mockWaBaileysState.accountId,
    savedAccountId: mockWaBaileysState.accountId,
    status: mockWaBaileysState.status,
    phone: mockWaBaileysState.phone,
  };
}

export function mockWaBaileysLogout(): WaBaileysLogoutResultDto {
  const previous = mockWaBaileysState.accountId ?? "";
  mockWaBaileysState.accountId = null;
  mockWaBaileysState.status = "idle";
  mockWaBaileysState.phone = null;
  emitMockWaBaileys({
    type: "connection",
    accountId: previous,
    status: "close",
    reason: "logged_out",
  });
  appendMockLog("INFO", "Mock wa-baileys logout");
  return { ok: true, error: null };
}

export function mockWaBaileysClose(): void {
  const previous = mockWaBaileysState.accountId ?? "";
  mockWaBaileysState.accountId = null;
  mockWaBaileysState.status = "idle";
  emitMockWaBaileys({
    type: "connection",
    accountId: previous,
    status: "close",
    reason: "closed",
  });
  appendMockLog("INFO", "Mock wa-baileys close");
}

export const mockCommands = {
  getRecentLogs: mockGetRecentLogs,
  openLogsFolder: mockOpenLogsFolder,
  quitApp: mockQuitApp,
  authLogin: mockAuthLogin,
  authLogout: mockAuthLogout,
  authRestoreSession: mockAuthRestoreSession,
  waBaileysSubscribe: mockWaBaileysSubscribe,
  waBaileysConnect: mockWaBaileysConnect,
  waBaileysStatus: mockWaBaileysStatus,
  waBaileysLogout: mockWaBaileysLogout,
  waBaileysClose: mockWaBaileysClose,
};
