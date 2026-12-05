import { onMounted, onUnmounted } from 'vue';

/**
 * Runs a callback on a fixed interval while the component is mounted,
 * automatically clearing the timer on unmount.
 */
export function usePolling(
  callback: () => void | Promise<void>,
  intervalMs: number,
  immediate = false,
): { stop: () => void } {
  let timerId: ReturnType<typeof setInterval> | null = null;

  const stop = () => {
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
  };

  onMounted(() => {
    if (immediate) {
      void callback();
    }
    timerId = setInterval(() => {
      void callback();
    }, intervalMs);
  });

  onUnmounted(stop);

  return { stop };
}
