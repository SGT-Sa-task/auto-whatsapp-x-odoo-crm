import type {
  CrmDeal,
  OdooConnectionConfig,
  OdooDealFilter,
  OdooTestResult,
  WaCheckResult,
} from '@/types/crm.types';
import type {
  ClientStatus,
  ConnectionConfig,
  ConnectInstanceResponse,
  CreateInstanceResponse,
  EvolutionInstanceItem,
  GenericEvolutionResponse,
  HealthCheckResult,
  InstanceStateResponse,
  RecentLogs,
} from '@/types/models';
import { ENV_LOCAL_DOCKER } from '@/types/models';
import { normalizePhoneNumber } from '@/utils/crm.utils';

const mockState: {
  config: ConnectionConfig;
  instances: EvolutionInstanceItem[];
  logs: string[];
} = {
  config: {
    server_url: 'http://127.0.0.1:8080',
    api_key: '',
    profile_name: 'Local Docker',
    environment: ENV_LOCAL_DOCKER,
  },
  instances: [
    { name: 'main-office', connectionStatus: 'open' },
    { name: 'support-desk', connectionStatus: 'connecting' },
  ],
  logs: [
    '[INFO] Browser preview mode active (Tauri IPC mocked)',
    '[INFO] Ready for UI testing without Desktop Shell',
  ],
};

