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
};
