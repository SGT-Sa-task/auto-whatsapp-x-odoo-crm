import { invokeCommand, isTauriRuntime } from "@/services/plugins/tauri";
import type {
  WaSendTextRequest,
  WaSendTextResult,
} from "@/types/auto-crm-deal.types";

function normalizeMockPhone(raw: string): string {
  const digits = raw.replace(/\D+/g, "");
  if (digits.startsWith("0") && digits.length >= 9 && digits.length <= 11) {
    return `84${digits.slice(1)}`;
  }
  return digits;
}

export async function autoCrmWaOpenLogin(profileId: string): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }
  return invokeCommand("auto_crm_wa_open_login", { profileId });
}

export async function autoCrmWaSendText(
  request: WaSendTextRequest,
): Promise<WaSendTextResult> {
  if (!isTauriRuntime()) {
    const normalized = normalizeMockPhone(request.phone);
    if (!normalized) {
      return {
        status: "error",
        normalizedPhone: null,
        error: "Số điện thoại không hợp lệ (mock).",
        errorCode: "invalid_phone",
      };
    }
    return {
      status: "sent",
      normalizedPhone: normalized,
      error: null,
      errorCode: null,
    };
  }
  return invokeCommand("auto_crm_wa_send_text", { request });
}
