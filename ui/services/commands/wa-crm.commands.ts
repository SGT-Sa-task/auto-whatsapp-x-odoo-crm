import { invokeCommand, isTauriRuntime } from "@/services/plugins/tauri";
import type {
  WaCheckerConfig,
  WaCrmDealFilter,
  WaCrmLead,
  WaCrmMetadata,
  WaGuardDealResult,
  WaSendOutreachRequest,
  WaSendOutreachResult,
  WaSyncOdooRequest,
  WaSyncOdooResult,
  WaVerifyItem,
} from "@/types/wa-crm.types";
import { mockCommands } from "./mock";

export async function loadWaCrmMetadata(): Promise<WaCrmMetadata> {
  if (!isTauriRuntime()) {
    return mockCommands.loadWaCrmMetadata();
  }
  return invokeCommand("wa_crm_load_metadata");
}

export async function fetchWaCrmDeals(
  filter: WaCrmDealFilter,
): Promise<WaCrmLead[]> {
  if (!isTauriRuntime()) {
    return mockCommands.fetchWaCrmDeals(filter);
  }
  return invokeCommand("wa_crm_fetch_deals", { filter });
}

export async function verifyWaCrmNumbers(
  numbers: string[],
  config: WaCheckerConfig,
): Promise<WaVerifyItem[]> {
  if (!isTauriRuntime()) {
    return mockCommands.verifyWaCrmNumbers(numbers, config);
  }
  return invokeCommand("wa_crm_verify_numbers", { numbers, config });
}

export async function guardWaCrmDeal(
  dealId: number,
  allowedStageIds: number[],
  onlyMyDeals: boolean,
): Promise<WaGuardDealResult> {
  if (!isTauriRuntime()) {
    return mockCommands.guardWaCrmDeal(dealId, allowedStageIds, onlyMyDeals);
  }
  return invokeCommand("wa_crm_guard_deal", {
    dealId,
    allowedStageIds,
    onlyMyDeals,
  });
}

export async function sendWaCrmOutreach(
  request: WaSendOutreachRequest,
): Promise<WaSendOutreachResult> {
  if (!isTauriRuntime()) {
    return mockCommands.sendWaCrmOutreach(request);
  }
  return invokeCommand("wa_crm_send_outreach", { request });
}

export async function syncWaCrmOutreachOdoo(
  request: WaSyncOdooRequest,
): Promise<WaSyncOdooResult> {
  if (!isTauriRuntime()) {
    return mockCommands.syncWaCrmOutreachOdoo(request);
  }
  return invokeCommand("wa_crm_sync_outreach_odoo", { request });
}
