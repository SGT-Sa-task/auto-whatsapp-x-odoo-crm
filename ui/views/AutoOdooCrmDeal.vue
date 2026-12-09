<script setup lang="ts">
import OdooAuthModel from "@/components/auth/OdooAuthModel.vue";
import AppAlert from "@/components/common/AppAlert.vue";
import AppButton from "@/components/common/AppButton.vue";
import AppCard from "@/components/common/AppCard.vue";
import CrmControlBar from "@/components/crm/CrmControlBar.vue";
import CrmDealsTable from "@/components/crm/CrmDealsTable.vue";
import CrmPipelineStepper from "@/components/crm/CrmPipelineStepper.vue";
import CrmTemplateModal from "@/components/crm/CrmTemplateModal.vue";
import OdooConfigModal from "@/components/crm/OdooConfigModal.vue";
import { useCrmPipeline } from "@/composables/useCrmPipeline";
import { useCrmStore } from "@/stores/crm.store";
import { useWorkspaceStore } from "@/stores/workspace.store";
import type {
  CrmPipelineConfig,
  OdooConnectionConfig,
} from "@/types/crm.types";
import { getInstanceName } from "@/utils/instance.utils";
import { computed, onMounted, ref } from "vue";

const crmStore = useCrmStore();
const workspaceStore = useWorkspaceStore();
const pipeline = useCrmPipeline();

const isOdooModalOpen = ref(false);
const isTemplateModalOpen = ref(false);
const isAuthModalOpen = ref(true);

const availableInstances = computed(() =>
  workspaceStore.instances
    .map((item) => getInstanceName(item))
    .filter((name) => name.length > 0),
);

onMounted(() => {
  if (workspaceStore.instances.length === 0) {
    void workspaceStore.refreshInstances();
  }
});

function handleSaveOdooConfig(next: OdooConnectionConfig): void {
  crmStore.odooConfig = { ...next };
}

async function handleTestOdooConfig(next: OdooConnectionConfig): Promise<void> {
  crmStore.odooConfig = { ...next };
  await pipeline.testConnection();
}

async function handleLoginOdoo(credential: {
  email: string;
  apiKeyOrPassword: string;
}) {}

function handleSaveTemplate(
  patch: Pick<
    CrmPipelineConfig,
    "messageTemplate" | "syncNoteToOdoo" | "targetStageIdOnSuccess"
  >,
): void {
  crmStore.pipelineConfig = {
    ...crmStore.pipelineConfig,
    ...patch,
  };
}

function handleToggleInstance(instanceName: string): void {
  const current = crmStore.pipelineConfig.selectedInstances;
  const exists = current.includes(instanceName);
  crmStore.pipelineConfig.selectedInstances = exists
    ? current.filter((n) => n !== instanceName)
    : [...current, instanceName];
  crmStore.autoAssignInstances(false);
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <AppAlert
      v-if="crmStore.dealsError"
      :message="crmStore.dealsError"
      variant="error"
    />

    <CrmControlBar
      :odoo-connected="crmStore.odooConnected"
      :odoo-status-message="crmStore.odooStatusMessage"
      :deal-filter="crmStore.dealFilter"
      :stages="crmStore.stages"
      :areas="crmStore.areas"
      :is-loading-deals="crmStore.isLoadingDeals"
      :is-pipeline-busy="crmStore.isPipelineBusy"
      :available-instances="availableInstances"
      :pipeline-config="crmStore.pipelineConfig"
      @open-odoo-modal="isOdooModalOpen = true"
      @open-template-modal="isTemplateModalOpen = true"
      @update:stage-id="crmStore.dealFilter.stageId = $event"
      @update:lead-area="crmStore.dealFilter.leadArea = $event"
      @load-deals="pipeline.loadDeals()"
      @toggle-instance="handleToggleInstance"
      @update:assignment-mode="crmStore.pipelineConfig.assignmentMode = $event"
      @update:delay-min="crmStore.pipelineConfig.delayMinSec = $event"
      @update:delay-max="crmStore.pipelineConfig.delayMaxSec = $event"
      @reassign-instances="crmStore.autoAssignInstances(true)"
    />

    <CrmPipelineStepper
      :deals-count="crmStore.deals.length"
      :selected-count="crmStore.selectedDeals.length"
      :valid-selected-count="crmStore.selectedValidDeals.length"
      :run-state="crmStore.runState"
      :progress="crmStore.progress"
      @run-check="pipeline.runBulkCheck()"
      @run-send="pipeline.runBulkSendAndSync()"
      @pause="pipeline.pausePipeline()"
      @resume="pipeline.resumePipeline()"
      @cancel="pipeline.cancelPipeline()"
    />

    <CrmDealsTable
      :deals="crmStore.filteredDeals"
      :active-tab="crmStore.activeFilterTab"
      :tab-counts="crmStore.tabCounts"
      :available-instances="availableInstances"
      :is-pipeline-busy="crmStore.isPipelineBusy"
      @update:active-tab="crmStore.activeFilterTab = $event"
      @toggle-deal="crmStore.toggleDealSelection"
      @toggle-all="crmStore.toggleAllFilteredSelection"
      @select-valid-only="crmStore.selectOnlyValidDeals()"
      @assign-instance="crmStore.assignInstanceToDeal"
    />

    <AppCard v-if="crmStore.runLogs.length > 0" title="Pipeline Activity Log">
      <div
        class="max-h-40 overflow-y-auto bg-neutral-50 border border-black rounded-sm p-3 font-mono text-xs text-black flex flex-col gap-1"
      >
        <div v-for="(line, idx) in crmStore.runLogs" :key="idx">
          {{ line }}
        </div>
      </div>
    </AppCard>

    <OdooConfigModal
      :open="isOdooModalOpen"
      :config="crmStore.odooConfig"
      :is-testing="crmStore.isTestingOdoo"
      :is-connected="crmStore.odooConnected"
      :status-message="crmStore.odooStatusMessage"
      @close="isOdooModalOpen = false"
      @save="handleSaveOdooConfig"
      @test="handleTestOdooConfig"
    />

    <CrmTemplateModal
      :open="isTemplateModalOpen"
      :config="crmStore.pipelineConfig"
      :stages="crmStore.stages"
      :preview-deal="
        crmStore.selectedValidDeals[0] ?? crmStore.deals[0] ?? null
      "
      @close="isTemplateModalOpen = false"
      @save="handleSaveTemplate"
    />

    <OdooAuthModel
      :open="isAuthModalOpen"
      @close="isAuthModalOpen = false"
      @submit="handleLoginOdoo"
    >
    </OdooAuthModel>
    <AppButton @click="isAuthModalOpen = true" class="fixed bottom-4 right-4">
      Mở đăng nhập
    </AppButton>
  </div>
</template>
