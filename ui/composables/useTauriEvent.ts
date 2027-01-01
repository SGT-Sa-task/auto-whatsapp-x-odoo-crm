import { listenEvent } from "@/services/plugins";
import type { TauriEventMap, UnlistenFn } from "@/types/ipc.types";
import { onMounted, onUnmounted } from "vue";

/**
 * Subscribes to a typed Tauri backend event on mount and automatically
 * cleans up the listener on unmount (even if unmounted before registration resolves).
 */
export function useTauriEvent<K extends keyof TauriEventMap>(
  eventName: K,
  handler: (payload: TauriEventMap[K]) => void,
): { stop: () => void } {
  let unlisten: UnlistenFn | null = null;
  let disposed = false;

  const stop = () => {
    disposed = true;
    if (unlisten) {
      unlisten();
      unlisten = null;
    }
  };

  onMounted(async () => {
    try {
      const fn = await listenEvent(eventName, handler);
      if (disposed) {
        fn();
        return;
      }
      unlisten = fn;
    } catch {
      // Ignore listener registration failure outside Tauri runtime
    }
  });

  onUnmounted(stop);

  return { stop };
}
