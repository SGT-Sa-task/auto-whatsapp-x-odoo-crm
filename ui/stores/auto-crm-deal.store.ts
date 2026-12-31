import { defineStore } from "pinia";
import { computed, ref } from "vue";
import {
  autoCrmWaOpenLogin,
  autoCrmWaSendText,
} from "@/services/commands/auto-crm-deal.commands";
import type {
  AutoCrmLogItem,
  MockCrmLeadDeal,
} from "@/types/auto-crm-deal.types";

function createDefaultMockDeal(): MockCrmLeadDeal {
  return {
    id: 0,
    name: "Mock Deal Test — WhatsApp Phase 1",
    partnerName: "Khách hàng Test",
    phone: "0896915391",
    stageName: "New (Mock)",
    isMock: true,
    waStatus: "pending",
    lastNormalizedPhone: null,
    lastError: null,
    lastSentAt: null,
  };
}

function formatError(err: unknown): string {
  if (typeof err === "object" && err !== null && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return String(err);
}

export const useAutoCrmDealStore = defineStore("autoCrmDeal", () => {
  const deals = ref<MockCrmLeadDeal[]>([createDefaultMockDeal()]);
  const selectedDealId = ref<number>(0);
  const messageText = ref<string>(
    "Xin chào anh/chị, đây là tin nhắn thử nghiệm từ Auto CRM Lead Deal.",
  );
  const logs = ref<AutoCrmLogItem[]>([]);

  const isOpeningLogin = ref(false);
  const isSending = ref(false);
  const errorMessage = ref<string | null>(null);
  const successMessage = ref<string | null>(null);

  const selectedDeal = computed(
    () =>
      deals.value.find((d) => d.id === selectedDealId.value) ??
      deals.value[0] ??
      null,
  );

  function addLog(level: "INFO" | "WARN" | "ERROR", message: string): void {
    logs.value = [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        level,
        message,
        timestamp: new Date().toLocaleTimeString(),
      },
      ...logs.value,
    ].slice(0, 80);
  }

  function resetMockDeal(): void {
    deals.value = [createDefaultMockDeal()];
    selectedDealId.value = 0;
    errorMessage.value = null;
    successMessage.value = null;
  }

  async function openWaLogin(
    profileId: string,
    profileName: string,
  ): Promise<void> {
    errorMessage.value = null;
    successMessage.value = null;
    if (!profileId) {
      errorMessage.value =
        "Chưa có Chrome Profile. Hãy tạo profile ở tab Chrome Profiles trước.";
      return;
    }

    isOpeningLogin.value = true;
    try {
      await autoCrmWaOpenLogin(profileId);
      const msg = `Đã mở WhatsApp Web bằng profile "${profileName}". Hãy quét QR nếu chưa đăng nhập.`;
      successMessage.value = msg;
      addLog("INFO", msg);
    } catch (err) {
      const msg = formatError(err);
      errorMessage.value = msg;
      addLog("ERROR", `Mở WhatsApp Web thất bại: ${msg}`);
    } finally {
      isOpeningLogin.value = false;
    }
  }

  async function sendWaToSelectedDeal(
    profileId: string,
    profileName: string,
  ): Promise<void> {
    if (isSending.value) return;
    errorMessage.value = null;
    successMessage.value = null;

    const deal = selectedDeal.value;
    if (!deal) {
      errorMessage.value = "Chưa có deal nào được chọn.";
      return;
    }
    if (!profileId) {
      errorMessage.value =
        "Chưa có Chrome Profile. Hãy tạo profile ở tab Chrome Profiles trước.";
      return;
    }
    const text = messageText.value.trim();
    if (!text) {
      errorMessage.value = "Nội dung tin nhắn không được để trống.";
      return;
    }

    isSending.value = true;
    deal.waStatus = "sending";
    deal.lastError = null;
    addLog(
      "INFO",
      `Đang gửi WhatsApp tới ${deal.phone} (profile: ${profileName})...`,
    );

    try {
      const res = await autoCrmWaSendText({
        profileId,
        phone: deal.phone,
        text,
      });

      deal.lastNormalizedPhone = res.normalizedPhone;
      if (res.status === "sent") {
        deal.waStatus = "sent";
        deal.lastSentAt = new Date().toLocaleTimeString();
        const msg = `Đã gửi thành công tới ${res.normalizedPhone ?? deal.phone}.`;
        successMessage.value = msg;
        addLog("INFO", msg);
      } else {
        deal.waStatus = "error";
        deal.lastError = res.error ?? res.errorCode ?? "Gửi thất bại";
        errorMessage.value = deal.lastError;
        addLog("ERROR", `[${res.errorCode ?? "error"}] ${deal.lastError}`);
      }
    } catch (err) {
      const msg = formatError(err);
      deal.waStatus = "error";
      deal.lastError = msg;
      errorMessage.value = msg;
      addLog("ERROR", msg);
    } finally {
      isSending.value = false;
    }
  }

  return {
    deals,
    selectedDealId,
    selectedDeal,
    messageText,
    logs,
    isOpeningLogin,
    isSending,
    errorMessage,
    successMessage,
    addLog,
    resetMockDeal,
    openWaLogin,
    sendWaToSelectedDeal,
  };
});