function buildMockStatus(connected = false, authenticated = false): ClientStatus {
  return {
    connected,
    authenticated,
    server_url: mockState.config.server_url,
    profile_name: mockState.config.profile_name,
    environment: mockState.config.environment,
    has_api_key: mockState.config.api_key.trim().length > 0,
    server_version: connected ? '2.2.3-mock' : null,
    latency_ms: connected ? 12 : null,
    message: authenticated
      ? 'Connected (Browser Mock)'
      : connected
        ? 'Reachable (Enter API key in mock)'
        : 'Browser Preview Mode (Tauri IPC mocked)',
    paths: {
      dev_mode: true,
      config_dir: '~/.local/share/AutoWhatsApp/config (mock)',
      logs_dir: '~/.local/share/AutoWhatsApp/logs (mock)',
      temp_dir: '~/.local/share/AutoWhatsApp/temp (mock)',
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
      version: '2.2.3-mock',
      latency_ms: 14,
      message: authenticated
        ? 'Connected to Evolution API (Browser Mock)'
        : 'Server reachable, but API key is empty (Browser Mock)',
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
      throw new Error('Instance name cannot be empty');
    }
    mockState.instances.push({ name: clean, connectionStatus: 'connecting' });
    mockState.logs.push(`[INFO] Created mock instance '${clean}'`);
    return {
      instance: { instanceName: clean, status: 'connecting' },
      qrcode: { pairingCode: 'MOCK-PAIR-1234', code: `mock-qr-${clean}` },
    };
  },

  connectInstance(instanceName: string): ConnectInstanceResponse {
    return {
      pairingCode: 'MOCK-PAIR-1234',
      code: `mock-qr-${instanceName.trim()}`,
    };
  },

  getInstanceStatus(instanceName: string): InstanceStateResponse {
    const found = mockState.instances.find((item) => item.name === instanceName.trim());
    return {
      instance: {
        instanceName: instanceName.trim(),
        state: found?.connectionStatus ?? 'close',
      },
    };
  },

  logoutInstance(instanceName: string): GenericEvolutionResponse {
    const found = mockState.instances.find((item) => item.name === instanceName.trim());
    if (found) {
      found.connectionStatus = 'close';
    }
    return { status: 'SUCCESS', instance: instanceName.trim() };
  },

  deleteInstance(instanceName: string): GenericEvolutionResponse {
    mockState.instances = mockState.instances.filter((item) => item.name !== instanceName.trim());
    return { status: 'DELETED', instance: instanceName.trim() };
  },

  sendTestMessage(instanceName: string, number: string, text: string): GenericEvolutionResponse {
    mockState.logs.push(`[INFO] Mock sent message via '${instanceName}' to '${number}'`);
    return {
      mock: true,
      instanceName,
      number,
      text,
      status: 'PENDING',
    };
  },

  getRecentLogs(maxLines = 100): RecentLogs {
    return {
      shell: mockState.logs.slice(-maxLines).join('\n'),
    };
  },

  openLogsFolder(): void {
    mockState.logs.push('[INFO] open_logs_folder invoked (no-op in browser)');
  },

  quitApp(): void {
    mockState.logs.push('[INFO] quit_app invoked (no-op in browser)');
  },

  async testOdooConnection(config: OdooConnectionConfig): Promise<OdooTestResult> {
    await new Promise((r) => setTimeout(r, 250));
    if (!config.url.trim().startsWith('https://')) {
      return {
        ok: false,
        message: 'Odoo URL bắt buộc sử dụng https:// theo quy chuẩn bảo mật',
      };
    }
    if (!config.apiKey.trim()) {
      return {
        ok: false,
        message: 'Thiếu API Key Odoo (Bearer Token)',
      };
    }
    mockState.logs.push(
      `[INFO] Odoo /json/2 mock connected: ${config.url}${config.database ? ` (db=${config.database})` : ''}`,
    );
    return {
      ok: true,
      message: `Kết nối Odoo /json/2 thành công (${config.database || 'auto-db'} - Mock)`,
      uid: 42,
      userDisplayName: config.username || 'Demo Sales',
      stages: [
        { id: 1, name: '1.Cơ hội', sequence: 1 },
        { id: 2, name: '2.Đã tương tác', sequence: 2 },
        { id: 3, name: '3.Báo giá', sequence: 3 },
        { id: 4, name: '4.Tạo nhóm - đang hẹn', sequence: 4 },
      ],
      areas: [
        { key: 'new', label: 'New' },
        { key: 'social', label: 'Social' },
        { key: 'old', label: 'Old' },
      ],
      campaignNodes: [
        { id: 15, name: 'SEMICON SEA 2026' },
        { id: 22, name: 'Vietbuild HCM 2026' },
      ],
    };
  },

  async fetchOdooDeals(
    _config: OdooConnectionConfig,
    filter: OdooDealFilter,
  ): Promise<CrmDeal[]> {
    await new Promise((r) => setTimeout(r, 300));
    const sampleRaw = [
      { id: 19253, name: 'Ecobubble Equipment Sdn Bhd', partnerName: 'Ecobubble Equipment Sdn Bhd', customerName: 'Hanson', email: 'hanson@ecobubble.my', phone: '+60 12-345 6789', countryPhoneCode: 60, stageId: 1, stageName: '1.Cơ hội', booth: '1102', expectedRevenue: 45000000 },
      { id: 19254, name: 'Gia hạn bảo trì - Hoàng Long', partnerName: 'Công ty Hoàng Long', customerName: 'Trần Hoàng Long', email: 'long@hoanglong.vn', phone: '0912345678', countryPhoneCode: 84, stageId: 2, stageName: '2.Đã tương tác', booth: '', expectedRevenue: 18500000 },
      { id: 19255, name: 'Tư vấn tích hợp ERP - Thu Hà', partnerName: 'Minh Hà Tech', customerName: 'Lê Thu Hà', email: 'ha@minhha.vn', phone: '0987654000', countryPhoneCode: 84, stageId: 1, stageName: '1.Cơ hội', booth: '204', expectedRevenue: 62000000 },
      { id: 19256, name: 'Mua thêm 20 License - Đức Thịnh', partnerName: 'Đức Thịnh Corp', customerName: 'Phạm Đức Thịnh', email: 'thinh@ducthinh.vn', phone: '', countryPhoneCode: 84, stageId: 1, stageName: '1.Cơ hội', booth: '', expectedRevenue: 12000000 },
      { id: 19257, name: 'Hợp đồng đại lý miền Nam', partnerName: 'Quốc Bảo Trading', customerName: 'Võ Quốc Bảo', email: 'bao@quocbao.vn', phone: '0933445566', countryPhoneCode: 84, stageId: 3, stageName: '3.Báo giá', booth: '', expectedRevenue: 120000000 },
      { id: 19258, name: 'Nâng cấp gói Pro - Lan Phương', partnerName: 'Lan Phương Co', customerName: 'Đặng Lan Phương', email: 'phuong@lanphuong.vn', phone: '0944556600', countryPhoneCode: 84, stageId: 2, stageName: '2.Đã tương tác', booth: '315', expectedRevenue: 24000000 },
      { id: 19259, name: 'Triển khai chuỗi bán lẻ - Hải Nam', partnerName: 'Hải Nam Retail', customerName: 'Bùi Hải Nam', email: 'nam@hainam.vn', phone: '0977889911', countryPhoneCode: 84, stageId: 1, stageName: '1.Cơ hội', booth: '408', expectedRevenue: 85000000 },
      { id: 19260, name: 'Đào tạo nội bộ CRM - Mỹ Linh', partnerName: 'Mỹ Linh Edu', customerName: 'Hoàng Mỹ Linh', email: 'linh@mylinh.vn', phone: '0966112233', countryPhoneCode: 84, stageId: 3, stageName: '3.Báo giá', booth: '', expectedRevenue: 15000000 },
    ];

    const filtered = filter.stageId
      ? sampleRaw.filter((d) => d.stageId === filter.stageId)
      : sampleRaw;

    mockState.logs.push(`[INFO] Loaded ${filtered.length} mock Odoo CRM deals`);
    return filtered.map((d) => ({
      ...d,
      normalizedPhone: normalizePhoneNumber(d.phone, d.countryPhoneCode),
      selected: true,
      assignedInstance: '',
      waStatus: d.phone ? 'unchecked' : 'no_phone',
      sendStatus: 'idle',
      lastError: d.phone ? null : 'Thiếu số điện thoại trên Odoo Deal',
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
      return { exists: false, message: 'Số điện thoại rỗng hoặc không hợp lệ' };
    }
    // Quy ước mock: số kết thúc bằng '000' hoặc '600' giả lập chưa đăng ký WhatsApp
    const exists = !normalized.endsWith('000') && !normalized.endsWith('600');
    mockState.logs.push(
      `[INFO] Mock check WA (${instanceName}): ${normalized} -> ${exists ? 'VALID' : 'NO_WA'}`,
    );
    return exists
      ? { exists: true, jid: `${normalized}@s.whatsapp.net` }
      : { exists: false, message: 'Số chưa đăng ký WhatsApp (Mock)' };
  },

  async sendCrmDealMessage(
    instanceName: string,
    phone: string,
    text: string,
  ): Promise<GenericEvolutionResponse> {
    await new Promise((r) => setTimeout(r, 250));
    mockState.logs.push(`[INFO] Mock CRM send via '${instanceName}' to '${phone}'`);
    return {
      mock: true,
      instanceName,
      phone,
      text,
      status: 'SENT',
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
      `[INFO] Mock Odoo deal #${dealId} updated${targetStageId ? ` -> stage_id=${targetStageId}` : ''}`,
    );
    return {
      ok: true,
      message: targetStageId
        ? `Đã ghi log & chuyển stage_id=${targetStageId} (Mock)`
        : 'Đã ghi log vào Odoo Deal (Mock)',
    };
  },
};
