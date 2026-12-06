<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue';
import { usePolling } from '@/composables/usePolling';
import { useTauriEvent } from '@/composables/useTauriEvent';
import MainLayout from '@/layouts/MainLayout.vue';
import { useWorkspaceStore } from '@/stores';

const workspaceStore = useWorkspaceStore();

useTauriEvent('client-status', (payload) => {
  workspaceStore.applyStatus(payload);
  if (payload.connected && payload.authenticated) {
    void workspaceStore.refreshInstances();
  }
});

useTauriEvent('test-event', (payload) => {
  console.log(payload);
});

usePolling(() => workspaceStore.refreshLogs(), 8000, true);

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
  const status = await workspaceStore.refreshStatus();
  if (status?.connected && status.authenticated) {
    await workspaceStore.refreshInstances();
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
