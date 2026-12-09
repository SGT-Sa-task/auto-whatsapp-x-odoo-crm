<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/AppButton.vue";
import AppCard from "@/components/common/AppCard.vue";
import type { CrmProgress, CrmRunState } from "@/types/crm.types";

export interface Props {
  dealsCount: number;
  selectedCount: number;
  validSelectedCount: number;
  runState: CrmRunState;
  progress: CrmProgress;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  "run-check": [];
  "run-send": [];
  pause: [];
  resume: [];
  cancel: [];
}>();

const isBusy = computed(() => props.runState !== "idle");
const progressPercent = computed(() => {
  if (props.progress.total === 0) return 0;
  return Math.round((props.progress.processed / props.progress.total) * 100);
});

const activeStep = computed(() => {
  if (props.runState === "running_check") return 2;
  if (props.runState === "running_send") return 4;
  if (props.validSelectedCount > 0) return 3;
  if (props.dealsCount > 0) return 2;
  return 1;
});

const steps = [
  { num: 1, title: "Load Deals" },
  { num: 2, title: "Bulk Check WA" },
  { num: 3, title: "Review & Filter" },
  { num: 4, title: "Send & Sync Odoo" },
] as const;
</script>

<template>
  <AppCard>
    <div class="flex flex-col gap-4">
      <!-- 4-Step Pipeline Indicator -->
      <div class="grid grid-cols-2 md:grid-cols-4 gap-2">
        <div
          v-for="step in steps"
          :key="step.num"
          :class="[
            'px-3 py-2 border border-black rounded-sm flex items-center justify-between gap-2',
            activeStep === step.num
              ? 'bg-black text-white'
              : activeStep > step.num
                ? 'bg-neutral-100 text-black'
                : 'bg-white text-neutral-500',
          ]"
        >
          <span class="font-mono text-xs uppercase font-semibold">
            {{ step.num }}. {{ step.title }}
          </span>
          <span
            v-if="activeStep > step.num"
            class="font-mono text-xs font-bold"
          >
            ✓
          </span>
        </div>
      </div>

      <!-- Action Buttons & Live Progress -->
      <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div class="flex flex-wrap items-center gap-2">
          <AppButton
            variant="primary"
            :disabled="isBusy || selectedCount === 0"
            @click="emit('run-check')"
          >
            Check WhatsApp ({{ selectedCount }})
          </AppButton>

          <AppButton
            variant="primary"
            :disabled="isBusy || validSelectedCount === 0"
            @click="emit('run-send')"
          >
            Send &amp; Sync Odoo ({{ validSelectedCount }})
          </AppButton>

          <AppButton
            v-if="runState === 'running_check' || runState === 'running_send'"
            variant="secondary"
            @click="emit('pause')"
          >
            Pause
          </AppButton>

          <AppButton
            v-if="runState === 'paused'"
            variant="secondary"
            @click="emit('resume')"
          >
            Resume
          </AppButton>

          <AppButton
            v-if="isBusy"
            variant="danger"
            @click="emit('cancel')"
          >
            Cancel
          </AppButton>
        </div>

        <div class="flex items-center gap-3 font-mono text-xs">
          <span class="text-black font-semibold">
            {{
              runState === "paused"
                ? "[PAUSED]"
                : isBusy
                  ? "[RUNNING]"
                  : "[READY]"
            }}
          </span>
          <span v-if="progress.total > 0" class="text-neutral-700">
            {{ progress.processed }}/{{ progress.total }} ({{ progressPercent }}%)
            · OK: {{ progress.succeeded }} · ERR: {{ progress.failed }}
          </span>
        </div>
      </div>

      <!-- Minimal Black Progress Bar -->
      <div
        v-if="progress.total > 0"
        class="w-full h-2.5 bg-neutral-100 border border-black rounded-sm overflow-hidden"
      >
        <div
          class="h-full bg-black transition-all duration-150"
          :style="{ width: `${progressPercent}%` }"
        />
      </div>
    </div>
  </AppCard>
</template>
