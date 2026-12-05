import { listenEvent } from '@/services/plugins/tauri';
import type { TauriEventMap, UnlistenFn } from '@/types/ipc.types';
import type { ClientStatus } from '@/types/models';

export function listenTauriEvent<K extends keyof TauriEventMap>(
  eventName: K,
  handler: (payload: TauriEventMap[K]) => void,
): Promise<UnlistenFn> {
  return listenEvent(eventName, handler);
}

export function onClientStatus(handler: (status: ClientStatus) => void): Promise<UnlistenFn> {
  return listenEvent('client-status', handler);
}

export function onTestEvent(handler: (payload: string) => void): Promise<UnlistenFn> {
  return listenEvent('test-event', handler);
}
