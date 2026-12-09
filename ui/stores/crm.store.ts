import type {
  CrmDeal,
  CrmPipelineConfig,
  CrmProgress,
  CrmRunState,
  DealFilterTab,
  OdooAreaOption,
  OdooCampaignNode,
  OdooConnectionConfig,
  OdooDealFilter,
  OdooStageItem,
} from "@/types/crm.types";
import { filterDealsByTab, pickRoundRobinInstance } from "@/utils/crm.utils";
import { defineStore } from "pinia";
import { computed, ref } from "vue";

const DEFAULT_TEMPLATE =
  'Chào {customer_name}, mình liên hệ từ SaigonTrade về cơ hội "{deal_name}" (giá trị dự kiến {expected_revenue} VNĐ). Anh/Chị có tiện trao đổi thêm qua WhatsApp không ạ?';

/**
 * Pinia Store quản lý toàn bộ Canonical State của trang Auto Odoo CRM Deal.
 * State sống xuyên suốt khi chuyển đổi giữa các route/tab.
 */
export const useCrmStore = defineStore("crm", () => {
  // 1. Cấu hình, metadata & trạng thái kết nối Odoo
  const odooConfig = ref<OdooConnectionConfig>({
    url: "https://crm.example.com",
    database: "",
    username: "sales@company.vn",
    apiKey: "mock-api-key",
  });
  const odooConnected = ref(false);
  const odooStatusMessage = ref("Chưa kiểm tra kết nối Odoo");
  const isTestingOdoo = ref(false);

  const stages = ref<OdooStageItem[]>([
    { id: 1, name: "1.Cơ hội", sequence: 1 },
    { id: 2, name: "2.Đã tương tác", sequence: 2 },
    { id: 3, name: "3.Báo giá", sequence: 3 },
  ]);
  const areas = ref<OdooAreaOption[]>([
    { key: "new", label: "New" },
    { key: "social", label: "Social" },
    { key: "old", label: "Old" },
  ]);
  const campaignNodes = ref<OdooCampaignNode[]>([]);

  const dealFilter = ref<OdooDealFilter>({
    stageId: null,
    leadArea: "",
    campaignNodeId: null,
  });

  // 2. Danh sách Deals & trạng thái tải/lọc
  const deals = ref<CrmDeal[]>([]);
  const isLoadingDeals = ref(false);
  const dealsError = ref<string | null>(null);
  const activeFilterTab = ref<DealFilterTab>("all");

  // 3. Cấu hình Pipeline (chia tải instances, delay, template, sync Odoo)
  const pipelineConfig = ref<CrmPipelineConfig>({
    selectedInstances: ["main-office"],
    assignmentMode: "round_robin",
    delayMinSec: 20,
    delayMaxSec: 50,
    messageTemplate: DEFAULT_TEMPLATE,
    syncNoteToOdoo: true,
    targetStageIdOnSuccess: 2,
  });

  // 4. Trạng thái thực thi Pipeline
  const runState = ref<CrmRunState>("idle");
  const progress = ref<CrmProgress>({
    total: 0,
    processed: 0,
    succeeded: 0,
    failed: 0,
  });
  const runLogs = ref<string[]>([]);

  // Computed dẫn xuất
  const isPipelineRunning = computed(
    () =>
      runState.value === "running_check" || runState.value === "running_send",
  );
  const isPipelineBusy = computed(() => runState.value !== "idle");

  const filteredDeals = computed(() =>
    filterDealsByTab(deals.value, activeFilterTab.value),
  );

  const tabCounts = computed(() => ({
    all: deals.value.length,
    valid: filterDealsByTab(deals.value, "valid").length,
    invalid_or_error: filterDealsByTab(deals.value, "invalid_or_error").length,
    sent_or_synced: filterDealsByTab(deals.value, "sent_or_synced").length,
    failed: filterDealsByTab(deals.value, "failed").length,
  }));

  const selectedDeals = computed(() => deals.value.filter((d) => d.selected));
  const selectedValidDeals = computed(() =>
    deals.value.filter((d) => d.selected && d.waStatus === "valid"),
  );

  // Actions cập nhật state
  function setDeals(nextDeals: CrmDeal[]): void {
    deals.value = nextDeals;
    autoAssignInstances();
  }

  function updateDeal(dealId: number, patch: Partial<CrmDeal>): void {
    const target = deals.value.find((d) => d.id === dealId);
    if (target) {
      Object.assign(target, patch);
    }
  }

  function toggleDealSelection(dealId: number, selected: boolean): void {
    updateDeal(dealId, { selected });
  }

  function toggleAllFilteredSelection(selected: boolean): void {
    const visibleIds = new Set(filteredDeals.value.map((d) => d.id));
    for (const deal of deals.value) {
      if (visibleIds.has(deal.id)) {
        deal.selected = selected;
      }
    }
  }

  function selectOnlyValidDeals(): void {
    for (const deal of deals.value) {
      deal.selected = deal.waStatus === "valid";
    }
  }

  function assignInstanceToDeal(dealId: number, instanceName: string): void {
    updateDeal(dealId, { assignedInstance: instanceName });
  }

  /**
   * Phân bổ lại WhatsApp Instance theo vòng tròn cho tất cả Deals nếu đang ở chế độ round_robin,
   * hoặc cho các Deals chưa có instance.
   */
  function autoAssignInstances(forceAll = false): void {
    const pool = pipelineConfig.value.selectedInstances;
    deals.value.forEach((deal, idx) => {
      if (pool.length === 0) {
        deal.assignedInstance = "";
        return;
      }
      if (
        forceAll ||
        pipelineConfig.value.assignmentMode === "round_robin" ||
        !deal.assignedInstance
      ) {
        deal.assignedInstance = pickRoundRobinInstance(pool, idx);
      }
    });
  }

  function resetProgress(total: number): void {
    progress.value = { total, processed: 0, succeeded: 0, failed: 0 };
  }

  function appendLog(entry: string): void {
    const time = new Date().toLocaleTimeString("vi-VN", { hour12: false });
    runLogs.value.unshift(`[${time}] ${entry}`);
    if (runLogs.value.length > 100) {
      runLogs.value.length = 100;
    }
  }

  return {
    odooConfig,
    odooConnected,
    odooStatusMessage,
    isTestingOdoo,
    stages,
    areas,
    campaignNodes,
    dealFilter,
    deals,
    isLoadingDeals,
    dealsError,
    activeFilterTab,
    pipelineConfig,
    runState,
    progress,
    runLogs,
    isPipelineRunning,
    isPipelineBusy,
    filteredDeals,
    tabCounts,
    selectedDeals,
    selectedValidDeals,
    setDeals,
    updateDeal,
    toggleDealSelection,
    toggleAllFilteredSelection,
    selectOnlyValidDeals,
    assignInstanceToDeal,
    autoAssignInstances,
    resetProgress,
    appendLog,
  };
});
