<script setup lang="ts">
import AppButton from "@/components/common/AppButton.vue";
import AppCard from "@/components/common/AppCard.vue";
import StatusPill from "@/components/common/StatusPill.vue";
import type {
  WaCrmAreaOption,
  WaCrmCampaignNode,
  WaCrmDealFilter,
  WaCrmStageItem,
} from "@/types/wa-crm.types";

export interface Props {
  sessionLabel: string;
  metadataLoaded: boolean;
  isLoadingMetadata: boolean;
  isLoadingDeals: boolean;
  stages: WaCrmStageItem[];
  areas: WaCrmAreaOption[];
  campaignNodes: WaCrmCampaignNode[];
  filter: WaCrmDealFilter;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  "toggle-stage": [stageId: number];
  "clear-stages": [];
  "update:leadArea": [value: string];
  "update:campaignNodeId": [value: number | null];
  "update:onlyMyDeals": [value: boolean];
  "update:limit": [value: number];
  "refresh-metadata": [];
  "reset-filter": [];
  "load-deals": [];
}>();

const limitOptions = [50, 100, 200, 500] as const;

function isStageActive(stageId: number): boolean {
  return props.filter.stageIds.includes(stageId);
}

function handleCampaignNodeChange(event: Event): void {
  const raw = (event.target as HTMLSelectElement).value;
  emit("update:campaignNodeId", raw ? Number(raw) : null);
}

function handleLeadAreaChange(event: Event): void {
  emit("update:leadArea", (event.target as HTMLSelectElement).value);
}

function handleLimitChange(event: Event): void {
  const parsed = Number((event.target as HTMLSelectElement).value);
  emit("update:limit", Number.isFinite(parsed) && parsed > 0 ? parsed : 200);
}

function handleOnlyMyDealsChange(event: Event): void {
  emit("update:onlyMyDeals", (event.target as HTMLInputElement).checked);
}
</script>

<template>
  <AppCard title="Bộ lọc CRM Odoo (Web Session)">
    <template #actions>
      <div class="flex flex-wrap items-center gap-2">
        <StatusPill
          :variant="metadataLoaded ? 'ready' : 'warn'"
          :label="`SESSION: ${sessionLabel}`"
        />
        <AppButton
          variant="secondary"
          :disabled="isLoadingMetadata || isLoadingDeals"
          @click="emit('refresh-metadata')"
        >
          {{ isLoadingMetadata ? "Đang tải cột..." : "Làm mới danh mục" }}
        </AppButton>
        <AppButton
          variant="ghost"
          :disabled="isLoadingDeals"
          @click="emit('reset-filter')"
        >
          Đặt lại
        </AppButton>
      </div>
    </template>

    <div class="flex flex-col gap-4">
      <!-- Stage multi-select chips -->
      <div class="flex flex-col gap-2">
        <div class="flex items-center justify-between gap-2">
          <span class="font-mono text-xs uppercase font-semibold text-black">
            Cột Stage ({{
              filter.stageIds.length === 0
                ? "Tất cả"
                : `${filter.stageIds.length} đã chọn`
            }})
          </span>
        </div>

        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            :disabled="isLoadingDeals"
            :class="[
              'px-2.5 py-1.5 rounded-sm border border-black font-mono text-xs uppercase cursor-pointer transition-colors duration-150 active:translate-y-0.5 disabled:opacity-50',
              filter.stageIds.length === 0
                ? 'bg-black text-white font-semibold hover:bg-neutral-800'
                : 'bg-white text-black hover:bg-neutral-100',
            ]"
            @click="emit('clear-stages')"
          >
            Tất cả Stage
          </button>

          <button
            v-for="stage in stages"
            :key="stage.id"
            type="button"
            :disabled="isLoadingDeals"
            :class="[
              'px-2.5 py-1.5 rounded-sm border border-black font-mono text-xs uppercase cursor-pointer transition-colors duration-150 active:translate-y-0.5 disabled:opacity-50',
              isStageActive(stage.id)
                ? 'bg-black text-white font-semibold hover:bg-neutral-800'
                : 'bg-white text-black hover:bg-neutral-100',
            ]"
            @click="emit('toggle-stage', stage.id)"
          >
            {{ stage.name }}
          </button>

          <span
            v-if="!isLoadingMetadata && stages.length === 0"
            class="font-mono text-xs text-neutral-500 py-1.5"
          >
            [Chưa tải được danh sách Stage]
          </span>
        </div>
      </div>

      <!-- Area, Campaign Node, Limit & User scope -->
      <div
        class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t border-black"
      >
        <label class="flex flex-col gap-1.5">
          <span class="font-mono text-xs uppercase font-semibold text-black">
            Khu vực Lead (sgt_lead_area)
          </span>
          <select
            :value="filter.leadArea"
            :disabled="isLoadingDeals"
            class="bg-white border border-black rounded-sm px-3 py-2 text-sm text-black font-sans focus:outline-none focus:ring-1 focus:ring-black"
            @change="handleLeadAreaChange"
          >
            <option value="">-- Tất cả khu vực --</option>
            <option v-for="area in areas" :key="area.key" :value="area.key">
              {{ area.label }} ({{ area.key }})
            </option>
          </select>
        </label>

        <label class="flex flex-col gap-1.5 lg:col-span-2">
          <span class="font-mono text-xs uppercase font-semibold text-black">
            Phễu / Campaign (sgt_area_campaign_node_id)
          </span>
          <select
            :value="filter.campaignNodeId ?? ''"
            :disabled="isLoadingDeals"
            class="bg-white border border-black rounded-sm px-3 py-2 text-sm text-black font-sans focus:outline-none focus:ring-1 focus:ring-black"
            @change="handleCampaignNodeChange"
          >
            <option value="">-- Tất cả Campaign Node --</option>
            <option
              v-for="node in campaignNodes"
              :key="node.id"
              :value="node.id"
            >
              #{{ node.id }} — {{ node.name }}
            </option>
          </select>
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="font-mono text-xs uppercase font-semibold text-black">
            Giới hạn (Limit)
          </span>
          <select
            :value="filter.limit"
            :disabled="isLoadingDeals"
            class="bg-white border border-black rounded-sm px-3 py-2 text-sm text-black font-mono focus:outline-none focus:ring-1 focus:ring-black"
            @change="handleLimitChange"
          >
            <option v-for="opt in limitOptions" :key="opt" :value="opt">
              {{ opt }} Deals
            </option>
          </select>
        </label>
      </div>

      <!-- Footer action row -->
      <div
        class="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-black"
      >
        <label class="inline-flex items-center gap-2 cursor-pointer select-none">
          <input
            type="checkbox"
            :checked="filter.onlyMyDeals"
            :disabled="isLoadingDeals"
            class="w-4 h-4 accent-black border border-black rounded-none cursor-pointer"
            @change="handleOnlyMyDealsChange"
          />
          <span class="text-sm font-medium text-black">
            Chỉ tải Deal do tôi phụ trách (<code class="font-mono text-xs"
              >user_id = uid</code
            >)
          </span>
        </label>

        <AppButton
          variant="primary"
          :loading="isLoadingDeals"
          @click="emit('load-deals')"
        >
          {{ isLoadingDeals ? "Đang tải Deals..." : "Tải CRM Deals" }}
        </AppButton>
      </div>
    </div>
  </AppCard>
</template>
