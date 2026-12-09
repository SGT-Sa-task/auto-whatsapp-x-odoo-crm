import { commands } from '@/services/bindings.generated';
import { isTauriRuntime, unwrapSpectaResult } from '@/services/plugins/tauri';
import type {
  ConnectInstanceResponse,
  CreateInstanceResponse,
  GenericEvolutionResponse,
  InstanceStateResponse,
  ListInstancesResponse,
} from '@/types/models';
import { mockCommands } from './mock';

export async function listInstances(): Promise<ListInstancesResponse> {
  if (!isTauriRuntime()) {
    return mockCommands.listInstances();
  }
  return unwrapSpectaResult(await commands.listInstances()) as unknown as ListInstancesResponse;
}

export async function createInstance(
  instanceName: string,
  qrcode = true,
): Promise<CreateInstanceResponse> {
  if (!isTauriRuntime()) {
    return mockCommands.createInstance(instanceName);
  }
  return unwrapSpectaResult(
    await commands.createInstance(instanceName, qrcode),
  ) as unknown as CreateInstanceResponse;
}

export async function connectInstance(instanceName: string): Promise<ConnectInstanceResponse> {
  if (!isTauriRuntime()) {
    return mockCommands.connectInstance(instanceName);
  }
  return unwrapSpectaResult(
    await commands.connectInstance(instanceName),
  ) as unknown as ConnectInstanceResponse;
}

export async function getInstanceStatus(instanceName: string): Promise<InstanceStateResponse> {
  if (!isTauriRuntime()) {
    return mockCommands.getInstanceStatus(instanceName);
  }
  return unwrapSpectaResult(
    await commands.getInstanceStatus(instanceName),
  ) as unknown as InstanceStateResponse;
}

export async function logoutInstance(instanceName: string): Promise<GenericEvolutionResponse> {
  if (!isTauriRuntime()) {
    return mockCommands.logoutInstance(instanceName);
  }
  return unwrapSpectaResult(
    await commands.logoutInstance(instanceName),
  ) as unknown as GenericEvolutionResponse;
}

export async function deleteInstance(instanceName: string): Promise<GenericEvolutionResponse> {
  if (!isTauriRuntime()) {
    return mockCommands.deleteInstance(instanceName);
  }
  return unwrapSpectaResult(
    await commands.deleteInstance(instanceName),
  ) as unknown as GenericEvolutionResponse;
}

export async function sendTestMessage(
  instanceName: string,
  number: string,
  text: string,
): Promise<GenericEvolutionResponse> {
  if (!isTauriRuntime()) {
    return mockCommands.sendTestMessage(instanceName, number, text);
  }
  return unwrapSpectaResult(
    await commands.sendTestMessage(instanceName, number, text),
  ) as unknown as GenericEvolutionResponse;
}
