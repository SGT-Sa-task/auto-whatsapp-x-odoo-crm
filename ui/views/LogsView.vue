<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import AppButton from '@/components/common/AppButton.vue';
import AppCard from '@/components/common/AppCard.vue';
import { useAppStore } from '@/stores';

const appStore = useAppStore();
const route = useRoute();

const logViewerRef = ref<HTMLPreElement | null>(null);

const isStandalone = computed(() => route.path === '/logs');
const displayLogs = computed(
  () => appStore.logsError || appStore.logs || 'Loading logs...',
);

watch(
  () => appStore.logs,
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
        :loading="appStore.isLoadingLogs"
        @click="appStore.refreshLogs()"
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
