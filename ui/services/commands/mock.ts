import type {
  CrmDeal,
  OdooConnectionConfig,
  OdooDealFilter,
  OdooTestResult,
  WaCheckResult,
} from "@/types/crm.types";
import type {
  ClientStatus,
  ConnectInstanceResponse,
  ConnectionConfig,
  CreateInstanceResponse,
  EvolutionInstanceItem,
  GenericEvolutionResponse,
  HealthCheckResult,
  InstanceStateResponse,
  RecentLogs,
} from "@/types/models";
import { ENV_LOCAL_DOCKER } from "@/types/models";
import { AuthUserInfo, OdooLoginPayload } from "@/types/odoo.types";
import type {
  WaCheckerConfig,
  WaCrmDealFilter,
  WaCrmLead,
  WaCrmMetadata,
  WaGuardDealResult,
  WaSendOutreachRequest,
  WaSendOutreachResult,
  WaSyncOdooRequest,
  WaSyncOdooResult,
  WaVerifyItem,
} from "@/types/wa-crm.types";
import { normalizePhoneNumber } from "@/utils/crm.utils";

const MOCK_AUTH_STORAGE_KEY = "auto_whatsapp_mock_auth_user";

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
  config: ConnectionConfig;
  instances: EvolutionInstanceItem[];
  logs: string[];
  authUser: AuthUserInfo | null;
} = {
  config: {
    server_url: "http://127.0.0.1:8080",
    api_key: "",
    profile_name: "Local Docker",
    environment: ENV_LOCAL_DOCKER,
  },
  instances: [
    { name: "main-office", connectionStatus: "open" },
    { name: "support-desk", connectionStatus: "connecting" },
  ],
  logs: [
    "[INFO] Browser preview mode active (Tauri IPC mocked)",
    "[INFO] Ready for UI testing without Desktop Shell",
  ],
  authUser: loadMockAuthUser(),
};

function buildMockStatus(
  connected = false,
  authenticated = false,
): ClientStatus {
  return {
    connected,
    authenticated,
    server_url: mockState.config.server_url,
    profile_name: mockState.config.profile_name,
    environment: mockState.config.environment,
    has_api_key: mockState.config.api_key.trim().length > 0,
    server_version: connected ? "2.2.3-mock" : null,
    latency_ms: connected ? 12 : null,
    message: authenticated
      ? "Connected (Browser Mock)"
      : connected
        ? "Reachable (Enter API key in mock)"
        : "Browser Preview Mode (Tauri IPC mocked)",
    paths: {
      dev_mode: true,
      config_dir: "~/.local/share/AutoWhatsApp/config (mock)",
      logs_dir: "~/.local/share/AutoWhatsApp/logs (mock)",
      temp_dir: "~/.local/share/AutoWhatsApp/temp (mock)",
    },
  };
}

