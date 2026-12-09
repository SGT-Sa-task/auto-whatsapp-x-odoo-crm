import {
  checkWhatsappNumber,
  fetchOdooDeals,
  sendCrmDealMessage,
  testOdooConnection,
  updateOdooDealResult,
} from '@/services/commands';
import { useCrmStore } from '@/stores/crm.store';
import { useUiStore } from '@/stores/ui.store';
import type { CrmRunState } from '@/types/crm.types';
import { formatIpcError } from '@/utils/format.utils';
import { getRandomDelayMs, renderDealTemplate } from '@/utils/crm.utils';

// Giữ trạng thái điều khiển ở cấp module để Pause/Resume/Cancel vẫn hoạt động kể cả khi chuyển tab.
let cancelRequested = false;
let activeModeBeforePause: Exclude<CrmRunState, 'idle' | 'paused'> | null = null;
let resumeResolver: (() => void) | null = null;

/**
 * Chờ nếu pipeline đang tạm dừng; trả về `false` nếu người dùng bấm Cancel.
 */
async function waitIfPausedOrCancelled(store: ReturnType<typeof useCrmStore>): Promise<boolean> {
  if (cancelRequested) return false;
  if (store.runState === 'paused') {
    await new Promise<void>((resolve) => {
      resumeResolver = resolve;
    });
  }
  return !cancelRequested;
}

/**
 * Ngủ theo delay ngẫu nhiên nhưng chia nhịp 200ms để phản hồi Pause/Cancel tức thì.
 */
async function interruptibleDelay(
  ms: number,
  store: ReturnType<typeof useCrmStore>,
): Promise<boolean> {
  const stepMs = 200;
  let elapsed = 0;
  while (elapsed < ms) {
    const canContinue = await waitIfPausedOrCancelled(store);
    if (!canContinue) return false;
    const chunk = Math.min(stepMs, ms - elapsed);
    await new Promise((r) => setTimeout(r, chunk));
    elapsed += chunk;
  }
  return waitIfPausedOrCancelled(store);
}

/**
 * Composable điều phối toàn bộ luồng Auto Odoo CRM Deal:
 * kết nối Odoo, tải Deals, check hàng loạt WhatsApp, gửi tin & sync ngược về Odoo.
 */
