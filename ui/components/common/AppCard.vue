<script setup lang="ts">
export interface Props {
  title?: string;
}

defineProps<Props>();
</script>

<template>
  <section
    class="bg-white border border-black rounded-sm shadow-[2px_2px_0px_0px_#000] p-4 flex flex-col gap-4"
  >
    <div
      v-if="title || $slots.header || $slots.actions"
      class="flex justify-between items-center gap-3 border-b border-black pb-3"
    >
      <slot name="header">
        <h2 class="text-base font-bold tracking-tight text-black m-0">{{ title }}</h2>
      </slot>
      <div v-if="$slots.actions">
        <slot name="actions" />
      </div>
    </div>
    <slot />
  </section>
</template>
