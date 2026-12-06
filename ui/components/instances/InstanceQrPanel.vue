<script setup lang="ts">
import AppButton from "@/components/common/AppButton.vue";
import type { QrPanelState } from "@/composables";

export interface Props {
  panel: QrPanelState;
}

defineProps<Props>();

const emit = defineEmits<{
  close: [];
}>();
</script>

<template>
  <div
    v-if="panel.visible"
    class="bg-neutral-50 border border-black rounded-sm p-4"
  >
    <div
      class="flex justify-between items-center mb-3 border-b border-black pb-2"
    >
      <h3 class="m-0 text-sm font-bold tracking-tight text-black">
        {{ panel.title }}
      </h3>
      <AppButton variant="ghost" @click="emit('close')"> Close </AppButton>
    </div>
    <div class="flex flex-col items-center gap-2">
      <img
        v-if="panel.imageUrl"
        :src="panel.imageUrl"
        alt="WhatsApp QR Code"
        class="max-w-55 border border-black rounded-none bg-white p-2"
      />
      <div
        v-if="panel.codeText"
        class="font-mono text-xs bg-white border border-black px-3 py-2 rounded-sm break-all text-black"
      >
        {{ panel.codeText }}
      </div>
      <p v-if="panel.hint" class="text-neutral-600 text-xs font-mono m-0">
        {{ panel.hint }}
      </p>
    </div>
  </div>
</template>
