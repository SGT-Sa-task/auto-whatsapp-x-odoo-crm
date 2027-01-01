<script setup lang="ts">
import type {
  BotTaskActionKind,
  BotTaskStatus,
  UnifiedBotTask,
} from "@/types/unified-logs.types";
import BotAvatar from "./BotAvatar.vue";

export interface Props {
  tasks: UnifiedBotTask[];
  activeCount: number;
  busyTaskId: string | null;
  confirmStopTaskId: string | null;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  action: [task: UnifiedBotTask, action: BotTaskActionKind];
  requestStop: [taskId: string];
  cancelStop: [];
}>();

function getStatusPillClass(status: BotTaskStatus): string {
  switch (status) {
    case "running":
    case "connected":
      return "bg-emerald-100 text-emerald-800 border-emerald-700/50";
    case "paused_for_human":
      return "bg-orange-100 text-orange-800 border-orange-700/50";
    case "waiting_queue":
    case "connecting":
    case "stopping":
      return "bg-amber-100 text-amber-800 border-amber-700/50";
    case "error":
      return "bg-red-100 text-red-800 border-red-700/50";
    default:
      return "bg-neutral-100 text-neutral-700 border-black/40";
  }
}

function getProgressPercent(done: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((done / total) * 100)));
}
</script>

<template>
  <div class="flex-1 flex flex-col bg-white min-h-0" aria-label="Running tasks">
    <header
      class="px-4 py-2.5 lg:h-15 border-b border-black flex flex-col justify-center shrink-0"
    >
      <div class="flex items-center justify-between gap-2">
        <h2 class="m-0 text-sm font-bold tracking-tight text-black">
          Running Tasks
        </h2>
        <span
          :class="[
            'px-1.5 py-0.5 rounded-sm border font-mono text-[10px] font-semibold uppercase',
            props.activeCount > 0
              ? 'bg-emerald-100 text-emerald-800 border-emerald-700/50'
              : 'bg-neutral-100 text-neutral-700 border-black',
          ]"
        >
          {{ props.activeCount }} ACTIVE
        </span>
      </div>
      <p class="m-0 mt-0.5 font-mono text-[10px] uppercase text-neutral-500">
        Global · All bots
      </p>
    </header>

    <div class="flex-1 overflow-y-auto divide-y divide-black">
      <div
        v-for="task in props.tasks"
        :key="task.id"
        class="px-3 py-3 bg-white space-y-2"
      >
        <div class="flex items-start gap-2.5">
          <BotAvatar
            :channel-id="task.botId"
            :code="task.avatarCode"
            :bg-class="task.avatarBgClass"
            size="sm"
          />

          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-1">
              <span class="text-xs font-semibold text-black truncate">
                {{ task.botName }}
              </span>
              <span class="font-mono text-[10px] uppercase text-neutral-500">
                [{{ task.sourceTag }}]
              </span>
              <span
                :class="[
                  'px-1 py-0.5 border rounded-sm font-mono text-[9px] font-semibold uppercase',
                  getStatusPillClass(task.status),
                ]"
              >
                {{ task.statusLabel }}
              </span>
            </div>

            <p class="m-0 mt-1 text-xs font-medium text-black leading-snug">
              {{ task.title }}
            </p>
            <p class="m-0 mt-0.5 text-[11px] font-mono text-neutral-500 truncate">
              {{ task.subtitle }}
            </p>

            <div
              v-if="task.progress"
              class="mt-1.5 h-1.5 w-full bg-neutral-100 border border-black rounded-sm overflow-hidden"
            >
              <div
                class="h-full bg-black transition-all duration-150"
                :style="{
                  width: `${getProgressPercent(task.progress.done, task.progress.total)}%`,
                }"
              />
            </div>
          </div>
        </div>

        <!-- Inline Actions -->
        <div class="flex flex-wrap items-center gap-1.5 pl-9">
          <template v-if="props.confirmStopTaskId === task.id">
            <button
              type="button"
              :disabled="props.busyTaskId === task.id"
              class="px-2 py-1 rounded-sm border border-red-700 bg-red-600 text-white font-mono text-[10px] uppercase font-semibold cursor-pointer transition-colors duration-150 hover:bg-red-700 disabled:opacity-50"
              @click="emit('action', task, 'stop')"
            >
              Confirm Stop?
            </button>
            <button
              type="button"
              class="px-2 py-1 rounded-sm border border-black bg-white text-black font-mono text-[10px] uppercase font-medium cursor-pointer transition-colors duration-150 hover:bg-neutral-100"
              @click="emit('cancelStop')"
            >
              Cancel
            </button>
          </template>

          <template v-else>
            <button
              v-if="task.canResume"
              type="button"
              :disabled="props.busyTaskId === task.id"
              class="px-2 py-1 rounded-sm border border-black bg-black text-white font-mono text-[10px] uppercase font-semibold cursor-pointer transition-colors duration-150 hover:bg-neutral-800 active:translate-y-0.5 disabled:opacity-50"
              @click="emit('action', task, 'resume')"
            >
              Resume
            </button>

            <button
              v-if="task.canRun"
              type="button"
              :disabled="props.busyTaskId === task.id"
              class="px-2 py-1 rounded-sm border border-black bg-black text-white font-mono text-[10px] uppercase font-semibold cursor-pointer transition-colors duration-150 hover:bg-neutral-800 active:translate-y-0.5 disabled:opacity-50"
              @click="emit('action', task, 'run')"
            >
              {{ task.runLabel ?? "Run" }}
            </button>

            <button
              v-if="task.canShow"
              type="button"
              :disabled="props.busyTaskId === task.id"
              class="px-2 py-1 rounded-sm border border-black bg-white text-black font-mono text-[10px] uppercase font-medium cursor-pointer transition-colors duration-150 hover:bg-neutral-100 active:translate-y-0.5 disabled:opacity-50"
              @click="emit('action', task, 'show')"
            >
              Show
            </button>

            <button
              v-if="task.canStop"
              type="button"
              :disabled="props.busyTaskId === task.id"
              class="px-2 py-1 rounded-sm border border-red-700 bg-white text-red-700 font-mono text-[10px] uppercase font-semibold cursor-pointer transition-colors duration-150 hover:bg-red-50 active:translate-y-0.5 disabled:opacity-50"
              @click="emit('requestStop', task.id)"
            >
              Stop
            </button>

            <RouterLink
              :to="task.routeTo"
              class="px-2 py-1 rounded-sm border border-black bg-white text-black no-underline font-mono text-[10px] uppercase font-medium transition-colors duration-150 hover:bg-neutral-100 ml-auto"
            >
              Open ↗
            </RouterLink>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>
