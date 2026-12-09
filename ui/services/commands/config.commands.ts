import { commands } from '@/services/bindings.generated';
import { isTauriRuntime, unwrapSpectaResult } from '@/services/plugins/tauri';
import type { ClientStatus, ConnectionConfig, HealthCheckResult } from '@/types/models';
import { mockCommands } from './mock';

export async function getClientStatus(): Promise<ClientStatus> {
  if (!isTauriRuntime()) {
    return mockCommands.getClientStatus();
  }
  return unwrapSpectaResult(await commands.getClientStatus());
}

export async function getConnectionConfig(): Promise<ConnectionConfig> {
  if (!isTauriRuntime()) {
    return mockCommands.getConnectionConfig();
  }
  return unwrapSpectaResult(await commands.getConnectionConfig());
}

export async function saveConnectionConfig(config: ConnectionConfig): Promise<ConnectionConfig> {
  if (!isTauriRuntime()) {
    return mockCommands.saveConnectionConfig(config);
  }
  return unwrapSpectaResult(await commands.saveConnectionConfig(config));
}

export async function testConnection(): Promise<HealthCheckResult> {
  if (!isTauriRuntime()) {
    return mockCommands.testConnection();
  }
  return unwrapSpectaResult(await commands.testConnection());
}
