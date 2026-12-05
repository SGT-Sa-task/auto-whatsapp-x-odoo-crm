<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue';
import { usePolling } from '@/composables/usePolling';
import { useTauriEvent } from '@/composables/useTauriEvent';
import MainLayout from '@/layouts/MainLayout.vue';
import { useAppStore, useInstancesStore, useSettingsStore } from '@/stores';

const appStore = useAppStore();
const settingsStore = useSettingsStore();
const instancesStore = useInstancesStore();

useTauriEvent('client-status', (payload) => {
  appStore.applyStatus(payload);
  if (payload.connected && payload.authenticated) {
    void instancesStore.refreshInstances();
  }
});

useTauriEvent('test-event', (payload) => {
  console.log(payload);
});

usePolling(() => appStore.refreshLogs(), 8000, true);

function handleContextMenu(event: MouseEvent): void {
  const target = event.target as HTMLElement | null;
  if (
    target &&
    (target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'CODE' ||
      target.tagName === 'PRE')
  ) {
    return;
  }
  event.preventDefault();
}

onMounted(async () => {
  document.addEventListener('contextmenu', handleContextMenu);
  await settingsStore.loadConfig();
  const status = await appStore.refreshStatus();
  if (status?.connected && status.authenticated) {
    await instancesStore.refreshInstances();
  }
});

onUnmounted(() => {
  document.removeEventListener('contextmenu', handleContextMenu);
});
</script>

<template>
  <MainLayout>
    <RouterView />
  </MainLayout>
</template>
