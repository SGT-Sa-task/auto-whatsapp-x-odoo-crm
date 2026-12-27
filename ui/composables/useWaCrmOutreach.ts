import {
  guardWaCrmDeal,
  sendWaCrmOutreach,
  syncWaCrmOutreachOdoo,
} from "@/services/commands/wa-crm.commands";
import { useUiStore } from "@/stores/ui.store";
import { useWaCrmStore } from "@/stores/wa-crm.store";
import type { WaCrmDealRow } from "@/types/wa-crm.types";
import { formatIpcError } from "@/utils/format.utils";
import { renderTemplateMessage } from "@/utils/wa-crm-template.utils";
import { ref } from "vue";

export function useWaCrmOutreach() {
  const waCrmStore = useWaCrmStore();
  const uiStore = useUiStore();

  const outreachError = ref<string | null>(null);
  let cancelRequested = false;
  let resumeResolver: (() => void) | null = null;

  async function waitIfPausedOrCancelled(): Promise<boolean> {
    if (cancelRequested) return false;
    if (waCrmStore.outreachRunState === "paused") {
      await new Promise<void>((resolve) => {
        resumeResolver = resolve;
      });
    }
    return !cancelRequested;
  }

  async function interruptibleDelay(totalMs: number): Promise<boolean> {
    const stepMs = 200;
    let elapsed = 0;
    while (elapsed < totalMs) {
      const ok = await waitIfPausedOrCancelled();
      if (!ok) return false;
      const chunk = Math.min(stepMs, totalMs - elapsed);
      await new Promise((r) => setTimeout(r, chunk));
      elapsed += chunk;
    }
    return !cancelRequested;
  }

  function pauseOutreach(): void {
    if (waCrmStore.outreachRunState === "running") {
      waCrmStore.outreachRunState = "paused";
      uiStore.setFeedback("Đã tạm dừng gửi tin nhắn tiếp cận");
    }
  }

  function resumeOutreach(): void {
    if (waCrmStore.outreachRunState === "paused") {
      waCrmStore.outreachRunState = "running";
      resumeResolver?.();
      resumeResolver = null;
      uiStore.setFeedback("Tiếp tục gửi tin nhắn tiếp cận");
    }
  }

  function cancelOutreach(): void {
    if (waCrmStore.outreachRunState !== "idle") {
      cancelRequested = true;
      resumeResolver?.();
      resumeResolver = null;
      uiStore.setFeedback("Đang hủy gửi tin nhắn tiếp cận...");
    }
  }

  async function runBulkOutreach(): Promise<void> {
    if (waCrmStore.outreachRunState !== "idle") return;

    const activeTemplate = waCrmStore.activeTemplate;
    if (!activeTemplate || !activeTemplate.value.trim()) {
      outreachError.value = "Vui lòng chọn hoặc nhập nội dung mẫu tin nhắn.";
      return;
    }

    const targets = waCrmStore.selectedDeals.filter((d) => {
      if (!d.phone.trim()) return false;
      if (waCrmStore.requireValidWa && d.waStatus !== "valid") return false;
      return true;
    });

    if (targets.length === 0) {
      outreachError.value = waCrmStore.requireValidWa
        ? "Chưa có Deal nào được chọn có số WhatsApp hợp lệ (VALID)."
        : "Chưa có Deal nào được chọn có số điện thoại.";
      return;
    }

    const missingInstance = targets.find((d) => !d.assignedInstance.trim());
    if (missingInstance) {
      outreachError.value =
        "Một số Deal chưa được gán WhatsApp Instance. Vui lòng chọn Instance ở thanh phía trên.";
      return;
    }

    outreachError.value = null;
    cancelRequested = false;
    waCrmStore.outreachRunState = "running";
    waCrmStore.outreachProgress = { done: 0, total: targets.length };

    let sentCount = 0;
    let failedCount = 0;
    let skippedCount = 0;

    try {
      for (let i = 0; i < targets.length; i++) {
        const ok = await waitIfPausedOrCancelled();
        if (!ok) break;

        const deal = targets[i];
        deal.outreachStatus = "sending";
        deal.outreachMessage = null;

        try {
          if (waCrmStore.guardEnabled) {
            const guard = await guardWaCrmDeal(
              deal.id,
              waCrmStore.guardStageIds,
              waCrmStore.filter.onlyMyDeals,
            );
            if (!guard.allowed) {
              deal.outreachStatus = "skipped";
              deal.outreachMessage =
                guard.reason || "Deal không đạt điều kiện Guard Odoo";
              skippedCount++;
              waCrmStore.outreachProgress.done = i + 1;
              continue;
            }
          }

          const renderedText = renderTemplateMessage(activeTemplate, deal);
          if (!renderedText.trim() && !waCrmStore.outreachMedia) {
            deal.outreachStatus = "skipped";
            deal.outreachMessage = "Nội dung tin nhắn sau render bị rỗng";
            skippedCount++;
            waCrmStore.outreachProgress.done = i + 1;
            continue;
          }

          const res = await sendWaCrmOutreach({
            instanceName: deal.assignedInstance.trim(),
            number: deal.phone.trim(),
            text: renderedText,
            media: waCrmStore.outreachMedia,
          });

          deal.outreachStatus = "sent";
          deal.outreachSentAt = new Date().toLocaleTimeString("vi-VN", {
            hour12: false,
          });
          deal.outreachMessage = res.sentWithMedia
            ? `Đã gửi (${res.instanceName}, kèm media)`
            : `Đã gửi (${res.instanceName})`;
          sentCount++;

          if (waCrmStore.autoSyncOdoo) {
            const noteMsg = res.sentWithMedia
              ? `Đã gửi WhatsApp kèm media qua ${res.instanceName}: ${renderedText}`
              : `Đã gửi WhatsApp qua ${res.instanceName}: ${renderedText}`;
            await syncSingleDealToOdoo(
              deal,
              noteMsg,
              waCrmStore.sentStageId,
            );
          }
        } catch (err) {
          deal.outreachStatus = "failed";
          deal.outreachMessage = formatIpcError(err);
          failedCount++;
        }

        waCrmStore.outreachProgress.done = i + 1;

        if (i < targets.length - 1 && waCrmStore.delaySeconds > 0) {
          const delayOk = await interruptibleDelay(
            waCrmStore.delaySeconds * 1000,
          );
          if (!delayOk) break;
        }
      }

      if (cancelRequested) {
        uiStore.setFeedback(
          `Đã hủy gửi tin (${waCrmStore.outreachProgress.done}/${targets.length})`,
        );
      } else {
        uiStore.setFeedback(
          `Hoàn tất gửi tin: ${sentCount} thành công, ${skippedCount} bỏ qua, ${failedCount} lỗi`,
          failedCount > 0,
        );
      }
    } finally {
      waCrmStore.outreachRunState = "idle";
      cancelRequested = false;
      resumeResolver = null;
    }
  }

  async function syncSingleDealToOdoo(
    deal: WaCrmDealRow,
    noteMessage: string,
    targetStageId: number | null,
  ): Promise<boolean> {
    deal.odooSyncStatus = "syncing";
    deal.odooSyncMessage = null;
    try {
      const syncRes = await syncWaCrmOutreachOdoo({
        dealId: deal.id,
        noteMessage,
        targetStageId,
      });
      deal.odooSyncStatus = "synced";
      deal.odooSyncMessage = syncRes.targetStageId
        ? `Note #${syncRes.mailMessageId ?? "--"} · Stage ${syncRes.targetStageId}`
        : `Note #${syncRes.mailMessageId ?? "--"}`;
      return true;
    } catch (err) {
      deal.odooSyncStatus = "failed";
      deal.odooSyncMessage = formatIpcError(err);
      return false;
    }
  }

  async function retrySyncDeal(deal: WaCrmDealRow): Promise<void> {
    if (deal.odooSyncStatus === "syncing") return;
    if (deal.waStatus === "invalid" || deal.waStatus === "no_phone") {
      const msg =
        deal.waMessage ||
        `Số điện thoại không có WhatsApp (${deal.phone || "trống"})`;
      const ok = await syncSingleDealToOdoo(deal, msg, waCrmStore.noWaStageId);
      uiStore.setFeedback(
        ok
          ? `Đã sync Deal #${deal.id} (Không WA -> Stage ${waCrmStore.noWaStageId})`
          : deal.odooSyncMessage || "Sync Odoo thất bại",
        !ok,
      );
      return;
    }

    const msg =
      deal.outreachMessage || `Đã gửi tin nhắn WhatsApp tới ${deal.phone}`;
    const ok = await syncSingleDealToOdoo(deal, msg, waCrmStore.sentStageId);
    uiStore.setFeedback(
      ok
        ? `Đã sync Deal #${deal.id} lên Odoo (Stage ${waCrmStore.sentStageId})`
        : deal.odooSyncMessage || "Sync Odoo thất bại",
      !ok,
    );
  }

  async function syncInvalidDealsToOdoo(): Promise<void> {
    if (waCrmStore.isSyncingInvalidOdoo) return;
    const targets = waCrmStore.deals.filter(
      (d) =>
        (d.waStatus === "invalid" || d.waStatus === "no_phone") &&
        d.odooSyncStatus !== "synced",
    );
    if (targets.length === 0) {
      uiStore.setFeedback("Không có Deal không-WA nào cần sync lên Odoo.");
      return;
    }

    waCrmStore.isSyncingInvalidOdoo = true;
    let okCount = 0;
    let failCount = 0;

    try {
      for (const deal of targets) {
        const msg =
          deal.waMessage ||
          `Số điện thoại không có WhatsApp (${deal.phone || "trống"})`;
        const ok = await syncSingleDealToOdoo(
          deal,
          msg,
          waCrmStore.noWaStageId,
        );
        if (ok) okCount++;
        else failCount++;
      }
      uiStore.setFeedback(
        `Sync Deal không WA lên Odoo (Stage ${waCrmStore.noWaStageId}): ${okCount} thành công, ${failCount} lỗi`,
        failCount > 0,
      );
    } finally {
      waCrmStore.isSyncingInvalidOdoo = false;
    }
  }

  return {
    outreachError,
    runBulkOutreach,
    pauseOutreach,
    resumeOutreach,
    cancelOutreach,
    retrySyncDeal,
    syncInvalidDealsToOdoo,
  };
}
