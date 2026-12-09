<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/AppButton.vue";
import AppCard from "@/components/common/AppCard.vue";
import type {
  CrmDeal,
  DealFilterTab,
  DealSendStatus,
  DealWaStatus,
} from "@/types/crm.types";

export interface Props {
  deals: CrmDeal[];
  activeTab: DealFilterTab;
  tabCounts: Record<DealFilterTab, number>;
  availableInstances: string[];
  isPipelineBusy: boolean;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  "update:activeTab": [tab: DealFilterTab];
  "toggle-deal": [dealId: number, selected: boolean];
  "toggle-all": [selected: boolean];
  "select-valid-only": [];
  "assign-instance": [dealId: number, instanceName: string];
}>();

const tabs: { key: DealFilterTab; label: string }[] = [
  { key: "all", label: "All" },
  { key: "valid", label: "Valid WA" },
  { key: "invalid_or_error", label: "No WA / Error" },
  { key: "sent_or_synced", label: "Sent / Synced" },
  { key: "failed", label: "Failed" },
];

const allVisibleSelected = computed(
  () => props.deals.length > 0 && props.deals.every((d) => d.selected),
);

function waBadgeClass(status: DealWaStatus): string {
  switch (status) {
    case "valid":
      return "text-emerald-700 border-black bg-white";
    case "checking":
      return "text-amber-700 border-black bg-neutral-100";
    case "invalid":
    case "no_phone":
    case "error":
      return "text-red-700 border-black bg-white";
    default:
      return "text-neutral-600 border-black bg-white";
  }
}

function sendBadgeClass(status: DealSendStatus): string {
  switch (status) {
    case "synced":
    case "sent":
      return "text-emerald-700 border-black bg-white";
    case "sending":
      return "text-amber-700 border-black bg-neutral-100";
    case "failed":
      return "text-red-700 border-black bg-white";
    default:
      return "text-neutral-500 border-black bg-white";
  }
}

function formatMoney(amount: number): string {
  return new Intl.NumberFormat("vi-VN").format(amount || 0);
}
</script>

<template>
  <AppCard title="Odoo CRM Deals Queue">
    <template #actions>
      <AppButton
        variant="secondary"
        :disabled="isPipelineBusy || tabCounts.valid === 0"
        @click="emit('select-valid-only')"
      >
        Select Valid WA Only ({{ tabCounts.valid }})
      </AppButton>
    </template>

    <!-- Filter Tabs -->
    <div class="flex flex-wrap gap-1.5 border-b border-black pb-3">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        type="button"
        :class="[
          'px-2.5 py-1.5 rounded-sm border border-black font-mono text-xs uppercase cursor-pointer transition-colors duration-150',
          activeTab === tab.key
            ? 'bg-black text-white font-semibold'
            : 'bg-white text-black hover:bg-neutral-100',
        ]"
        @click="emit('update:activeTab', tab.key)"
      >
        {{ tab.label }} ({{ tabCounts[tab.key] }})
      </button>
    </div>

    <!-- Deals Table -->
    <div class="overflow-x-auto border border-black rounded-sm">
      <table class="w-full border-collapse text-left text-sm">
        <thead>
          <tr class="bg-neutral-100 border-b border-black font-mono text-xs uppercase">
            <th class="p-2.5 w-10 text-center">
              <input
                type="checkbox"
                class="w-4 h-4 accent-black cursor-pointer"
                :checked="allVisibleSelected"
                :disabled="isPipelineBusy || deals.length === 0"
                @change="
                  emit(
                    'toggle-all',
                    ($event.target as HTMLInputElement).checked,
                  )
                "
              />
            </th>
            <th class="p-2.5">Deal / Khách hàng</th>
            <th class="p-2.5">Số điện thoại</th>
            <th class="p-2.5">Stage</th>
            <th class="p-2.5">Instance</th>
            <th class="p-2.5">WA Check</th>
            <th class="p-2.5">Send &amp; Sync</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-black">
          <tr v-if="deals.length === 0">
            <td
              colspan="7"
              class="p-6 text-center font-mono text-xs text-neutral-500"
            >
              Không có Deal nào phù hợp. Bấm "Load Deals" để tải dữ liệu từ Odoo.
            </td>
          </tr>

          <tr
            v-for="deal in deals"
            :key="deal.id"
            class="hover:bg-neutral-50 transition-colors duration-150"
          >
            <td class="p-2.5 text-center align-top">
              <input
                type="checkbox"
                class="w-4 h-4 accent-black cursor-pointer mt-1"
                :checked="deal.selected"
                :disabled="isPipelineBusy"
                @change="
                  emit(
                    'toggle-deal',
                    deal.id,
                    ($event.target as HTMLInputElement).checked,
                  )
                "
              />
            </td>

            <td class="p-2.5 align-top">
              <div class="font-semibold text-black">
                #{{ deal.id }} · {{ deal.name }}
              </div>
              <div class="text-xs text-neutral-600">
                {{ deal.customerName }} · {{ formatMoney(deal.expectedRevenue) }} VNĐ
              </div>
              <div
                v-if="deal.lastError"
                class="mt-1 font-mono text-xs text-red-700"
              >
                ERR: {{ deal.lastError }}
              </div>
            </td>

            <td class="p-2.5 align-top font-mono text-xs">
              <div class="text-black">{{ deal.phone || "--" }}</div>
              <div
                v-if="deal.normalizedPhone"
                class="text-neutral-500"
              >
                → {{ deal.normalizedPhone }}
              </div>
            </td>

            <td class="p-2.5 align-top">
              <span
                class="inline-block px-2 py-0.5 border border-black rounded-sm font-mono text-xs uppercase bg-white"
              >
                {{ deal.stageName }}
              </span>
            </td>

            <td class="p-2.5 align-top">
              <select
                :value="deal.assignedInstance"
                :disabled="isPipelineBusy || availableInstances.length === 0"
                class="px-2 py-1 text-xs font-mono bg-white text-black border border-black rounded-sm disabled:opacity-50"
                @change="
                  emit(
                    'assign-instance',
                    deal.id,
                    ($event.target as HTMLSelectElement).value,
                  )
                "
              >
                <option value="">-- Chọn --</option>
                <option
                  v-for="inst in availableInstances"
                  :key="inst"
                  :value="inst"
                >
                  {{ inst }}
                </option>
              </select>
            </td>

            <td class="p-2.5 align-top">
              <span
                :class="[
                  'inline-block px-2 py-0.5 border rounded-sm font-mono text-xs uppercase font-semibold',
                  waBadgeClass(deal.waStatus),
                ]"
              >
                {{ deal.waStatus }}
              </span>
            </td>

            <td class="p-2.5 align-top">
              <span
                :class="[
                  'inline-block px-2 py-0.5 border rounded-sm font-mono text-xs uppercase font-semibold',
                  sendBadgeClass(deal.sendStatus),
                ]"
              >
                {{ deal.sendStatus }}
              </span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </AppCard>
</template>
