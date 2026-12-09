import { invoke as tauriInvoke } from '@tauri-apps/api/core';
import { listen as tauriListen, type EventCallback } from '@tauri-apps/api/event';
import type { Result } from '@/services/bindings.generated';
import type { TauriCommandMap, TauriEventMap, UnlistenFn } from '@/types/ipc.types';

/**
 * Unwraps a `tauri-specta` Result<T, E>, throwing the error payload if status is "error".
 */
export function unwrapSpectaResult<T, E>(res: Result<T, E>): T {
  if (res.status === 'error') {
    throw res.error;
  }
  return res.data;
}

interface TauriWindowLike {
  __TAURI_INTERNALS__?: unknown;
  __TAURI__?: unknown;
}

/**
 * Returns true when running inside the Tauri v2 Desktop WebView.
 */
export function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const win = window as unknown as TauriWindowLike;
  return Boolean(win.__TAURI_INTERNALS__ || win.__TAURI__);
}

/**
 * Typed wrapper around `@tauri-apps/api/core::invoke`.
 * Throws a clear error if called outside the Tauri runtime.
 */
export async function invokeCommand<K extends keyof TauriCommandMap>(
  command: K,
  args?: TauriCommandMap[K]['args'],
): Promise<TauriCommandMap[K]['result']> {
  if (!isTauriRuntime()) {
    throw new Error('Tauri IPC is unavailable outside the Desktop Shell.');
  }
  return tauriInvoke<TauriCommandMap[K]['result']>(
    command,
    args as Record<string, unknown> | undefined,
  );
}

/**
 * Typed wrapper around `@tauri-apps/api/event::listen`.
 * Returns a no-op unlisten function when running in a plain browser.
 */
export async function listenEvent<K extends keyof TauriEventMap>(
  eventName: K,
  handler: (payload: TauriEventMap[K]) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) {
    return () => {};
  }

  const callback: EventCallback<TauriEventMap[K]> = (event) => {
    handler(event.payload);
  };

  return tauriListen<TauriEventMap[K]>(eventName, callback);
}
