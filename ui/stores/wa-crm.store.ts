import type {
  WaAssignmentMode,
  WaCheckerConfig,
  WaCrmAreaOption,
  WaCrmCampaignNode,
  WaCrmDealFilter,
  WaCrmDealRow,
  WaCrmLead,
  WaCrmMetadata,
  WaCrmMode,
  WaCrmStageItem,
  WaMessageTemplateItem,
  WaMessageTemplateStoreJson,
  WaOutreachMedia,
  WaOutreachRunState,
  WaVerifyFilterTab,
  WaVerifyItem,
  WaVerifyRunState,
} from "@/types/wa-crm.types";
import {
  extractBoothFromDescription,
  getTemplateEntries,
  loadTemplateStoreFromStorage,
  parseTemplateStoreJson,
  saveTemplateStoreToStorage,
} from "@/utils/wa-crm-template.utils";
import { defineStore } from "pinia";
import { computed, ref } from "vue";

function createDefaultFilter(): WaCrmDealFilter {
  return {
    stageIds: [],
    onlyMyDeals: true,
    leadArea: "",
    campaignNodeId: null,
    limit: 200,
    offset: 0,
  };
}

function createDefaultCheckerConfig(): WaCheckerConfig {
  return {
    primaryProvider: "apify",
    apifyBaseUrl: "",
    apifyToken: "",
    evolutionInstance: "",
    onlyWhatsappUsers: false,
    testMode: false,
  };
}

