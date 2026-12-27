<script setup lang="ts">
import AppCard from "@/components/common/AppCard.vue";
import type {
  WaCrmDealRow,
  WaCrmNumberStatus,
  WaOdooSyncStatus,
  WaOutreachRowStatus,
  WaVerifyFilterTab,
} from "@/types/wa-crm.types";
import { computed } from "vue";

export interface Props {
  deals: WaCrmDealRow[];
  totalCount: number;
  selectedCount: number;
  activeTab: WaVerifyFilterTab;
  tabCounts: Record<WaVerifyFilterTab, number>;
  availableInstances: string[];
  isLoading: boolean;
  isBusy: boolean;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  "update:activeTab": [tab: WaVerifyFilterTab];
  "toggle-deal": [dealId: number, selected: boolean];
  "toggle-all": [selected: boolean];
  "assign-instance": [dealId: number, instanceName: string];
  "add-test-deal": [];
  "retry-sync-odoo": [deal: WaCrmDealRow];
}>();

const tabs: { key: WaVerifyFilterTab; label: string }[] = [
  { key: "all", label: "Tất cả" },
  { key: "valid", label: "Có WA" },
  { key: "invalid", label: "Không WA" },
  { key: "error", label: "Lỗi check" },
  { key: "unverified", label: "Chưa check" },
];

const allSelected = computed(
  () => props.deals.length > 0 && props.deals.every((d) => d.selected),
);

function statusLabel(status: WaCrmNumberStatus): string {
  switch (status) {
    case "no_phone":
      return "THIẾU SĐT";
    case "valid":
      return "CÓ WA";
    case "invalid":
      return "KHÔNG WA";
    case "error":
      return "LỖI CHECK";
    default:
      return "CHƯA CHECK";
  }
}

function statusClass(status: WaCrmNumberStatus): string {
  switch (status) {
    case "no_phone":
      return "bg-neutral-100 text-neutral-600 border-black";
    case "valid":
      return "bg-white text-emerald-700 border-black font-semibold";
    case "invalid":
    case "error":
      return "bg-white text-red-700 border-black font-semibold";
    default:
      return "bg-white text-black border-black";
  }
}

function outreachStatusLabel(status: WaOutreachRowStatus): string {
  switch (status) {
    case "sending":
      return "ĐANG GỬI";
    case "sent":
      return "ĐÃ GỬI";
    case "skipped":
      return "BỎ QUA";
    case "failed":
      return "LỖI GỬI";
    default:
      return "CHỜ GỬI";
  }
}

function outreachStatusClass(status: WaOutreachRowStatus): string {
  switch (status) {
    case "sent":
      return "bg-white text-emerald-700 border-black font-semibold";
    case "failed":
      return "bg-white text-red-700 border-black font-semibold";
    case "sending":
      return "bg-black text-white border-black font-semibold";
    case "skipped":
      return "bg-neutral-100 text-neutral-700 border-black";
    default:
      return "bg-white text-neutral-500 border-black";
  }
}

function odooSyncLabel(status: WaOdooSyncStatus): string {
  switch (status) {
    case "syncing":
      return "ĐANG SYNC";
    case "synced":
      return "ĐÃ SYNC ODOO";
    case "failed":
      return "LỖI SYNC";
    default:
      return "CHƯA SYNC";
  }
}

function odooSyncClass(status: WaOdooSyncStatus): string {
  switch (status) {
    case "synced":
      return "bg-white text-emerald-700 border-black font-semibold";
    case "failed":
      return "bg-white text-red-700 border-black font-semibold";
    case "syncing":
      return "bg-black text-white border-black font-semibold";
    default:
      return "bg-white text-neutral-500 border-black";
  }
}

function canRetryOdooSync(deal: WaCrmDealRow): boolean {
  if (deal.odooSyncStatus === "syncing" || deal.odooSyncStatus === "synced") {
    return false;
  }
  return (
    deal.odooSyncStatus === "failed" ||
    deal.outreachStatus === "sent" ||
    deal.waStatus === "invalid" ||
    deal.waStatus === "no_phone"
  );
}

function handleToggleAll(event: Event): void {
  emit("toggle-all", (event.target as HTMLInputElement).checked);
}

function handleToggleRow(dealId: number, event: Event): void {
  emit("toggle-deal", dealId, (event.target as HTMLInputElement).checked);
}

