import { watch, type Ref } from 'vue';
import { load, type Store } from '@tauri-apps/plugin-store';
import { isTauriRuntime } from '@/services/plugins/tauri';

export interface StoreSyncOptions<
  TVue extends Record<string, unknown>,
  TRust extends Record<string, unknown>,
> {
  storePath?: string;
  autoSaveMs?: number;
  vueState: { [K in keyof TVue]: Ref<TVue[K]> };
  rustState?: { [K in keyof TRust]: Ref<TRust[K]> };
}

export interface StoreSyncHandle {
  init: () => Promise<void>;
  dispose: () => void;
}

/**
 * Bidirectional sync helper between Pinia reactive refs and `@tauri-apps/plugin-store`.
 * Enforces key ownership:
 * - `vueState` keys are owned by Vue (loaded on init, written on change).
 * - `rustState` keys are owned by Rust (loaded on init, updated via `onKeyChange`, never written by Vue).
 */
export function useStoreSync<
  TVue extends Record<string, unknown>,
  TRust extends Record<string, unknown> = Record<string, never>,
>(options: StoreSyncOptions<TVue, TRust>): StoreSyncHandle {
  const storePath = options.storePath ?? 'settings.json';
  const autoSaveMs = options.autoSaveMs ?? 300;

  let storeInstance: Store | null = null;
  let isSyncingFromStore = false;
  const unlistenFns: Array<() => void> = [];
  const stopWatchFns: Array<() => void> = [];

  function readFallback(key: string): unknown {
    try {
      const raw = window.localStorage.getItem(`${storePath}:${key}`);
      return raw ? JSON.parse(raw) : undefined;
    } catch {
      return undefined;
    }
  }

  function writeFallback(key: string, value: unknown): void {
    try {
      window.localStorage.setItem(`${storePath}:${key}`, JSON.stringify(value));
    } catch {
      // Ignore storage quota or SSR errors
    }
  }

  async function init(): Promise<void> {
    if (!isTauriRuntime()) {
      isSyncingFromStore = true;
      try {
        for (const key of Object.keys(options.vueState) as Array<keyof TVue & string>) {
          const val = readFallback(key);
          if (val !== undefined) {
            options.vueState[key].value = val as TVue[typeof key];
          }
        }
      } finally {
        isSyncingFromStore = false;
      }

      for (const key of Object.keys(options.vueState) as Array<keyof TVue & string>) {
        const stop = watch(
          options.vueState[key],
          (next) => {
            if (isSyncingFromStore) return;
            writeFallback(key, next);
          },
          { deep: true },
        );
        stopWatchFns.push(stop);
      }
      return;
    }

    storeInstance = await load(storePath, { autoSave: autoSaveMs, defaults: {} });

    isSyncingFromStore = true;
    try {
      for (const key of Object.keys(options.vueState) as Array<keyof TVue & string>) {
        const stored = await storeInstance.get<TVue[typeof key]>(key);
        if (stored !== undefined && stored !== null) {
          options.vueState[key].value = stored;
        }
      }

      if (options.rustState) {
        for (const key of Object.keys(options.rustState) as Array<keyof TRust & string>) {
          const stored = await storeInstance.get<TRust[typeof key]>(key);
          if (stored !== undefined && stored !== null) {
            options.rustState[key].value = stored;
          }
        }
      }
    } finally {
      isSyncingFromStore = false;
    }

    // Watch Vue-owned keys and persist to Tauri Store
    for (const key of Object.keys(options.vueState) as Array<keyof TVue & string>) {
      const stop = watch(
        options.vueState[key],
        async (next) => {
          if (isSyncingFromStore || !storeInstance) return;
          await storeInstance.set(key, next);
        },
        { deep: true },
      );
      stopWatchFns.push(stop);
    }

    // Listen to Rust-owned keys via onKeyChange (read-only on Vue side)
    if (options.rustState) {
      for (const key of Object.keys(options.rustState) as Array<keyof TRust & string>) {
        const unlisten = await storeInstance.onKeyChange<TRust[typeof key]>(key, (next) => {
          if (next === undefined || next === null) return;
          isSyncingFromStore = true;
          try {
            options.rustState![key].value = next;
          } finally {
            isSyncingFromStore = false;
          }
        });
        unlistenFns.push(unlisten);
      }
    }
  }

  function dispose(): void {
    for (const stop of stopWatchFns) stop();
    for (const unlisten of unlistenFns) unlisten();
    stopWatchFns.length = 0;
    unlistenFns.length = 0;
  }

  return { init, dispose };
}
