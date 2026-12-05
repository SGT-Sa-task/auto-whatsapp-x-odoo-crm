<script setup lang="ts">
export interface Props {
  variant?: 'ready' | 'warn' | 'error';
  label: string;
}

const props = withDefaults(defineProps<Props>(), {
  variant: 'warn',
});

const variantClasses: Record<NonNullable<Props['variant']>, string> = {
  ready: 'bg-white text-emerald-700 border-black',
  warn: 'bg-white text-amber-700 border-black',
  error: 'bg-white text-red-700 border-black',
};
</script>

<template>
  <span
    :class="[
      'px-2.5 py-1 rounded-sm font-mono text-xs uppercase font-semibold border',
      variantClasses[props.variant],
    ]"
  >
    {{ label }}
  </span>
</template>
