<script setup lang="ts">
export interface Props {
  message?: string | null;
  variant?: 'info' | 'error' | 'success';
}

const props = withDefaults(defineProps<Props>(), {
  message: null,
  variant: 'info',
});

const variantClasses: Record<NonNullable<Props['variant']>, string> = {
  info: 'bg-neutral-50 border-black text-black',
  error: 'bg-neutral-50 border-black text-red-700',
  success: 'bg-neutral-50 border-black text-emerald-700',
};
</script>

<template>
  <div
    v-if="message"
    :class="[
      'px-3 py-2 rounded-sm text-xs font-mono border',
      variantClasses[props.variant],
    ]"
    role="status"
  >
    {{ message }}
  </div>
</template>
