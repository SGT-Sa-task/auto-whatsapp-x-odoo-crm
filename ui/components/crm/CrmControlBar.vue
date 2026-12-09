<script setup lang="ts">
import AppButton from "@/components/common/AppButton.vue";
import AppCard from "@/components/common/AppCard.vue";
import StatusPill from "@/components/common/StatusPill.vue";
import type {
  CrmPipelineConfig,
  InstanceAssignmentMode,
  OdooAreaOption,
  OdooDealFilter,
  OdooStageItem,
} from "@/types/crm.types";

export interface Props {
  odooConnected: boolean;
  odooStatusMessage: string;
  dealFilter: OdooDealFilter;
  stages: OdooStageItem[];
  areas: OdooAreaOption[];
  isLoadingDeals: boolean;
  isPipelineBusy: boolean;
  availableInstances: string[];
  pipelineConfig: CrmPipelineConfig;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  "open-odoo-modal": [];
  "open-template-modal": [];
  "update:stageId": [value: number | null];
  "update:leadArea": [value: string];
  "load-deals": [];
  "toggle-instance": [instanceName: string];
  "update:assignmentMode": [mode: InstanceAssignmentMode];
  "update:delayMin": [sec: number];
  "update:delayMax": [sec: number];
  "reassign-instances": [];
}>();

function isInstanceSelected(name: string): boolean {
  return props.pipelineConfig.selectedInstances.includes(name);
}
</script>

<template>
  <AppCard title="Odoo & Pipeline Configuration">
    <template #actions>
      <div class="flex flex-wrap items-center gap-2">
        <StatusPill
          :variant="odooConnected ? 'ready' : 'warn'"
          :label="odooConnected ? 'Odoo Connected' : 'Odoo Not Tested'"
        />
        <AppButton
          variant="secondary"
          :disabled="isPipelineBusy"
          @click="emit('open-odoo-modal')"
        >
          Odoo Config
        </AppButton>
        <AppButton
          variant="secondary"
          :disabled="isPipelineBusy"
          @click="emit('open-template-modal')"
        >
          Template &amp; Sync
        </AppButton>
      </div>
    </template>

    <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
      <!-- Load Deals from Odoo -->
      <div class="lg:col-span-5 flex flex-col gap-1.5">
        <span class="font-mono text-xs uppercase font-semibold text-black">
          1. Tải CRM Deals từ Odoo ({{ odooStatusMessage }})
        </span>
        <div class="flex flex-wrap gap-2">
          <select
            :value="dealFilter.stageId ?? ''"
            :disabled="isPipelineBusy"
            class="flex-1 min-w-32 px-2.5 py-2 text-xs font-mono bg-white text-black border border-black rounded-sm disabled:opacity-50"
            @change="
              emit(
                'update:stageId',
                ($event.target as HTMLSelectElement).value
                  ? Number(($event.target as HTMLSelectElement).value)
                  : null,
              )
            "
          >
            <option value="">-- Tất cả Stage --</option>
            <option v-for="st in stages" :key="st.id" :value="st.id">
              {{ st.name }}
            </option>
          </select>

          <select
            :value="dealFilter.leadArea"
            :disabled="isPipelineBusy"
            class="w-28 px-2.5 py-2 text-xs font-mono bg-white text-black border border-black rounded-sm disabled:opacity-50"
            @change="
              emit('update:leadArea', ($event.target as HTMLSelectElement).value)
            "
          >
            <option value="">Phễu: All</option>
            <option v-for="area in areas" :key="area.key" :value="area.key">
              {{ area.label }}
            </option>
          </select>

          <AppButton
            variant="primary"
            :loading="isLoadingDeals"
            :disabled="isPipelineBusy"
            @click="emit('load-deals')"
          >
            {{ isLoadingDeals ? "Loading..." : "Load Deals" }}
          </AppButton>
        </div>
      </div>

      <!-- Multi-Instance Pool -->
      <div class="lg:col-span-4 flex flex-col gap-1.5">
        <div class="flex items-center justify-between gap-2">
          <span class="font-mono text-xs uppercase font-semibold text-black">
            2. WhatsApp Instances Chia Tải
          </span>
          <button
            type="button"
            :disabled="isPipelineBusy"
            class="font-mono text-xs underline text-black cursor-pointer disabled:opacity-50"
            @click="emit('reassign-instances')"
          >
            Chia lại Round-Robin
          </button>
        </div>
        <div class="flex flex-wrap gap-1.5 min-h-9.5 items-center">
          <span
            v-if="availableInstances.length === 0"
            class="font-mono text-xs text-neutral-500"
          >
            Chưa có instance nào (vào Instances &amp; QR để tạo)
          </span>
          <button
            v-for="name in availableInstances"
            :key="name"
            type="button"
            :disabled="isPipelineBusy"
            :class="[
              'px-2.5 py-1.5 rounded-sm border border-black font-mono text-xs transition-colors duration-150 cursor-pointer disabled:opacity-50',
              isInstanceSelected(name)
                ? 'bg-black text-white font-semibold'
                : 'bg-white text-black hover:bg-neutral-100',
            ]"
            @click="emit('toggle-instance', name)"
          >
            {{ isInstanceSelected(name) ? "✓ " : "" }}{{ name }}
          </button>
        </div>
      </div>

      <!-- Delay & Mode -->
      <div class="lg:col-span-3 flex flex-col gap-1.5">
        <span class="font-mono text-xs uppercase font-semibold text-black">
          3. Delay Chống Khóa Số (Giây)
        </span>
        <div class="flex items-center gap-2">
          <input
            :value="pipelineConfig.delayMinSec"
            type="number"
            min="0"
            max="120"
            :disabled="isPipelineBusy"
            class="w-16 px-2 py-2 text-sm text-center bg-white text-black border border-black rounded-sm disabled:opacity-50"
            @input="
              emit(
                'update:delayMin',
                Number(($event.target as HTMLInputElement).value) || 0,
              )
            "
          />
          <span class="font-mono text-xs text-neutral-600">→</span>
          <input
            :value="pipelineConfig.delayMaxSec"
            type="number"
            min="0"
            max="120"
            :disabled="isPipelineBusy"
            class="w-16 px-2 py-2 text-sm text-center bg-white text-black border border-black rounded-sm disabled:opacity-50"
            @input="
              emit(
                'update:delayMax',
                Number(($event.target as HTMLInputElement).value) || 0,
              )
            "
          />
          <select
            :value="pipelineConfig.assignmentMode"
            :disabled="isPipelineBusy"
            class="flex-1 px-2 py-2 text-xs font-mono bg-white text-black border border-black rounded-sm disabled:opacity-50"
            @change="
              emit(
                'update:assignmentMode',
                ($event.target as HTMLSelectElement)
                  .value as InstanceAssignmentMode,
              )
            "
          >
            <option value="round_robin">Round-Robin</option>
            <option value="manual">Manual</option>
          </select>
        </div>
      </div>
    </div>
  </AppCard>
</template>
