import { invokeCommand, isTauriRuntime } from '@/services/plugins/tauri';
import type { ClientStatus, ConnectionConfig, HealthCheckResult } from '@/types/models';
import { mockCommands } from './mock';

export async function getClientStatus(): Promise<ClientStatus> {
  if (!isTauriRuntime()) {
    return mockCommands.getClientStatus();
  }
  return invokeCommand('get_client_status');
}

export async function getConnectionConfig(): Promise<ConnectionConfig> {
  if (!isTauriRuntime()) {
    return mockCommands.getConnectionConfig();
  }
  return invokeCommand('get_connection_config');
}

export async function saveConnectionConfig(config: ConnectionConfig): Promise<ConnectionConfig> {
  if (!isTauriRuntime()) {
    return mockCommands.saveConnectionConfig(config);
  }
  return invokeCommand('save_connection_config', { config });
}

export async function testConnection(): Promise<HealthCheckResult> {
  if (!isTauriRuntime()) {
    return mockCommands.testConnection();
  }
  return invokeCommand('test_connection');
}
