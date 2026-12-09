<script setup lang="ts">
import { computed, reactive, watch } from "vue";
import AppButton from "@/components/common/AppButton.vue";
import AppModal from "@/components/common/AppModal.vue";
import type { CrmDeal, CrmPipelineConfig, OdooStageItem } from "@/types/crm.types";
import { renderDealTemplate } from "@/utils/crm.utils";

export interface Props {
  open: boolean;
  config: CrmPipelineConfig;
  stages: OdooStageItem[];
  previewDeal?: CrmDeal | null;
}

const props = withDefaults(defineProps<Props>(), {
  previewDeal: null,
});

const emit = defineEmits<{
  close: [];
  save: [
    patch: Pick<
      CrmPipelineConfig,
      "messageTemplate" | "syncNoteToOdoo" | "targetStageIdOnSuccess"
    >,
  ];
}>();

const variables = [
  "{customer_name}",
  "{partner_name}",
  "{deal_name}",
  "{phone}",
  "{booth}",
  "{expected_revenue}",
] as const;

const form = reactive({
  messageTemplate: props.config.messageTemplate,
  syncNoteToOdoo: props.config.syncNoteToOdoo,
  targetStageIdOnSuccess: props.config.targetStageIdOnSuccess,
});

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      form.messageTemplate = props.config.messageTemplate;
      form.syncNoteToOdoo = props.config.syncNoteToOdoo;
      form.targetStageIdOnSuccess = props.config.targetStageIdOnSuccess;
    }
  },
);

const sampleDeal: CrmDeal = {
  id: 19253,
  name: "Ecobubble Equipment Sdn Bhd",
  partnerName: "Ecobubble Equipment Sdn Bhd",
  customerName: "Hanson",
  email: "hanson@ecobubble.my",
  phone: "+60 12-345 6789",
  countryPhoneCode: 60,
  normalizedPhone: "60123456789",
  stageId: 1,
  stageName: "1.Cơ hội",
  booth: "1102",
  expectedRevenue: 45000000,
  selected: true,
  assignedInstance: "main-office",
  waStatus: "valid",
  sendStatus: "idle",
  lastError: null,
  updatedAt: null,
};

const previewText = computed(() =>
  renderDealTemplate(form.messageTemplate, props.previewDeal ?? sampleDeal),
);

function insertVariable(token: string): void {
  form.messageTemplate = `${form.messageTemplate}${form.messageTemplate.endsWith(" ") || !form.messageTemplate ? "" : " "}${token}`;
}

function handleSave(): void {
  emit("save", {
    messageTemplate: form.messageTemplate,
    syncNoteToOdoo: form.syncNoteToOdoo,
    targetStageIdOnSuccess: form.targetStageIdOnSuccess,
  });
  emit("close");
}
</script>

<template>
  <AppModal
    :open="open"
    title="Message Template & Odoo Sync"
    @close="emit('close')"
  >
    <div class="flex flex-col gap-4">
      <div class="flex flex-col gap-2">
        <div class="flex items-center justify-between gap-2">
          <span class="font-mono text-xs uppercase font-semibold text-black">
            Template Tin Nhắn
          </span>
          <span class="font-mono text-xs text-neutral-500">
            Click để chèn biến
          </span>
        </div>

        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="token in variables"
            :key="token"
            type="button"
            class="px-2 py-1 border border-black bg-neutral-100 hover:bg-neutral-200 rounded-sm font-mono text-xs text-black cursor-pointer transition-colors duration-150"
            @click="insertVariable(token)"
          >
            + {{ token }}
          </button>
        </div>

        <textarea
          v-model="form.messageTemplate"
          rows="4"
          placeholder="Nhập nội dung tin nhắn WhatsApp..."
          class="w-full px-3 py-2 text-sm bg-white text-black border border-black rounded-sm focus:outline-none focus:bg-neutral-50"
        />
      </div>

      <div class="border border-black bg-neutral-50 p-3 rounded-sm flex flex-col gap-1">
        <span class="font-mono text-xs uppercase font-semibold text-neutral-600">
          Preview ({{ (previewDeal ?? sampleDeal).customerName }})
        </span>
        <p class="text-xs text-black whitespace-pre-wrap m-0">
          {{ previewText || "(Trống)" }}
        </p>
      </div>

      <div class="border-t border-black pt-3 flex flex-col gap-3">
        <label class="flex items-center gap-2 cursor-pointer">
          <input
            v-model="form.syncNoteToOdoo"
            type="checkbox"
            class="w-4 h-4 accent-black"
          />
          <span class="text-sm font-medium text-black">
            Tự động ghi log & cập nhật lại Odoo Deal sau khi gửi thành công
          </span>
        </label>

        <label v-if="form.syncNoteToOdoo" class="flex flex-col gap-1">
          <span class="font-mono text-xs uppercase font-semibold text-black">
            Chuyển sang Stage (crm.stage)
          </span>
          <select
            v-model="form.targetStageIdOnSuccess"
            class="w-full px-3 py-2 text-sm bg-white text-black border border-black rounded-sm focus:outline-none focus:bg-neutral-50"
          >
            <option :value="null">-- Chỉ ghi note, không đổi stage --</option>
            <option
              v-for="st in stages"
              :key="st.id"
              :value="st.id"
            >
              #{{ st.id }} · {{ st.name }}
            </option>
          </select>
        </label>
      </div>
    </div>

    <template #footer>
      <AppButton variant="ghost" @click="emit('close')">Cancel</AppButton>
      <AppButton variant="primary" @click="handleSave">
        Apply Template
      </AppButton>
    </template>
  </AppModal>
</template>