export function useCrmPipeline() {
  const crmStore = useCrmStore();
  const uiStore = useUiStore();

  async function testConnection(): Promise<boolean> {
    crmStore.isTestingOdoo = true;
    try {
      const res = await testOdooConnection(crmStore.odooConfig);
      crmStore.odooConnected = res.ok;
      crmStore.odooStatusMessage = res.message;
      if (res.ok) {
        if (res.stages?.length) crmStore.stages = res.stages;
        if (res.areas?.length) crmStore.areas = res.areas;
        if (res.campaignNodes) crmStore.campaignNodes = res.campaignNodes;
      }
      crmStore.appendLog(res.ok ? `Odoo OK: ${res.message}` : `Odoo ERR: ${res.message}`);
      uiStore.setFeedback(res.message, !res.ok);
      return res.ok;
    } catch (err) {
      const msg = formatIpcError(err);
      crmStore.odooConnected = false;
      crmStore.odooStatusMessage = msg;
      crmStore.appendLog(`Odoo ERR: ${msg}`);
      uiStore.setFeedback(msg, true);
      return false;
    } finally {
      crmStore.isTestingOdoo = false;
    }
  }

  async function loadDeals(): Promise<void> {
    crmStore.isLoadingDeals = true;
    crmStore.dealsError = null;
    try {
      const list = await fetchOdooDeals(crmStore.odooConfig, crmStore.dealFilter);
      crmStore.setDeals(list);
      crmStore.appendLog(`Đã tải ${list.length} CRM Deals từ Odoo.`);
      uiStore.setFeedback(`Loaded ${list.length} CRM Deals`);
    } catch (err) {
      const msg = formatIpcError(err);
      crmStore.dealsError = msg;
      crmStore.appendLog(`Load Deals ERR: ${msg}`);
      uiStore.setFeedback(msg, true);
    } finally {
      crmStore.isLoadingDeals = false;
    }
  }

  async function runBulkCheck(): Promise<void> {
    if (crmStore.isPipelineBusy) return;

    const targets = crmStore.selectedDeals;
    if (targets.length === 0) {
      uiStore.setFeedback('Vui lòng chọn ít nhất 1 Deal để check WhatsApp.', true);
      return;
    }
    if (crmStore.pipelineConfig.selectedInstances.length === 0) {
      uiStore.setFeedback('Vui lòng chọn ít nhất 1 WhatsApp Instance để thực thi.', true);
      return;
    }

    crmStore.autoAssignInstances(false);
    cancelRequested = false;
    activeModeBeforePause = 'running_check';
    crmStore.runState = 'running_check';
    crmStore.resetProgress(targets.length);
    crmStore.appendLog(`Bắt đầu Bulk Check WhatsApp cho ${targets.length} Deals...`);

    try {
      for (let i = 0; i < targets.length; i++) {
        const canContinue = await waitIfPausedOrCancelled(crmStore);
        if (!canContinue) break;

        const deal = targets[i];
        const instance = deal.assignedInstance || crmStore.pipelineConfig.selectedInstances[0];

        if (!deal.normalizedPhone) {
          crmStore.updateDeal(deal.id, {
            waStatus: 'no_phone',
            lastError: 'Thiếu số điện thoại',
          });
          crmStore.progress.processed += 1;
          crmStore.progress.failed += 1;
          continue;
        }

        crmStore.updateDeal(deal.id, { waStatus: 'checking', lastError: null });
        try {
          const res = await checkWhatsappNumber(instance, deal.normalizedPhone);
          crmStore.updateDeal(deal.id, {
            waStatus: res.exists ? 'valid' : 'invalid',
            lastError: res.exists ? null : (res.message ?? 'Không có tài khoản WhatsApp'),
            updatedAt: new Date().toISOString(),
          });
          crmStore.progress.processed += 1;
          if (res.exists) {
            crmStore.progress.succeeded += 1;
          } else {
            crmStore.progress.failed += 1;
          }
        } catch (err) {
          crmStore.updateDeal(deal.id, {
            waStatus: 'error',
            lastError: formatIpcError(err),
          });
          crmStore.progress.processed += 1;
          crmStore.progress.failed += 1;
        }

        if (i < targets.length - 1) {
          const delayMs = getRandomDelayMs(
            crmStore.pipelineConfig.delayMinSec,
            crmStore.pipelineConfig.delayMaxSec,
          );
          const stayed = await interruptibleDelay(delayMs, crmStore);
          if (!stayed) break;
        }
      }

      crmStore.appendLog(
        cancelRequested
          ? 'Đã hủy Bulk Check WhatsApp.'
          : `Hoàn tất Bulk Check: ${crmStore.progress.succeeded}/${crmStore.progress.total} số hợp lệ.`,
      );
    } finally {
      crmStore.runState = 'idle';
      activeModeBeforePause = null;
      resumeResolver = null;
    }
  }

  async function runBulkSendAndSync(): Promise<void> {
    if (crmStore.isPipelineBusy) return;

    const targets = crmStore.selectedValidDeals;
    if (targets.length === 0) {
      uiStore.setFeedback('Không có Deal hợp lệ (Valid WA) nào được chọn để gửi.', true);
      return;
    }
    if (!crmStore.pipelineConfig.messageTemplate.trim()) {
      uiStore.setFeedback('Nội dung Template tin nhắn đang trống.', true);
      return;
    }

    cancelRequested = false;
    activeModeBeforePause = 'running_send';
    crmStore.runState = 'running_send';
    crmStore.resetProgress(targets.length);
    crmStore.appendLog(`Bắt đầu gửi tin & đồng bộ Odoo cho ${targets.length} Deals...`);

    try {
      for (let i = 0; i < targets.length; i++) {
        const canContinue = await waitIfPausedOrCancelled(crmStore);
        if (!canContinue) break;

        const deal = targets[i];
        const instance = deal.assignedInstance || crmStore.pipelineConfig.selectedInstances[0];
        const messageText = renderDealTemplate(crmStore.pipelineConfig.messageTemplate, deal);

        crmStore.updateDeal(deal.id, { sendStatus: 'sending', lastError: null });
        try {
          await sendCrmDealMessage(instance, deal.normalizedPhone, messageText);
          crmStore.updateDeal(deal.id, {
            sendStatus: 'sent',
            updatedAt: new Date().toISOString(),
          });

          if (crmStore.pipelineConfig.syncNoteToOdoo) {
            const targetStageId = crmStore.pipelineConfig.targetStageIdOnSuccess;
            const targetStage = crmStore.stages.find((s) => s.id === targetStageId);
            const note = `[Auto-WhatsApp via ${instance}] Đã gửi tin tới ${deal.normalizedPhone}`;
            await updateOdooDealResult(crmStore.odooConfig, deal.id, note, targetStageId);
            crmStore.updateDeal(deal.id, {
              sendStatus: 'synced',
              stageId: targetStage?.id ?? deal.stageId,
              stageName: targetStage?.name ?? deal.stageName,
              updatedAt: new Date().toISOString(),
            });
          }

          crmStore.progress.processed += 1;
          crmStore.progress.succeeded += 1;
        } catch (err) {
          crmStore.updateDeal(deal.id, {
            sendStatus: 'failed',
            lastError: formatIpcError(err),
          });
          crmStore.progress.processed += 1;
          crmStore.progress.failed += 1;
        }

        if (i < targets.length - 1) {
          const delayMs = getRandomDelayMs(
            crmStore.pipelineConfig.delayMinSec,
            crmStore.pipelineConfig.delayMaxSec,
          );
          const stayed = await interruptibleDelay(delayMs, crmStore);
          if (!stayed) break;
        }
      }

      crmStore.appendLog(
        cancelRequested
          ? 'Đã hủy luồng gửi tin & sync Odoo.'
          : `Hoàn tất gửi tin: ${crmStore.progress.succeeded}/${crmStore.progress.total} thành công.`,
      );
    } finally {
      crmStore.runState = 'idle';
      activeModeBeforePause = null;
      resumeResolver = null;
    }
  }

  function pausePipeline(): void {
    if (crmStore.runState === 'running_check' || crmStore.runState === 'running_send') {
      activeModeBeforePause = crmStore.runState;
      crmStore.runState = 'paused';
      crmStore.appendLog('Đã tạm dừng pipeline.');
    }
  }

  function resumePipeline(): void {
    if (crmStore.runState === 'paused' && activeModeBeforePause) {
      crmStore.runState = activeModeBeforePause;
      crmStore.appendLog('Tiếp tục chạy pipeline...');
      resumeResolver?.();
      resumeResolver = null;
    }
  }

  function cancelPipeline(): void {
    if (crmStore.isPipelineBusy) {
      cancelRequested = true;
      crmStore.appendLog('Đang hủy pipeline...');
      resumeResolver?.();
      resumeResolver = null;
    }
  }

  return {
    testConnection,
    loadDeals,
    runBulkCheck,
    runBulkSendAndSync,
    pausePipeline,
    resumePipeline,
    cancelPipeline,
  };
}
