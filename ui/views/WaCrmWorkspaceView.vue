<script setup lang="ts">
import AppAlert from "@/components/common/AppAlert.vue";
import WaCrmDealsTable from "@/components/wa-crm/WaCrmDealsTable.vue";
import WaCrmFilterBar from "@/components/wa-crm/WaCrmFilterBar.vue";
import WaCrmInstanceBar from "@/components/wa-crm/WaCrmInstanceBar.vue";
import WaCrmOutreachPanel from "@/components/wa-crm/WaCrmOutreachPanel.vue";
import { useWaCrmDeals } from "@/composables/useWaCrmDeals";
import { useWaCrmOutreach } from "@/composables/useWaCrmOutreach";
import { useWaCrmVerify } from "@/composables/useWaCrmVerify";
import { useOdooAuthStore } from "@/stores/odoo-auth.store";
import { useWaCrmStore } from "@/stores/wa-crm.store";
import { useWorkspaceStore } from "@/stores/workspace.store";
import type { WaCrmMode } from "@/types/wa-crm.types";
import { getInstanceName } from "@/utils/instance.utils";
import { computed, onMounted } from "vue";

const waCrmStore = useWaCrmStore();
const authStore = useOdooAuthStore();
const workspaceStore = useWorkspaceStore();

const {
  isLoadingMetadata,
  isLoadingDeals,
  errorMessage,
  refreshMetadata,
  loadDeals,
} = useWaCrmDeals();

const {
  verifyError,
  runBulkVerifyNumbers,
  pauseVerify,
  resumeVerify,
  cancelVerify,
} = useWaCrmVerify();

const {
  outreachError,
  runBulkOutreach,
  pauseOutreach,
  resumeOutreach,
  cancelOutreach,
  retrySyncDeal,
  syncInvalidDealsToOdoo,
} = useWaCrmOutreach();

const modes: { key: WaCrmMode; label: string }[] = [
  { key: "outreach", label: "1. Nhắn tin tiếp cận" },
  { key: "group", label: "2. Tạo nhóm WhatsApp" },
];

const sessionLabel = computed(
  () => authStore.user?.login || authStore.user?.name || "Odoo Active",
);

const availableInstances = computed(() =>
  workspaceStore.instances
    .map((item) => getInstanceName(item))
    .filter((name) => name.length > 0),
);

const selectedWithPhoneCount = computed(
  () =>
    waCrmStore.selectedDeals.filter((d) => d.phone.trim().length > 0).length,
);

const readyOutreachCount = computed(
  () =>
    waCrmStore.selectedDeals.filter((d) => {
      if (!d.phone.trim() || !d.assignedInstance.trim()) return false;
      if (waCrmStore.requireValidWa && d.waStatus !== "valid") return false;
      return true;
    }).length,
);

const previewDeal = computed(
  () => waCrmStore.selectedDeals[0] ?? waCrmStore.deals[0] ?? null,
);

const invalidSyncPendingCount = computed(
  () =>
    waCrmStore.deals.filter(
      (d) =>
        (d.waStatus === "invalid" || d.waStatus === "no_phone") &&
        d.odooSyncStatus !== "synced",
    ).length,
);

function toggleGuardStage(stageId: number): void {
  const current = waCrmStore.guardStageIds;
  waCrmStore.guardStageIds = current.includes(stageId)
    ? current.filter((id) => id !== stageId)
    : [...current, stageId];
}

function handleToggleInstance(name: string): void {
  const current = waCrmStore.selectedInstances;
  waCrmStore.selectedInstances = current.includes(name)
    ? current.filter((item) => item !== name)
    : [...current, name];
  waCrmStore.autoAssignInstances(false);
}

onMounted(async () => {
  void refreshMetadata(false);
  if (workspaceStore.instances.length === 0) {
    await workspaceStore.refreshInstances();
  }
  if (
    waCrmStore.selectedInstances.length === 0 &&
    availableInstances.value.length > 0
  ) {
    waCrmStore.selectedInstances = [availableInstances.value[0]];
    waCrmStore.autoAssignInstances(false);
  }
});
</script>

