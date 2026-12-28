import type { RecentLogs } from "@/types/models";
import type { AuthUserInfo, OdooLoginPayload } from "@/types/odoo.types";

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

export const mockCommands = {
  getRecentLogs: mockGetRecentLogs,
  openLogsFolder: mockOpenLogsFolder,
  quitApp: mockQuitApp,
  authLogin: mockAuthLogin,
  authLogout: mockAuthLogout,
  authRestoreSession: mockAuthRestoreSession,
};
