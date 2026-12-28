import { listenEvent } from "@/services/plugins/tauri";
import type { TauriEventMap, UnlistenFn } from "@/types/ipc.types";

export function listenTauriEvent<K extends keyof TauriEventMap>(
  eventName: K,
  handler: (payload: TauriEventMap[K]) => void,
): Promise<UnlistenFn> {
  return listenEvent(eventName, handler);
}

export function onTestEvent(
  handler: (payload: string) => void,
): Promise<UnlistenFn> {
  return listenEvent("test-event", handler);
}
