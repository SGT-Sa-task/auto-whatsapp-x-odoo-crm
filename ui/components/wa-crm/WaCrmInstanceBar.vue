<script setup lang="ts">
import AppButton from "@/components/common/AppButton.vue";
import AppCard from "@/components/common/AppCard.vue";
import type {
  WaAssignmentMode,
  WaCheckerConfig,
  WaCheckerProviderId,
  WaVerifyRunState,
} from "@/types/wa-crm.types";

export interface Props {
  availableInstances: string[];
  selectedInstances: string[];
  assignmentMode: WaAssignmentMode;
  checkerConfig: WaCheckerConfig;
  runState: WaVerifyRunState;
  progress: { done: number; total: number };
  selectedWithPhoneCount: number;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  "toggle-instance": [name: string];
  "update:assignmentMode": [mode: WaAssignmentMode];
  "update:primaryProvider": [provider: WaCheckerProviderId];
  "update:apifyToken": [token: string];
  "reassign-instances": [];
  "run-verify": [];
  pause: [];
  resume: [];
  cancel: [];
}>();

function isSelected(name: string): boolean {
  return props.selectedInstances.includes(name);
}

function handleModeChange(event: Event): void {
  emit(
    "update:assignmentMode",
    (event.target as HTMLSelectElement).value as WaAssignmentMode,
  );
}

function handleProviderChange(event: Event): void {
  emit(
    "update:primaryProvider",
    (event.target as HTMLSelectElement).value as WaCheckerProviderId,
  );
}

function handleTokenInput(event: Event): void {
  emit("update:apifyToken", (event.target as HTMLInputElement).value);
}
</script>

<template>
  <AppCard title="Chia tải WhatsApp Instance &amp; Xác thực số (Adapter + Fallback)">
    <template #actions>
      <div class="flex flex-wrap items-center gap-2">
        <span
          v-if="runState !== 'idle'"
          class="px-2.5 py-1 border border-black rounded-sm bg-neutral-100 font-mono text-xs uppercase text-black"
        >
          {{ runState === "paused" ? "PAUSED" : "CHECKING" }}:
          {{ progress.done }} / {{ progress.total }}
        </span>

        <AppButton
          v-if="runState === 'idle'"
          variant="primary"
          :disabled="selectedWithPhoneCount === 0"
          @click="emit('run-verify')"
        >
          Kiểm tra số WA ({{ selectedWithPhoneCount }})
        </AppButton>

        <template v-else>
          <AppButton
            v-if="runState === 'running'"
            variant="secondary"
            @click="emit('pause')"
          >
            Tạm dừng
          </AppButton>
          <AppButton
            v-else
            variant="primary"
            @click="emit('resume')"
          >
            Tiếp tục
          </AppButton>
          <AppButton variant="danger" @click="emit('cancel')">
            Hủy
          </AppButton>
        </template>
      </div>
    </template>

    <div class="flex flex-col gap-4">
      <!-- Instances pool -->
      <div class="flex flex-col gap-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="font-mono text-xs uppercase font-semibold text-black">
            WhatsApp Instances ({{ selectedInstances.length }} đã chọn)
          </span>
          <AppButton
            variant="ghost"
            :disabled="runState !== 'idle' || selectedInstances.length === 0"
            @click="emit('reassign-instances')"
          >
            Chia lại Round-Robin
          </AppButton>
        </div>

        <div class="flex flex-wrap gap-2">
          <button
            v-for="name in availableInstances"
            :key="name"
            type="button"
            :disabled="runState !== 'idle'"
            :class="[
              'px-2.5 py-1.5 rounded-sm border border-black font-mono text-xs cursor-pointer transition-colors duration-150 active:translate-y-0.5 disabled:opacity-50',
              isSelected(name)
                ? 'bg-black text-white font-semibold hover:bg-neutral-800'
                : 'bg-white text-black hover:bg-neutral-100',
            ]"
            @click="emit('toggle-instance', name)"
          >
            {{ name }}
          </button>

          <span
            v-if="availableInstances.length === 0"
            class="font-mono text-xs text-neutral-500 py-1.5"
          >
            [Chưa có WhatsApp Instance nào — kiểm tra mục Instances &amp; QR]
          </span>
        </div>
      </div>

      <!-- Checker Provider Fallback & Assignment mode -->
      <div
        class="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-black"
      >
        <label class="flex flex-col gap-1.5">
          <span class="font-mono text-xs uppercase font-semibold text-black">
            Chiến lược Check số (Fallback Chain)
          </span>
          <select
            :value="checkerConfig.primaryProvider"
            :disabled="runState !== 'idle'"
            class="bg-white border border-black rounded-sm px-3 py-2 text-sm text-black font-sans focus:outline-none focus:ring-1 focus:ring-black"
            @change="handleProviderChange"
          >
            <option value="apify">Apify chính → Fallback Evolution</option>
            <option value="evolution">Evolution chính → Fallback Apify</option>
          </select>
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="font-mono text-xs uppercase font-semibold text-black">
            Apify Token (để trống nếu đã đặt trong .env)
          </span>
          <input
            type="password"
            :value="checkerConfig.apifyToken"
            :disabled="runState !== 'idle'"
            placeholder="apify_api_... (tùy chọn)"
            class="bg-white border border-black rounded-sm px-3 py-2 text-sm text-black font-mono placeholder:text-neutral-400 focus:outline-none focus:ring-1 focus:ring-black"
            @input="handleTokenInput"
          />
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="font-mono text-xs uppercase font-semibold text-black">
            Phân bổ Instance
          </span>
          <select
            :value="assignmentMode"
            :disabled="runState !== 'idle'"
            class="bg-white border border-black rounded-sm px-3 py-2 text-sm text-black font-sans focus:outline-none focus:ring-1 focus:ring-black"
            @change="handleModeChange"
          >
            <option value="round_robin">Tự động xoay vòng (Round-Robin)</option>
            <option value="manual">Chọn tay theo từng dòng</option>
          </select>
        </label>
      </div>
    </div>
  </AppCard>
</template>
