<script setup lang="ts">
import AppButton from '@/components/common/AppButton.vue';

export interface Props {
  loading?: boolean;
}

withDefaults(defineProps<Props>(), {
  loading: false,
});

const instanceName = defineModel<string>({ default: '' });

const emit = defineEmits<{
  submit: [name: string];
}>();

function handleSubmit(): void {
  const clean = instanceName.value.trim();
  if (!clean) return;
  emit('submit', clean);
}
</script>

<template>
  <form class="flex gap-2" @submit.prevent="handleSubmit">
    <input
      v-model="instanceName"
      type="text"
      placeholder="Instance name (e.g. main-office)"
      pattern="[a-zA-Z0-9_-]+"
      class="flex-1 bg-white border border-black rounded-sm px-3 py-2 text-black text-sm font-sans placeholder:text-neutral-500 focus:outline-none focus:ring-1 focus:ring-black"
      required
    />
    <AppButton type="submit" variant="primary" :loading="loading">
      Create &amp; Connect
    </AppButton>
  </form>
</template>