<template>
  <div class="flex flex-col gap-4">
    <!-- Mode Switcher Header -->
    <div
      class="bg-white border-2 border-black rounded-sm shadow-[2px_2px_0px_0px_#000] p-4 flex flex-wrap items-center justify-between gap-4"
    >
      <div>
        <div class="flex items-center gap-2">
          <h1 class="text-lg font-bold tracking-tight text-black m-0">
            Auto WhatsApp CRM
          </h1>
          <span
            class="px-2 py-0.5 border border-black bg-neutral-100 font-mono text-xs uppercase text-black"
          >
            [PHASE 4: SYNC ODOO]
          </span>
        </div>
        <p class="mt-1 text-xs text-neutral-600 m-0">
          Truy vấn dữ liệu qua Odoo Web Session &amp; xác thực số WhatsApp với
          Adapter + Fallback Chain.
        </p>
      </div>

      <div class="flex flex-wrap gap-2" role="tablist">
        <button
          v-for="mode in modes"
          :key="mode.key"
          type="button"
          role="tab"
          :aria-selected="waCrmStore.activeMode === mode.key"
          :class="[
            'px-3 py-2 rounded-sm border border-black font-mono text-xs uppercase cursor-pointer transition-colors duration-150 active:translate-y-0.5',
            waCrmStore.activeMode === mode.key
              ? 'bg-black text-white font-semibold hover:bg-neutral-800'
              : 'bg-white text-black font-medium hover:bg-neutral-100',
          ]"
          @click="waCrmStore.activeMode = mode.key"
        >
          {{ mode.label }}
        </button>
      </div>
    </div>

    <AppAlert
      v-if="errorMessage || verifyError || outreachError"
      :message="outreachError || verifyError || errorMessage"
      variant="error"
    />

    <AppAlert
      v-if="waCrmStore.activeMode === 'group'"
      message="Chế độ Tạo nhóm WhatsApp sẽ được bổ sung ở Phase 5. Bạn vẫn có thể kiểm tra số WhatsApp trên tập Deal dùng chung bên dưới."
      variant="info"
    />

    <WaCrmFilterBar
      :session-label="sessionLabel"
      :metadata-loaded="waCrmStore.metadataLoaded"
      :is-loading-metadata="isLoadingMetadata"
      :is-loading-deals="isLoadingDeals"
      :stages="waCrmStore.stages"
      :areas="waCrmStore.areas"
      :campaign-nodes="waCrmStore.campaignNodes"
      :filter="waCrmStore.filter"
      @toggle-stage="waCrmStore.toggleStageFilter"
      @clear-stages="waCrmStore.clearStageFilter()"
      @update:lead-area="waCrmStore.filter.leadArea = $event"
      @update:campaign-node-id="waCrmStore.filter.campaignNodeId = $event"
      @update:only-my-deals="waCrmStore.filter.onlyMyDeals = $event"
      @update:limit="waCrmStore.filter.limit = $event"
      @refresh-metadata="refreshMetadata(true)"
      @reset-filter="waCrmStore.resetFilter()"
      @load-deals="loadDeals()"
    />

    <WaCrmInstanceBar
      :available-instances="availableInstances"
      :selected-instances="waCrmStore.selectedInstances"
      :assignment-mode="waCrmStore.assignmentMode"
      :checker-config="waCrmStore.checkerConfig"
      :run-state="waCrmStore.verifyRunState"
      :progress="waCrmStore.verifyProgress"
      :selected-with-phone-count="selectedWithPhoneCount"
      @toggle-instance="handleToggleInstance"
      @update:assignment-mode="waCrmStore.assignmentMode = $event"
      @update:primary-provider="waCrmStore.checkerConfig.primaryProvider = $event"
      @update:apify-token="waCrmStore.checkerConfig.apifyToken = $event"
      @reassign-instances="waCrmStore.autoAssignInstances(true)"
      @run-verify="runBulkVerifyNumbers()"
      @pause="pauseVerify()"
      @resume="resumeVerify()"
      @cancel="cancelVerify()"
    />

    <WaCrmOutreachPanel
      v-if="waCrmStore.activeMode === 'outreach'"
      :template-store="waCrmStore.templateStore"
      :template-entries="waCrmStore.templateEntries"
      :active-template="waCrmStore.activeTemplate"
      :preview-deal="previewDeal"
      :media="waCrmStore.outreachMedia"
      :stages="waCrmStore.stages"
      :delay-seconds="waCrmStore.delaySeconds"
      :guard-enabled="waCrmStore.guardEnabled"
      :guard-stage-ids="waCrmStore.guardStageIds"
      :require-valid-wa="waCrmStore.requireValidWa"
      :auto-sync-odoo="waCrmStore.autoSyncOdoo"
      :sent-stage-id="waCrmStore.sentStageId"
      :no-wa-stage-id="waCrmStore.noWaStageId"
      :invalid-sync-pending-count="invalidSyncPendingCount"
      :is-syncing-invalid-odoo="waCrmStore.isSyncingInvalidOdoo"
      :run-state="waCrmStore.outreachRunState"
      :progress="waCrmStore.outreachProgress"
      :ready-count="readyOutreachCount"
      @select-template="waCrmStore.selectTemplate"
      @upsert-template="waCrmStore.upsertTemplate"
      @delete-template="waCrmStore.deleteTemplate"
      @import-json="waCrmStore.importTemplateStoreJson"
      @update:media="waCrmStore.outreachMedia = $event"
      @update:delay-seconds="waCrmStore.delaySeconds = $event"
      @update:guard-enabled="waCrmStore.guardEnabled = $event"
      @toggle-guard-stage="toggleGuardStage"
      @update:require-valid-wa="waCrmStore.requireValidWa = $event"
      @update:auto-sync-odoo="waCrmStore.autoSyncOdoo = $event"
      @update:sent-stage-id="waCrmStore.sentStageId = $event"
      @update:no-wa-stage-id="waCrmStore.noWaStageId = $event"
      @sync-invalid-odoo="syncInvalidDealsToOdoo()"
      @start-outreach="runBulkOutreach()"
      @pause="pauseOutreach()"
      @resume="resumeOutreach()"
      @cancel="cancelOutreach()"
    />

    <WaCrmDealsTable
      :deals="waCrmStore.filteredDeals"
      :total-count="waCrmStore.deals.length"
      :selected-count="waCrmStore.selectedDeals.length"
      :active-tab="waCrmStore.activeFilterTab"
      :tab-counts="waCrmStore.tabCounts"
      :available-instances="availableInstances"
      :is-loading="isLoadingDeals"
      :is-busy="
        waCrmStore.verifyRunState !== 'idle' ||
        waCrmStore.outreachRunState !== 'idle'
      "
      @update:active-tab="waCrmStore.activeFilterTab = $event"
      @toggle-deal="waCrmStore.toggleDealSelection"
      @toggle-all="waCrmStore.toggleAllFilteredSelection"
      @assign-instance="waCrmStore.assignInstanceToDeal"
      @add-test-deal="waCrmStore.addTestDeal('84369566322')"
      @retry-sync-odoo="retrySyncDeal"
    />
  </div>
</template>
