import { verifyWaCrmNumbers } from "@/services/commands/wa-crm.commands";
import { useUiStore } from "@/stores/ui.store";
import { useWaCrmStore } from "@/stores/wa-crm.store";
import { formatIpcError } from "@/utils/format.utils";
import { ref } from "vue";

const BATCH_SIZE = 20;

export function useWaCrmVerify() {
  const waCrmStore = useWaCrmStore();
  const uiStore = useUiStore();

  const verifyError = ref<string | null>(null);
  let cancelRequested = false;
  let resumeResolver: (() => void) | null = null;

  async function waitIfPausedOrCancelled(): Promise<boolean> {
    if (cancelRequested) return false;
    if (waCrmStore.verifyRunState === "paused") {
      await new Promise<void>((resolve) => {
        resumeResolver = resolve;
      });
    }
    return !cancelRequested;
  }

  function pauseVerify(): void {
    if (waCrmStore.verifyRunState === "running") {
      waCrmStore.verifyRunState = "paused";
      uiStore.setFeedback("Đã tạm dừng kiểm tra số WhatsApp");
    }
  }

  function resumeVerify(): void {
    if (waCrmStore.verifyRunState === "paused") {
      waCrmStore.verifyRunState = "running";
      resumeResolver?.();
      resumeResolver = null;
      uiStore.setFeedback("Tiếp tục kiểm tra số WhatsApp");
    }
  }

  function cancelVerify(): void {
    if (waCrmStore.verifyRunState !== "idle") {
      cancelRequested = true;
      resumeResolver?.();
      resumeResolver = null;
      uiStore.setFeedback("Đang hủy kiểm tra số WhatsApp...");
    }
  }

  async function runBulkVerifyNumbers(): Promise<void> {
    if (waCrmStore.verifyRunState !== "idle") return;

    const targets = waCrmStore.selectedDeals.filter(
      (d) => d.phone.trim().length > 0,
    );
    if (targets.length === 0) {
      verifyError.value =
        "Chưa có Deal nào được chọn và có số điện thoại hợp lệ.";
      return;
    }

    const fallbackInstance =
      waCrmStore.checkerConfig.evolutionInstance.trim() ||
      waCrmStore.selectedInstances[0] ||
      "";

    if (
      waCrmStore.checkerConfig.primaryProvider === "evolution" &&
      !fallbackInstance
    ) {
      verifyError.value =
        "Vui lòng chọn ít nhất 1 WhatsApp Instance khi dùng Evolution làm kênh chính.";
      return;
    }

    verifyError.value = null;
    cancelRequested = false;
    waCrmStore.verifyRunState = "running";
    waCrmStore.verifyProgress = { done: 0, total: targets.length };

    try {
      for (let i = 0; i < targets.length; i += BATCH_SIZE) {
        const ok = await waitIfPausedOrCancelled();
        if (!ok) break;

        const batch = targets.slice(i, i + BATCH_SIZE);
        const phones = batch.map((d) => d.phone.trim());
        const batchInstance =
          batch.find((d) => d.assignedInstance)?.assignedInstance ||
          fallbackInstance;

        const items = await verifyWaCrmNumbers(phones, {
          ...waCrmStore.checkerConfig,
          evolutionInstance: batchInstance,
        });

        waCrmStore.applyVerifyResults(items);
        waCrmStore.verifyProgress.done = Math.min(
          i + batch.length,
          targets.length,
        );
      }

      if (cancelRequested) {
        uiStore.setFeedback(
          `Đã hủy kiểm tra (${waCrmStore.verifyProgress.done}/${targets.length} số)`,
        );
      } else {
        uiStore.setFeedback(
          `Hoàn tất kiểm tra ${targets.length} số WhatsApp`,
        );
      }
    } catch (err) {
      const msg = formatIpcError(err);
      verifyError.value = msg;
      uiStore.setFeedback(msg, true);
    } finally {
      waCrmStore.verifyRunState = "idle";
      resumeResolver = null;
    }
  }

  return {
    verifyError,
    runBulkVerifyNumbers,
    pauseVerify,
    resumeVerify,
    cancelVerify,
  };
}
