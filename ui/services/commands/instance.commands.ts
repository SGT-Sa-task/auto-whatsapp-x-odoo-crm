import { invokeCommand, isTauriRuntime } from '@/services/plugins/tauri';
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
  return invokeCommand('list_instances');
}

export async function createInstance(
  instanceName: string,
  qrcode = true,
): Promise<CreateInstanceResponse> {
  if (!isTauriRuntime()) {
    return mockCommands.createInstance(instanceName);
  }
  return invokeCommand('create_instance', { instanceName, qrcode });
}

export async function connectInstance(instanceName: string): Promise<ConnectInstanceResponse> {
  if (!isTauriRuntime()) {
    return mockCommands.connectInstance(instanceName);
  }
  return invokeCommand('connect_instance', { instanceName });
}

export async function getInstanceStatus(instanceName: string): Promise<InstanceStateResponse> {
  if (!isTauriRuntime()) {
    return mockCommands.getInstanceStatus(instanceName);
  }
  return invokeCommand('get_instance_status', { instanceName });
}

export async function logoutInstance(instanceName: string): Promise<GenericEvolutionResponse> {
  if (!isTauriRuntime()) {
    return mockCommands.logoutInstance(instanceName);
  }
  return invokeCommand('logout_instance', { instanceName });
}

export async function deleteInstance(instanceName: string): Promise<GenericEvolutionResponse> {
  if (!isTauriRuntime()) {
    return mockCommands.deleteInstance(instanceName);
  }
  return invokeCommand('delete_instance', { instanceName });
}

export async function sendTestMessage(
  instanceName: string,
  number: string,
  text: string,
): Promise<GenericEvolutionResponse> {
  if (!isTauriRuntime()) {
    return mockCommands.sendTestMessage(instanceName, number, text);
  }
  return invokeCommand('send_test_message', { instanceName, number, text });
}
