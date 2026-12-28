import { defineStore } from "pinia";
import { ref } from "vue";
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

export const useAutoCrmDealStore = defineStore("autoCrmDeal", () => {
  const deals = ref<MockCrmLeadDeal[]>([createDefaultMockDeal()]);
  const selectedDealId = ref<number>(0);
  const messageText = ref<string>(
    "Xin chào anh/chị, đây là tin nhắn thử nghiệm từ Auto CRM Lead Deal.",
  );
  const logs = ref<AutoCrmLogItem[]>([]);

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
  }

  return {
    deals,
    selectedDealId,
    messageText,
    logs,
    addLog,
    resetMockDeal,
  };
});
