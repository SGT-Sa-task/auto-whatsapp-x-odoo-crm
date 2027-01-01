<script setup lang="ts">
import { ref } from "vue";
import { useUnifiedBotTasks } from "@/composables/useUnifiedBotTasks";
import type {
  BotChannelId,
  RightPanelTabId,
  UnifiedLogEntry,
} from "@/types/unified-logs.types";
import LogAlertsPanel from "./LogAlertsPanel.vue";
import LogTasksPanel from "./LogTasksPanel.vue";

export interface Props {
  alerts: UnifiedLogEntry[];
  activeChannelId: BotChannelId;
  activeChannelName: string;
  nowMs: number;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  jump: [entryId: string];
}>();

const {
  tasks,
  activeTaskCount,
  busyTaskId,
  confirmStopTaskId,
  requestStopConfirm,
  cancelStopConfirm,
  executeAction,
} = useUnifiedBotTasks();

const activeTab = ref<RightPanelTabId>("tasks");
</script>

<template>
  <aside
    class="flex flex-col bg-white border-t lg:border-t-0 lg:border-l border-black min-h-0"
    aria-label="Running tasks and alerts"
  >
    <LogTasksPanel
      v-if="activeTab === 'tasks'"
      :tasks="tasks"
      :active-count="activeTaskCount"
      :busy-task-id="busyTaskId"
      :confirm-stop-task-id="confirmStopTaskId"
      @action="executeAction"
      @request-stop="requestStopConfirm"
      @cancel-stop="cancelStopConfirm"
    />

    <LogAlertsPanel
      v-else
      :alerts="props.alerts"
      :active-channel-id="props.activeChannelId"
      :active-channel-name="props.activeChannelName"
      :now-ms="props.nowMs"
      @jump="emit('jump', $event)"
    />

    <!-- Bottom Tab Switcher aligned with center filter bar -->
    <div
      class="grid grid-cols-2 border-t border-black divide-x divide-black shrink-0"
      role="tablist"
      aria-label="Right sidebar tabs"
    >
      <button
        type="button"
        role="tab"
        :aria-selected="activeTab === 'tasks'"
        :class="[
          'py-2.5 px-2 font-mono text-[10px] uppercase font-semibold cursor-pointer transition-colors duration-150 border-0 flex items-center justify-center gap-1.5',
          activeTab === 'tasks'
            ? 'bg-black text-white hover:bg-neutral-800'
            : 'bg-white text-black hover:bg-neutral-100',
        ]"
        @click="activeTab = 'tasks'"
      >
        <span>TASKS ({{ activeTaskCount }})</span>
      </button>

      <button
        type="button"
        role="tab"
        :aria-selected="activeTab === 'alerts'"
        :class="[
          'py-2.5 px-2 font-mono text-[10px] uppercase font-semibold cursor-pointer transition-colors duration-150 border-0 flex items-center justify-center gap-1.5',
          activeTab === 'alerts'
            ? 'bg-black text-white hover:bg-neutral-800'
            : 'bg-white text-black hover:bg-neutral-100',
        ]"
        @click="activeTab = 'alerts'"
      >
        <span>ALERTS ({{ props.alerts.length }})</span>
        <span
          v-if="props.alerts.length > 0 && activeTab !== 'alerts'"
          class="w-1.5 h-1.5 rounded-full bg-red-600"
          aria-hidden="true"
        />
      </button>
    </div>
  </aside>
</template>
