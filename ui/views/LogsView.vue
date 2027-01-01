<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { useRoute } from "vue-router";
import AppButton from "@/components/common/AppButton.vue";
import AppCard from "@/components/common/AppCard.vue";
import UnifiedBotLogsPanel from "@/components/bot-logs/UnifiedBotLogsPanel.vue";
import { useWorkspaceStore } from "@/stores";

type LogsTabId = "unified" | "shell";

const workspaceStore = useWorkspaceStore();
const route = useRoute();

const activeTab = ref<LogsTabId>("unified");
const logViewerRef = ref<HTMLPreElement | null>(null);

const isStandalone = computed(() => route.path === "/logs");
const displayLogs = computed(
  () => workspaceStore.logsError || workspaceStore.logs || "Loading logs...",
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
  <!-- Standalone /logs page: 2-tab switcher preserving shell.log untouched -->
  <div v-if="isStandalone" class="flex flex-col gap-3">
    <div
      class="flex flex-wrap items-center gap-2"
      role="tablist"
      aria-label="Log view switcher"
    >
      <button
        type="button"
        role="tab"
        :aria-selected="activeTab === 'unified'"
        :class="[
          'px-3 py-1.5 rounded-sm border border-black font-mono text-xs uppercase font-semibold cursor-pointer transition-colors duration-150 active:translate-y-0.5',
          activeTab === 'unified'
            ? 'bg-black text-white hover:bg-neutral-800'
            : 'bg-white text-black hover:bg-neutral-100',
        ]"
        @click="activeTab = 'unified'"
      >
        Unified Bot Logs
      </button>
      <button
        type="button"
        role="tab"
        :aria-selected="activeTab === 'shell'"
        :class="[
          'px-3 py-1.5 rounded-sm border border-black font-mono text-xs uppercase font-semibold cursor-pointer transition-colors duration-150 active:translate-y-0.5',
          activeTab === 'shell'
            ? 'bg-black text-white hover:bg-neutral-800'
            : 'bg-white text-black hover:bg-neutral-100',
        ]"
        @click="activeTab = 'shell'"
      >
        System Shell Log (shell.log)
      </button>
    </div>

    <UnifiedBotLogsPanel v-show="activeTab === 'unified'" />

    <AppCard v-show="activeTab === 'shell'" title="Client Logs (shell.log)">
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
        class="m-0 bg-neutral-100 border border-black rounded-sm p-3 overflow-auto font-mono text-xs text-black leading-relaxed whitespace-pre-wrap wrap-break-word h-130"
      >{{ displayLogs }}</pre>
    </AppCard>
  </div>

  <!-- Compact embedded mode in DashboardView -->
  <AppCard v-else title="Client Logs (shell.log)">
    <template #actions>
      <div class="flex items-center gap-2">
        <RouterLink
          to="/logs"
          class="inline-flex items-center px-2.5 py-1.5 rounded-sm font-mono text-xs uppercase font-medium text-black no-underline bg-white border border-black transition-colors duration-150 hover:bg-neutral-100"
        >
          Unified Bot Logs →
        </RouterLink>
        <AppButton
          variant="ghost"
          :loading="workspaceStore.isLoadingLogs"
          @click="workspaceStore.refreshLogs()"
        >
          Refresh
        </AppButton>
      </div>
    </template>

    <pre
      ref="logViewerRef"
      class="m-0 bg-neutral-100 border border-black rounded-sm p-3 overflow-auto font-mono text-xs text-black leading-relaxed whitespace-pre-wrap wrap-break-word h-57.5"
    >{{ displayLogs }}</pre>
  </AppCard>
</template>
