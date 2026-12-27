<script setup lang="ts">
import AppButton from "./AppButton.vue";

export interface Props {
  open: boolean;
  title?: string;
  closable?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  closable: true,
});
const emit = defineEmits<{
  close: [];
}>();
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-1000"
      @click.self="emit('close')"
    >
      <div
        class="w-full max-w-115 bg-white border-2 border-black rounded-sm shadow-[2px_2px_0px_0px_#000] p-6 flex flex-col gap-4"
        role="dialog"
        aria-modal="true"
      >
        <div
          class="flex justify-between items-center gap-3 border-b border-black pb-3"
        >
          <h2 class="text-base font-bold tracking-tight text-black m-0">
            {{ title }}
          </h2>
          <AppButton v-if="closable" variant="ghost" @click="emit('close')"
            >Đóng</AppButton
          >
        </div>
        <div>
          <slot />
        </div>
        <div v-if="$slots.footer" class="flex justify-end gap-2">
          <slot name="footer" />
        </div>
      </div>
    </div>
  </Teleport>
</template>