export const mockCommands = {
  getClientStatus(): ClientStatus {
    return buildMockStatus(
      Boolean(mockState.config.server_url),
      Boolean(mockState.config.api_key.trim()),
    );
  },

  getConnectionConfig(): ConnectionConfig {
    return { ...mockState.config };
  },

  saveConnectionConfig(config: ConnectionConfig): ConnectionConfig {
    mockState.config = { ...config };
    mockState.logs.push(
      `[INFO] Saved connection profile '${config.profile_name}' (${config.environment} -> ${config.server_url})`,
    );
    return { ...mockState.config };
  },

  testConnection(): HealthCheckResult {
    const authenticated = mockState.config.api_key.trim().length > 0;
    const result: HealthCheckResult = {
      reachable: true,
      authenticated,
      status_code: authenticated ? 200 : 401,
      version: "2.2.3-mock",
      latency_ms: 14,
      message: authenticated
        ? "Connected to Evolution API (Browser Mock)"
        : "Server reachable, but API key is empty (Browser Mock)",
    };
    mockState.logs.push(`[INFO] Mock connection check: auth=${authenticated}`);
    return result;
  },

  listInstances(): EvolutionInstanceItem[] {
    return [...mockState.instances];
  },

  createInstance(instanceName: string): CreateInstanceResponse {
    const clean = instanceName.trim();
    if (!clean) {
      throw new Error("Instance name cannot be empty");
    }
    mockState.instances.push({ name: clean, connectionStatus: "connecting" });
    mockState.logs.push(`[INFO] Created mock instance '${clean}'`);
    return {
      instance: { instanceName: clean, status: "connecting" },
      qrcode: { pairingCode: "MOCK-PAIR-1234", code: `mock-qr-${clean}` },
    };
  },

  connectInstance(instanceName: string): ConnectInstanceResponse {
    return {
      pairingCode: "MOCK-PAIR-1234",
      code: `mock-qr-${instanceName.trim()}`,
    };
  },

  getInstanceStatus(instanceName: string): InstanceStateResponse {
    const found = mockState.instances.find(
      (item) => item.name === instanceName.trim(),
    );
    return {
      instance: {
        instanceName: instanceName.trim(),
        state: found?.connectionStatus ?? "close",
      },
    };
  },

  logoutInstance(instanceName: string): GenericEvolutionResponse {
    const found = mockState.instances.find(
      (item) => item.name === instanceName.trim(),
    );
    if (found) {
      found.connectionStatus = "close";
    }
    return { status: "SUCCESS", instance: instanceName.trim() };
  },

  deleteInstance(instanceName: string): GenericEvolutionResponse {
    mockState.instances = mockState.instances.filter(
      (item) => item.name !== instanceName.trim(),
    );
    return { status: "DELETED", instance: instanceName.trim() };
  },

  sendTestMessage(
    instanceName: string,
    number: string,
    text: string,
  ): GenericEvolutionResponse {
    mockState.logs.push(
      `[INFO] Mock sent message via '${instanceName}' to '${number}'`,
    );
    return {
      mock: true,
      instanceName,
      number,
      text,
      status: "PENDING",
    };
  },

  getRecentLogs(maxLines = 100): RecentLogs {
    return {
      shell: mockState.logs.slice(-maxLines).join("\n"),
    };
  },

  openLogsFolder(): void {
    mockState.logs.push("[INFO] open_logs_folder invoked (no-op in browser)");
  },

  quitApp(): void {
    mockState.logs.push("[INFO] quit_app invoked (no-op in browser)");
  },

  async testOdooConnection(
    config: OdooConnectionConfig,
  ): Promise<OdooTestResult> {
    await new Promise((r) => setTimeout(r, 250));
    if (!config.url.trim().startsWith("https://")) {
      return {
        ok: false,
        message: "Odoo URL bắt buộc sử dụng https:// theo quy chuẩn bảo mật",
      };
    }
    if (!config.apiKey.trim()) {
      return {
        ok: false,
        message: "Thiếu API Key Odoo (Bearer Token)",
      };
    }
    mockState.logs.push(
      `[INFO] Odoo /json/2 mock connected: ${config.url}${config.database ? ` (db=${config.database})` : ""}`,
    );
    return {
      ok: true,
      message: `Kết nối Odoo /json/2 thành công (${config.database || "auto-db"} - Mock)`,
      uid: 42,
      userDisplayName: config.username || "Demo Sales",
      stages: [
        { id: 1, name: "1.Cơ hội", sequence: 1 },
        { id: 2, name: "2.Đã tương tác", sequence: 2 },
        { id: 3, name: "3.Báo giá", sequence: 3 },
        { id: 4, name: "4.Tạo nhóm - đang hẹn", sequence: 4 },
      ],
      areas: [
        { key: "new", label: "New" },
        { key: "social", label: "Social" },
        { key: "old", label: "Old" },
      ],
      campaignNodes: [
        { id: 15, name: "SEMICON SEA 2026" },
        { id: 22, name: "Vietbuild HCM 2026" },
      ],
    };
  },

  async fetchOdooDeals(
    _config: OdooConnectionConfig,
    filter: OdooDealFilter,
  ): Promise<CrmDeal[]> {
    await new Promise((r) => setTimeout(r, 300));
    const sampleRaw = [
      {
        id: 19253,
        name: "Ecobubble Equipment Sdn Bhd",
        partnerName: "Ecobubble Equipment Sdn Bhd",
        customerName: "Hanson",
        email: "hanson@ecobubble.my",
        phone: "+60 12-345 6789",
        countryPhoneCode: 60,
        stageId: 1,
        stageName: "1.Cơ hội",
        booth: "1102",
        expectedRevenue: 45000000,
      },
      {
        id: 19254,
        name: "Gia hạn bảo trì - Hoàng Long",
        partnerName: "Công ty Hoàng Long",
        customerName: "Trần Hoàng Long",
        email: "long@hoanglong.vn",
        phone: "0912345678",
        countryPhoneCode: 84,
        stageId: 2,
        stageName: "2.Đã tương tác",
        booth: "",
        expectedRevenue: 18500000,
      },
      {
        id: 19255,
        name: "Tư vấn tích hợp ERP - Thu Hà",
        partnerName: "Minh Hà Tech",
        customerName: "Lê Thu Hà",
        email: "ha@minhha.vn",
        phone: "0987654000",
        countryPhoneCode: 84,
        stageId: 1,
        stageName: "1.Cơ hội",
        booth: "204",
        expectedRevenue: 62000000,
      },
      {
        id: 19256,
        name: "Mua thêm 20 License - Đức Thịnh",
        partnerName: "Đức Thịnh Corp",
        customerName: "Phạm Đức Thịnh",
        email: "thinh@ducthinh.vn",
        phone: "",
        countryPhoneCode: 84,
        stageId: 1,
        stageName: "1.Cơ hội",
        booth: "",
        expectedRevenue: 12000000,
      },
      {
        id: 19257,
        name: "Hợp đồng đại lý miền Nam",
        partnerName: "Quốc Bảo Trading",
        customerName: "Võ Quốc Bảo",
        email: "bao@quocbao.vn",
        phone: "0933445566",
        countryPhoneCode: 84,
        stageId: 3,
        stageName: "3.Báo giá",
        booth: "",
        expectedRevenue: 120000000,
      },
      {
        id: 19258,
        name: "Nâng cấp gói Pro - Lan Phương",
        partnerName: "Lan Phương Co",
        customerName: "Đặng Lan Phương",
        email: "phuong@lanphuong.vn",
        phone: "0944556600",
        countryPhoneCode: 84,
        stageId: 2,
        stageName: "2.Đã tương tác",
        booth: "315",
        expectedRevenue: 24000000,
      },
      {
        id: 19259,
        name: "Triển khai chuỗi bán lẻ - Hải Nam",
        partnerName: "Hải Nam Retail",
        customerName: "Bùi Hải Nam",
        email: "nam@hainam.vn",
        phone: "0977889911",
        countryPhoneCode: 84,
        stageId: 1,
        stageName: "1.Cơ hội",
        booth: "408",
        expectedRevenue: 85000000,
      },
      {
        id: 19260,
        name: "Đào tạo nội bộ CRM - Mỹ Linh",
        partnerName: "Mỹ Linh Edu",
        customerName: "Hoàng Mỹ Linh",
        email: "linh@mylinh.vn",
        phone: "0966112233",
        countryPhoneCode: 84,
        stageId: 3,
        stageName: "3.Báo giá",
        booth: "",
        expectedRevenue: 15000000,
      },
    ];

    const filtered = filter.stageId
      ? sampleRaw.filter((d) => d.stageId === filter.stageId)
      : sampleRaw;

    mockState.logs.push(`[INFO] Loaded ${filtered.length} mock Odoo CRM deals`);
    return filtered.map((d) => ({
      ...d,
      normalizedPhone: normalizePhoneNumber(d.phone, d.countryPhoneCode),
      selected: true,
      assignedInstance: "",
      waStatus: d.phone ? "unchecked" : "no_phone",
      sendStatus: "idle",
      lastError: d.phone ? null : "Thiếu số điện thoại trên Odoo Deal",
      updatedAt: null,
    }));
  },

  async checkWhatsappNumber(
    instanceName: string,
    phone: string,
  ): Promise<WaCheckResult> {
    await new Promise((r) => setTimeout(r, 220));
    const normalized = normalizePhoneNumber(phone);
    if (!normalized) {
      return { exists: false, message: "Số điện thoại rỗng hoặc không hợp lệ" };
    }
    // Quy ước mock: số kết thúc bằng '000' hoặc '600' giả lập chưa đăng ký WhatsApp
    const exists = !normalized.endsWith("000") && !normalized.endsWith("600");
    mockState.logs.push(
      `[INFO] Mock check WA (${instanceName}): ${normalized} -> ${exists ? "VALID" : "NO_WA"}`,
    );
    return exists
      ? { exists: true, jid: `${normalized}@s.whatsapp.net` }
      : { exists: false, message: "Số chưa đăng ký WhatsApp (Mock)" };
  },

  async sendCrmDealMessage(
    instanceName: string,
    phone: string,
    text: string,
  ): Promise<GenericEvolutionResponse> {
    await new Promise((r) => setTimeout(r, 250));
    mockState.logs.push(
      `[INFO] Mock CRM send via '${instanceName}' to '${phone}'`,
    );
    return {
      mock: true,
      instanceName,
      phone,
      text,
      status: "SENT",
    };
  },

  async updateOdooDealResult(
    _config: OdooConnectionConfig,
    dealId: number,
    _note: string,
    targetStageId?: number | null,
  ): Promise<{ ok: boolean; message: string }> {
    await new Promise((r) => setTimeout(r, 150));
    mockState.logs.push(
      `[INFO] Mock Odoo deal #${dealId} updated${targetStageId ? ` -> stage_id=${targetStageId}` : ""}`,
    );
    return {
      ok: true,
      message: targetStageId
        ? `Đã ghi log & chuyển stage_id=${targetStageId} (Mock)`
        : "Đã ghi log vào Odoo Deal (Mock)",
    };
  },

  async authRestoreSession(): Promise<AuthUserInfo | null> {
    await new Promise((r) => setTimeout(r, 150));
    mockState.authUser = loadMockAuthUser() ?? mockState.authUser;
    return mockState.authUser ? { ...mockState.authUser } : null;
  },

  async authLogin(payload: OdooLoginPayload): Promise<AuthUserInfo> {
    await new Promise((r) => setTimeout(r, 250));
    const login = payload.login.trim();
    if (!login || !payload.password.trim()) {
      throw new Error("Vui lòng nhập đầy đủ tài khoản và mật khẩu");
    }
    const name = login.includes("@") ? login.split("@")[0] : login;
    const user: AuthUserInfo = {
      uid: 33,
      name: name || "Mock User",
      login,
    };
    mockState.authUser = user;
    saveMockAuthUser(user);
    mockState.logs.push(`[INFO] Mock Odoo auth login as '${login}'`);
    return { ...user };
  },

  async authLogout(): Promise<void> {
    await new Promise((r) => setTimeout(r, 100));
    mockState.authUser = null;
    saveMockAuthUser(null);
    mockState.logs.push("[INFO] Mock Odoo auth logout");
  },

  async loadWaCrmMetadata(): Promise<WaCrmMetadata> {
    await new Promise((r) => setTimeout(r, 180));
    mockState.logs.push("[INFO] Loaded mock WaCrmMetadata via web/session");
    return {
      uid: mockState.authUser?.uid ?? 33,
      stages: [
        { id: 1, name: "1.Cơ hội", sequence: 1 },
        { id: 2, name: "2.Đã tương tác", sequence: 2 },
        { id: 3, name: "3.Báo giá", sequence: 3 },
        { id: 4, name: "4.Tạo nhóm - đang hẹn", sequence: 4 },
      ],
      areas: [
        { key: "new", label: "New" },
        { key: "social", label: "Social" },
        { key: "old", label: "Old" },
      ],
      campaignNodes: [
        { id: 129, name: "CD0294 - 26W49 - SEMICON SOUTHEAST ASIA 2026" },
        { id: 15, name: "SEMICON SEA 2026" },
      ],
    };
  },

  async fetchWaCrmDeals(filter: WaCrmDealFilter): Promise<WaCrmLead[]> {
    await new Promise((r) => setTimeout(r, 240));
    const sampleDeals: (WaCrmLead & { sgtLeadArea: string })[] = [
      {
        id: 21905, // trong odoo mình có id này
        name: "SaigonTrade Test Deal",
        partnerName: "SaigonTrade Test Company",
        contactName: "Test User",
        emailFrom: "test@saigontrade.vn",
        phone: "84369566322",
        website: "https://saigontrade.vn/",
        stageId: [2, "2.Đã tương tác"],
        xUrlFbProfile: "",
        sgtAreaCampaignNodeId: [
          129,
          "CD0294 - 26W49 - SEMICON SOUTHEAST ASIA 2026",
        ],
        priority: "1",
        description:
          "<p>==== GIAN HÀNG TẠI TRIỂN LÃM (từ CSV) ====<br>- Booth: 2470</p>",
        sgtLeadArea: "new",
      },
      {
        id: 23689,
        name: "SineTest Technologies Pte Ltd",
        partnerName: "SineTest Technologies Pte Ltd",
        contactName: "David Choong",
        emailFrom: "",
        phone: "+6588287802",
        website: "https://sinetest.com/",
        stageId: [2, "2.Đã tương tác"],
        xUrlFbProfile:
          "https://southeastasia2026.smallworldlabs.com/co/sinetest-technologies-pte-ltd",
        sgtAreaCampaignNodeId: [
          129,
          "CD0294 - 26W49 - SEMICON SOUTHEAST ASIA 2026",
        ],
        priority: "0",
        description:
          "<p>==== GIAN HÀNG TẠI TRIỂN LÃM (từ CSV) ====<br>- Booth: 2470</p>",
        sgtLeadArea: "new",
      },
      {
        id: 23688,
        name: "SINGPHOTONICS INTERNATIONAL PTE. LTD.",
        partnerName: "SINGPHOTONICS INTERNATIONAL PTE. LTD.",
        contactName: "",
        emailFrom: "",
        phone: "+6587506717",
        website: "http://www.singphotonics.com",
        stageId: [2, "2.Đã tương tác"],
        xUrlFbProfile:
          "https://southeastasia2026.smallworldlabs.com/co/singphotonics-international-pte-ltd",
        sgtAreaCampaignNodeId: [
          129,
          "CD0294 - 26W49 - SEMICON SOUTHEAST ASIA 2026",
        ],
        priority: "0",
        description:
          "<p>==== GIAN HÀNG TẠI TRIỂN LÃM (từ CSV) ====<br>- Booth: 2344</p>",
        sgtLeadArea: "new",
      },
      {
        id: 23687,
        name: "Singtest Technology Pte Ltd",
        partnerName: "Singtest Technology Pte Ltd",
        contactName: "Natalie Ong",
        emailFrom: "",
        phone: "+6582834113",
        website: "http://www.singtestgrp.com/",
        stageId: [2, "2.Đã tương tác"],
        xUrlFbProfile:
          "https://southeastasia2026.smallworldlabs.com/co/singtest-technology-pte-ltd",
        sgtAreaCampaignNodeId: [
          129,
          "CD0294 - 26W49 - SEMICON SOUTHEAST ASIA 2026",
        ],
        priority: "0",
        description:
          "<p>==== GIAN HÀNG TẠI TRIỂN LÃM (từ CSV) ====<br>- Booth: 1120</p>",
        sgtLeadArea: "new",
      },
      {
        id: 23686,
        name: "Sino-Platinum Metals (Singapore) Pte Ltd",
        partnerName: "Sino-Platinum Metals (Singapore) Pte Ltd",
        contactName: "",
        emailFrom: "",
        phone: "+6591511166",
        website: "http://www.sino-precious.com/",
        stageId: [2, "2.Đã tương tác"],
        xUrlFbProfile:
          "https://southeastasia2026.smallworldlabs.com/co/sino-platinum-metals-singapore-pte-ltd",
        sgtAreaCampaignNodeId: [
          129,
          "CD0294 - 26W49 - SEMICON SOUTHEAST ASIA 2026",
        ],
        priority: "0",
        description: "",
        sgtLeadArea: "new",
      },
      {
        id: 23678,
        name: "SMTX TECHNOLOGIES SINGAPORE PTE. LTD.",
        partnerName: "SMTX TECHNOLOGIES SINGAPORE PTE. LTD.",
        contactName: "",
        emailFrom: "",
        phone: "+8613309842393",
        website: "http://www.smtxtech.com/",
        stageId: [2, "2.Đã tương tác"],
        xUrlFbProfile:
          "https://southeastasia2026.smallworldlabs.com/co/smtx-technologies-singapore-pte-ltd",
        sgtAreaCampaignNodeId: [
          129,
          "CD0294 - 26W49 - SEMICON SOUTHEAST ASIA 2026",
        ],
        priority: "0",
        description:
          "<p>==== GIAN HÀNG TẠI TRIỂN LÃM (từ CSV) ====<br>- Booth: 3108</p>",
        sgtLeadArea: "new",
      },
      {
        id: 23676,
        name: "SOLBERG Vacuum Filtration Solutions",
        partnerName: "SOLBERG Vacuum Filtration Solutions",
        contactName: "Gary Siah",
        emailFrom: "",
        phone: "+6588554452",
        website: "http://www.solbergmfg.com",
        stageId: [2, "2.Đã tương tác"],
        xUrlFbProfile:
          "https://southeastasia2026.smallworldlabs.com/co/solberg-vacuum-filtration-solutions",
        sgtAreaCampaignNodeId: [
          129,
          "CD0294 - 26W49 - SEMICON SOUTHEAST ASIA 2026",
        ],
        priority: "0",
        description:
          "<p>==== GIAN HÀNG TẠI TRIỂN LÃM (từ CSV) ====<br>- Booth: 4512</p>",
        sgtLeadArea: "new",
      },
    ];

    const filtered = sampleDeals
      .filter((item) =>
        filter.stageIds.length > 0
          ? item.stageId !== null && filter.stageIds.includes(item.stageId[0])
          : true,
      )
      .filter((item) =>
        filter.leadArea.trim()
          ? item.sgtLeadArea === filter.leadArea.trim()
          : true,
      )
      .filter((item) =>
        filter.campaignNodeId !== null
          ? item.sgtAreaCampaignNodeId?.[0] === filter.campaignNodeId
          : true,
      )
      .slice(filter.offset, filter.offset + (filter.limit || 200))
      .map(({ sgtLeadArea: _sgtLeadArea, ...lead }) => lead);

    mockState.logs.push(
      `[INFO] Loaded ${filtered.length} mock WaCrmLead items via web/session`,
    );
    return filtered;
  },

  async verifyWaCrmNumbers(
    numbers: string[],
    config: WaCheckerConfig,
  ): Promise<WaVerifyItem[]> {
    await new Promise((r) => setTimeout(r, 260));
    const provider = config.primaryProvider;
    const results: WaVerifyItem[] = numbers.map((phone) => {
      const digits = phone.replace(/\D/g, "");
      if (digits.length < 9 || digits.startsWith("888")) {
        return {
          phone,
          normalizedPhone: digits,
          status: "error",
          jid: null,
          provider,
          source: null,
          message:
            "Number could not be validated (invalid format or rejected by provider).",
        };
      }
      if (digits.endsWith("2393") || digits.endsWith("000")) {
        return {
          phone,
          normalizedPhone: digits,
          status: "invalid",
          jid: null,
          provider,
          source: "cache",
          message: "Số chưa đăng ký WhatsApp",
        };
      }
      return {
        phone,
        normalizedPhone: digits,
        status: "valid",
        jid: `${digits}@s.whatsapp.net`,
        provider,
        source: "cache",
        message: null,
      };
    });
    mockState.logs.push(
      `[INFO] Mock verified ${results.length} numbers via ${provider}`,
    );
    return results;
  },

  async guardWaCrmDeal(
    dealId: number,
    _allowedStageIds: number[],
    _onlyMyDeals: boolean,
  ): Promise<WaGuardDealResult> {
    await new Promise((r) => setTimeout(r, 60));
    return {
      dealId,
      allowed: true,
      reason: null,
    };
  },

  async sendWaCrmOutreach(
    request: WaSendOutreachRequest,
  ): Promise<WaSendOutreachResult> {
    await new Promise((r) => setTimeout(r, 150));
    mockState.logs.push(
      `[INFO] Mock sent WA outreach via ${request.instanceName} (media=${Boolean(request.media)})`,
    );
    return {
      number: request.number,
      instanceName: request.instanceName,
      messageId: `MOCK_MSG_${Date.now()}`,
      sentWithMedia: Boolean(request.media),
    };
  },

  async syncWaCrmOutreachOdoo(
    request: WaSyncOdooRequest,
  ): Promise<WaSyncOdooResult> {
    await new Promise((r) => setTimeout(r, 120));
    const nowStr = new Date().toISOString().replace("T", " ").slice(0, 19);
    const formattedNote = `[SGT-APP] - ${nowStr} - ${request.noteMessage.trim()}`;
    mockState.logs.push(
      `[INFO] Mock synced deal #${request.dealId} to Odoo (stage=${request.targetStageId ?? "unchanged"})`,
    );
    return {
      dealId: request.dealId,
      mailMessageId: Math.floor(600000 + Math.random() * 90000),
      stageUpdated: request.targetStageId !== null,
      targetStageId: request.targetStageId,
      formattedNote,
    };
  },
};