export const useWaCrmStore = defineStore("wa-crm", () => {
  const activeMode = ref<WaCrmMode>("outreach");
  const metadataLoaded = ref(false);
  const stages = ref<WaCrmStageItem[]>([]);
  const areas = ref<WaCrmAreaOption[]>([]);
  const campaignNodes = ref<WaCrmCampaignNode[]>([]);
  const filter = ref<WaCrmDealFilter>(createDefaultFilter());
  const deals = ref<WaCrmDealRow[]>([]);

  // Phase 2: Instance load balancing & WhatsApp number verification state
  const selectedInstances = ref<string[]>([]);
  const assignmentMode = ref<WaAssignmentMode>("round_robin");
  const checkerConfig = ref<WaCheckerConfig>(createDefaultCheckerConfig());
  const activeFilterTab = ref<WaVerifyFilterTab>("all");
  const verifyRunState = ref<WaVerifyRunState>("idle");
  const verifyProgress = ref<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });

  // Phase 3: Outreach templates, media attachment & pipeline state
  const templateStore = ref<WaMessageTemplateStoreJson>(
    loadTemplateStoreFromStorage(),
  );
  const outreachMedia = ref<WaOutreachMedia | null>(null);
  const delaySeconds = ref<number>(5);
  const guardEnabled = ref<boolean>(true);
  const guardStageIds = ref<number[]>([]);
  const requireValidWa = ref<boolean>(true);
  const outreachRunState = ref<WaOutreachRunState>("idle");
  const outreachProgress = ref<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });

  // Phase 4: Odoo Sync settings
  const autoSyncOdoo = ref<boolean>(true);
  const sentStageId = ref<number>(2);
  const noWaStageId = ref<number>(10);
  const isSyncingInvalidOdoo = ref<boolean>(false);

  const templateEntries = computed(() =>
    getTemplateEntries(templateStore.value),
  );

  const activeTemplate = computed<WaMessageTemplateItem | null>(() => {
    const selectedId = templateStore.value.selectedTemplate;
    const entry = templateStore.value[selectedId];
    if (entry && typeof entry === "object") {
      return entry;
    }
    return templateEntries.value[0]?.[1] ?? null;
  });

  const selectedDeals = computed(() => deals.value.filter((d) => d.selected));

  const tabCounts = computed<Record<WaVerifyFilterTab, number>>(() => ({
    all: deals.value.length,
    valid: deals.value.filter((d) => d.waStatus === "valid").length,
    invalid: deals.value.filter(
      (d) => d.waStatus === "invalid" || d.waStatus === "no_phone",
    ).length,
    error: deals.value.filter((d) => d.waStatus === "error").length,
    unverified: deals.value.filter((d) => d.waStatus === "unverified").length,
  }));

  const filteredDeals = computed<WaCrmDealRow[]>(() => {
    switch (activeFilterTab.value) {
      case "valid":
        return deals.value.filter((d) => d.waStatus === "valid");
      case "invalid":
        return deals.value.filter(
          (d) => d.waStatus === "invalid" || d.waStatus === "no_phone",
        );
      case "error":
        return deals.value.filter((d) => d.waStatus === "error");
      case "unverified":
        return deals.value.filter((d) => d.waStatus === "unverified");
      default:
        return deals.value;
    }
  });

  function setMetadata(meta: WaCrmMetadata): void {
    stages.value = meta.stages;
    areas.value = meta.areas;
    campaignNodes.value = meta.campaignNodes;
    metadataLoaded.value = true;
  }

  function setDeals(items: WaCrmLead[]): void {
    deals.value = items.map((item) => {
      const hasPhone = item.phone.trim().length > 0;
      return {
        ...item,
        selected: hasPhone,
        assignedInstance: "",
        waStatus: hasPhone ? "unverified" : "no_phone",
        waProvider: "",
        waMessage: hasPhone ? null : "Thiếu số điện thoại trên Odoo",
        booth: extractBoothFromDescription(item.description),
        outreachStatus: "pending",
        outreachMessage: null,
        outreachSentAt: null,
        odooSyncStatus: "pending",
        odooSyncMessage: null,
      };
    });
    autoAssignInstances(true);
  }

  function autoAssignInstances(force = false): void {
    const pool = selectedInstances.value;
    if (pool.length === 0) {
      for (const deal of deals.value) {
        if (force || !deal.assignedInstance) {
          deal.assignedInstance = "";
        }
      }
      return;
    }

    let cursor = 0;
    for (const deal of deals.value) {
      if (!force && deal.assignedInstance && pool.includes(deal.assignedInstance)) {
        continue;
      }
      deal.assignedInstance = pool[cursor % pool.length] ?? "";
      cursor++;
    }
  }

  function assignInstanceToDeal(dealId: number, instanceName: string): void {
    const target = deals.value.find((d) => d.id === dealId);
    if (target) {
      target.assignedInstance = instanceName;
    }
  }

  function applyVerifyResults(items: WaVerifyItem[]): void {
    const byPhone = new Map<string, WaVerifyItem>();
    for (const item of items) {
      byPhone.set(item.phone.trim(), item);
    }

    for (const deal of deals.value) {
      const matched = byPhone.get(deal.phone.trim());
      if (!matched) continue;
      deal.waStatus = matched.status;
      deal.waProvider = matched.provider;
      deal.waMessage = matched.message;
      if (matched.status !== "valid") {
        deal.selected = false;
      }
    }
  }

  function toggleStageFilter(stageId: number): void {
    const current = filter.value.stageIds;
    filter.value.stageIds = current.includes(stageId)
      ? current.filter((id) => id !== stageId)
      : [...current, stageId];
  }

  function clearStageFilter(): void {
    filter.value.stageIds = [];
  }

  function resetFilter(): void {
    filter.value = createDefaultFilter();
  }

  function toggleDealSelection(dealId: number, selected: boolean): void {
    const target = deals.value.find((d) => d.id === dealId);
    if (target) {
      target.selected = selected;
    }
  }

  function toggleAllFilteredSelection(selected: boolean): void {
    for (const deal of filteredDeals.value) {
      deal.selected = selected;
    }
  }

  function persistTemplates(): void {
    saveTemplateStoreToStorage(templateStore.value);
  }

  function selectTemplate(templateId: string): void {
    if (templateStore.value[templateId]) {
      templateStore.value.selectedTemplate = templateId;
      persistTemplates();
    }
  }

  function upsertTemplate(
    templateId: string,
    item: WaMessageTemplateItem,
  ): void {
    const cleanId = templateId.trim();
    if (!cleanId || cleanId === "selectedTemplate") return;
    templateStore.value = {
      ...templateStore.value,
      [cleanId]: {
        templateName: item.templateName.trim() || cleanId,
        value: item.value,
        variablesValue: { ...item.variablesValue },
      },
      selectedTemplate: cleanId,
    };
    persistTemplates();
  }

  function deleteTemplate(templateId: string): void {
    const entries = getTemplateEntries(templateStore.value);
    if (entries.length <= 1) return;
    const next = { ...templateStore.value };
    delete next[templateId];
    const remaining = getTemplateEntries(next);
    if (next.selectedTemplate === templateId) {
      next.selectedTemplate = remaining[0]?.[0] ?? "";
    }
    templateStore.value = next;
    persistTemplates();
  }

  function importTemplateStoreJson(rawJson: string): void {
    templateStore.value = parseTemplateStoreJson(rawJson);
    persistTemplates();
  }

  function addTestDeal(phone = "84369566322"): void {
    const testId = 99000 + (deals.value.length % 900);
    const defaultInst = selectedInstances.value[0] ?? "";
    const testRow: WaCrmDealRow = {
      id: testId,
      name: "SaigonTrade Test Deal",
      partnerName: "SaigonTrade Test Company",
      contactName: "Test User",
      emailFrom: "test@saigontrade.vn",
      phone,
      website: "https://saigontrade.vn/",
      stageId: [2, "2.Đã tương tác"],
      xUrlFbProfile: "",
      sgtAreaCampaignNodeId: [
        129,
        "CD0294 - 26W49 - SEMICON SOUTHEAST ASIA 2026",
      ],
      priority: "1",
      description:
        "<p>==== GIAN HÀNG TẠI TRIỂN LÃM (từ CSV) ====<br>- Booth: 2470</p>",
      selected: true,
      assignedInstance: defaultInst,
      waStatus: "unverified",
      waProvider: "",
      waMessage: null,
      booth: "2470",
      outreachStatus: "pending",
      outreachMessage: null,
      outreachSentAt: null,
      odooSyncStatus: "pending",
      odooSyncMessage: null,
    };
    deals.value = [testRow, ...deals.value];
  }

  return {
    activeMode,
    metadataLoaded,
    stages,
    areas,
    campaignNodes,
    filter,
    deals,
    selectedDeals,
    filteredDeals,
    tabCounts,
    selectedInstances,
    assignmentMode,
    checkerConfig,
    activeFilterTab,
    verifyRunState,
    verifyProgress,
    templateStore,
    templateEntries,
    activeTemplate,
    outreachMedia,
    delaySeconds,
    guardEnabled,
    guardStageIds,
    requireValidWa,
    outreachRunState,
    outreachProgress,
    autoSyncOdoo,
    sentStageId,
    noWaStageId,
    isSyncingInvalidOdoo,
    setMetadata,
    setDeals,
    autoAssignInstances,
    assignInstanceToDeal,
    applyVerifyResults,
    toggleStageFilter,
    clearStageFilter,
    resetFilter,
    toggleDealSelection,
    toggleAllFilteredSelection,
    selectTemplate,
    upsertTemplate,
    deleteTemplate,
    importTemplateStoreJson,
    addTestDeal,
  };
});
