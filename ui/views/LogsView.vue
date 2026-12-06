<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import AppButton from '@/components/common/AppButton.vue';
import AppCard from '@/components/common/AppCard.vue';
import { useWorkspaceStore } from '@/stores';

const workspaceStore = useWorkspaceStore();
const route = useRoute();

const logViewerRef = ref<HTMLPreElement | null>(null);

const isStandalone = computed(() => route.path === '/logs');
const displayLogs = computed(
  () => workspaceStore.logsError || workspaceStore.logs || 'Loading logs...',
);

watch(
  () => workspaceStore.logs,
  async () => {
    await nextTick();
    if (logViewerRef.value) {
      logViewerRef.value.scrollTop = logViewerRef.value.scrollHeight;
    }
  },
);
</script>

<template>
  <AppCard title="Client Logs (shell.log)">
    <template #actions>
      <AppButton
        variant="ghost"
        :loading="workspaceStore.isLoadingLogs"
        @click="workspaceStore.refreshLogs()"
      >
        Refresh
      </AppButton>
    </template>

    <pre
      ref="logViewerRef"
      :class="[
        'm-0 bg-neutral-100 border border-black rounded-sm p-3 overflow-auto font-mono text-xs text-black leading-relaxed whitespace-pre-wrap break-words',
        isStandalone ? 'h-[460px]' : 'h-[230px]',
      ]"
    >{{ displayLogs }}</pre>
  </AppCard>
</template>
