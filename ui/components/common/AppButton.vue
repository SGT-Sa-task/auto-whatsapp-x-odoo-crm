<script setup lang="ts">
export interface Props {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  type?: 'button' | 'submit' | 'reset';
  disabled?: boolean;
  loading?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  variant: 'secondary',
  type: 'button',
  disabled: false,
  loading: false,
});

const variantClasses: Record<NonNullable<Props['variant']>, string> = {
  primary:
    'border-black bg-black text-white font-semibold px-3 py-2 text-xs font-mono uppercase hover:bg-neutral-800',
  secondary:
    'border-black bg-white text-black font-medium px-3 py-2 text-xs font-mono uppercase hover:bg-neutral-100',
  danger:
    'border-black bg-white text-red-700 font-medium px-3 py-2 text-xs font-mono uppercase hover:bg-neutral-100',
  ghost:
    'border-black bg-transparent text-black font-medium px-2.5 py-1.5 text-xs font-mono uppercase hover:bg-neutral-100',
};
</script>

<template>
  <button
    :type="props.type"
    :disabled="props.disabled || props.loading"
    :class="[
      'inline-flex items-center justify-center rounded-sm border cursor-pointer transition-colors transition-transform duration-150 active:translate-y-0.5 disabled:opacity-50 disabled:cursor-not-allowed',
      variantClasses[props.variant],
    ]"
  >
    <slot />
  </button>
</template>
