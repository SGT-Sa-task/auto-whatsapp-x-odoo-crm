import { commands } from '@/services/bindings.generated';
import { isTauriRuntime, unwrapSpectaResult } from '@/services/plugins/tauri';
import type {
  CrmDeal,
  OdooConnectionConfig,
  OdooDealFilter,
  OdooTestResult,
  WaCheckResult,
} from '@/types/crm.types';
import type { GenericEvolutionResponse } from '@/types/models';
import { mockCommands } from './mock';

/**
 * Kiểm tra kết nối tới Odoo CRM (JSON-RPC / REST).
 */
export async function testOdooConnection(
  config: OdooConnectionConfig,
): Promise<OdooTestResult> {
  if (!isTauriRuntime()) {
    return mockCommands.testOdooConnection(config);
  }
  return unwrapSpectaResult(
    await commands.odooTestConnection(config),
  ) as unknown as OdooTestResult;
}

/**
 * Tải danh sách CRM Deals từ Odoo theo bộ lọc stage (nếu có).
 */
export async function fetchOdooDeals(
  config: OdooConnectionConfig,
  filter: OdooDealFilter,
): Promise<CrmDeal[]> {
  if (!isTauriRuntime()) {
    return mockCommands.fetchOdooDeals(config, filter);
  }
  return unwrapSpectaResult(
    await commands.odooFetchDeals(config, filter),
  ) as unknown as CrmDeal[];
}

/**
 * Kiểm tra một số điện thoại có tài khoản WhatsApp hợp lệ thông qua instance chỉ định.
 */
export async function checkWhatsappNumber(
  instanceName: string,
  phone: string,
): Promise<WaCheckResult> {
  if (!isTauriRuntime()) {
    return mockCommands.checkWhatsappNumber(instanceName, phone);
  }
  return unwrapSpectaResult(
    await commands.waCheckNumber(instanceName, phone),
  ) as unknown as WaCheckResult;
}

/**
 * Gửi tin nhắn WhatsApp cho một Deal thông qua instance chỉ định.
 */
export async function sendCrmDealMessage(
  instanceName: string,
  phone: string,
  text: string,
): Promise<GenericEvolutionResponse> {
  if (!isTauriRuntime()) {
    return mockCommands.sendCrmDealMessage(instanceName, phone, text);
  }
  return unwrapSpectaResult(
    await commands.waSendMessage(instanceName, phone, text),
  ) as unknown as GenericEvolutionResponse;
}

/**
 * Cập nhật kết quả xử lý (ghi note/log và/hoặc chuyển stage) về lại Odoo Deal.
 */
export async function updateOdooDealResult(
  config: OdooConnectionConfig,
  dealId: number,
  note: string,
  targetStageId?: number | null,
): Promise<{ ok: boolean; message: string }> {
  if (!isTauriRuntime()) {
    return mockCommands.updateOdooDealResult(config, dealId, note, targetStageId);
  }
  return unwrapSpectaResult(
    await commands.odooUpdateDeal(config, dealId, note, targetStageId ?? null),
  );
}