function handleAssignInstance(dealId: number, event: Event): void {
  emit("assign-instance", dealId, (event.target as HTMLSelectElement).value);
}
</script>

<template>
  <AppCard :title="`Danh sách CRM Deals (${totalCount})`">
    <template #actions>
      <div class="flex flex-wrap items-center gap-2">
        <button
          v-for="tab in tabs"
          :key="tab.key"
          type="button"
          :class="[
            'px-2.5 py-1 rounded-sm border border-black font-mono text-xs uppercase cursor-pointer transition-colors duration-150',
            activeTab === tab.key
              ? 'bg-black text-white font-semibold'
              : 'bg-white text-black hover:bg-neutral-100',
          ]"
          @click="emit('update:activeTab', tab.key)"
        >
          {{ tab.label }} ({{ tabCounts[tab.key] }})
        </button>

        <span
          class="px-2.5 py-1 border border-black rounded-sm bg-neutral-100 font-mono text-xs uppercase text-black"
        >
          Đã chọn: {{ selectedCount }} / {{ totalCount }}
        </span>

        <button
          type="button"
          :disabled="isBusy"
          class="px-2.5 py-1 rounded-sm border border-black bg-white text-black font-mono text-xs uppercase cursor-pointer hover:bg-neutral-100 disabled:opacity-50"
          @click="emit('add-test-deal')"
        >
          + Thêm Deal Test
        </button>
      </div>
    </template>

    <div
      v-if="isLoading"
      class="border border-black rounded-sm bg-neutral-50 p-6 text-center font-mono text-xs uppercase text-neutral-600"
    >
      Đang truy vấn crm.lead qua Odoo Web Session...
    </div>

    <div
      v-else-if="deals.length === 0"
      class="border border-black rounded-sm bg-neutral-50 p-6 text-center font-mono text-xs uppercase text-neutral-500"
    >
      Không có Deal nào trong mục đang lọc.
    </div>

    <div v-else class="overflow-x-auto border border-black rounded-sm">
      <table class="w-full border-collapse text-left text-sm">
        <thead>
          <tr
            class="bg-neutral-100 border-b border-black font-mono text-xs uppercase text-black"
          >
            <th class="p-3 w-10 border-r border-black text-center">
              <input
                type="checkbox"
                :checked="allSelected"
                :disabled="isBusy"
                aria-label="Chọn tất cả Deals"
                class="w-4 h-4 accent-black cursor-pointer"
                @change="handleToggleAll"
              />
            </th>
            <th class="p-3 border-r border-black">ID / Phễu</th>
            <th class="p-3 border-r border-black">Công ty &amp; Liên hệ</th>
            <th class="p-3 border-r border-black">Số điện thoại</th>
            <th class="p-3 border-r border-black">Stage</th>
            <th class="p-3 border-r border-black">Instance</th>
            <th class="p-3 border-r border-black">Trạng thái WA</th>
            <th class="p-3 border-r border-black">Gửi tin (Phase 3)</th>
            <th class="p-3">Odoo Sync (Phase 4)</th>
          </tr>
        </thead>

        <tbody class="divide-y divide-black bg-white">
          <tr
            v-for="deal in deals"
            :key="deal.id"
            class="transition-colors duration-150 hover:bg-neutral-100"
          >
            <td class="p-3 border-r border-black text-center align-top">
              <input
                type="checkbox"
                :checked="deal.selected"
                :disabled="isBusy"
                :aria-label="`Chọn Deal ${deal.id}`"
                class="w-4 h-4 accent-black cursor-pointer"
                @change="handleToggleRow(deal.id, $event)"
              />
            </td>

            <td class="p-3 border-r border-black align-top">
              <div class="font-mono text-xs font-semibold text-black">
                #{{ deal.id }}
                <span
                  v-if="deal.priority && deal.priority !== '0'"
                  class="ml-1 px-1.5 py-0.5 border border-black bg-neutral-100"
                >
                  P{{ deal.priority }}
                </span>
                <span
                  v-if="deal.booth"
                  class="ml-1 px-1.5 py-0.5 border border-black bg-white"
                >
                  Booth {{ deal.booth }}
                </span>
              </div>
              <div
                v-if="deal.sgtAreaCampaignNodeId"
                class="mt-1 font-mono text-xs text-neutral-600 max-w-52 break-words"
              >
                {{ deal.sgtAreaCampaignNodeId[1] }}
              </div>
            </td>

            <td class="p-3 border-r border-black align-top">
              <div class="font-semibold text-black">
                {{ deal.partnerName || deal.name || "(Không tên)" }}
              </div>
              <div class="mt-0.5 text-xs text-neutral-600">
                Liên hệ:
                <span class="font-medium text-black">
                  {{ deal.contactName || "--" }}
                </span>
              </div>
              <div
                v-if="deal.website"
                class="mt-0.5 font-mono text-xs text-neutral-500 max-w-48 truncate"
                :title="deal.website"
              >
                {{ deal.website }}
              </div>
            </td>

            <td class="p-3 border-r border-black align-top font-mono text-xs">
              <div v-if="deal.phone" class="font-semibold text-black">
                {{ deal.phone }}
              </div>
              <div v-else class="text-neutral-500">--</div>
            </td>

            <td class="p-3 border-r border-black align-top">
              <span
                class="inline-block px-2 py-0.5 border border-black rounded-sm font-mono text-xs uppercase bg-neutral-50 text-black"
              >
                {{ deal.stageId ? deal.stageId[1] : "--" }}
              </span>
            </td>

            <td class="p-3 border-r border-black align-top">
              <select
                :value="deal.assignedInstance"
                :disabled="isBusy || availableInstances.length === 0"
                class="bg-white border border-black rounded-sm px-2 py-1 font-mono text-xs text-black focus:outline-none focus:ring-1 focus:ring-black"
                @change="handleAssignInstance(deal.id, $event)"
              >
                <option value="">-- Chưa gán --</option>
                <option
                  v-for="inst in availableInstances"
                  :key="inst"
                  :value="inst"
                >
                  {{ inst }}
                </option>
              </select>
            </td>

            <td class="p-3 border-r border-black align-top">
              <div class="flex flex-col gap-1 items-start">
                <span
                  :class="[
                    'inline-block px-2 py-0.5 border rounded-sm font-mono text-xs uppercase',
                    statusClass(deal.waStatus),
                  ]"
                >
                  {{ statusLabel(deal.waStatus) }}
                </span>
                <span
                  v-if="deal.waProvider"
                  class="font-mono text-[11px] uppercase text-neutral-500"
                >
                  via {{ deal.waProvider }}
                </span>
                <span
                  v-if="deal.waMessage"
                  class="text-xs text-neutral-600 max-w-48 break-words"
                >
                  {{ deal.waMessage }}
                </span>
              </div>
            </td>

            <td class="p-3 border-r border-black align-top">
              <div class="flex flex-col gap-1 items-start">
                <span
                  :class="[
                    'inline-block px-2 py-0.5 border rounded-sm font-mono text-xs uppercase',
                    outreachStatusClass(deal.outreachStatus),
                  ]"
                >
                  {{ outreachStatusLabel(deal.outreachStatus) }}
                </span>
                <span
                  v-if="deal.outreachSentAt"
                  class="font-mono text-[11px] text-neutral-500"
                >
                  {{ deal.outreachSentAt }}
                </span>
                <span
                  v-if="deal.outreachMessage"
                  class="text-xs text-neutral-600 max-w-48 break-words"
                >
                  {{ deal.outreachMessage }}
                </span>
              </div>
            </td>

            <td class="p-3 align-top">
              <div class="flex flex-col gap-1 items-start">
                <span
                  :class="[
                    'inline-block px-2 py-0.5 border rounded-sm font-mono text-xs uppercase',
                    odooSyncClass(deal.odooSyncStatus),
                  ]"
                >
                  {{ odooSyncLabel(deal.odooSyncStatus) }}
                </span>
                <span
                  v-if="deal.odooSyncMessage"
                  class="text-xs text-neutral-600 max-w-48 break-words"
                >
                  {{ deal.odooSyncMessage }}
                </span>
                <button
                  v-if="canRetryOdooSync(deal)"
                  type="button"
                  :disabled="isBusy"
                  class="mt-0.5 px-2 py-0.5 rounded-sm border border-black bg-white text-black font-mono text-[11px] uppercase cursor-pointer hover:bg-neutral-100 disabled:opacity-50"
                  @click="emit('retry-sync-odoo', deal)"
                >
                  Sync lại Odoo
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </AppCard>
</template>
