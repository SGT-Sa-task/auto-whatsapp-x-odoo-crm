<script setup lang="ts">
import type { BotChannelId, UnifiedLogEntry } from "@/types/unified-logs.types";
import {
  formatRelativeTime,
  getLevelBadgeClass,
} from "@/utils/unified-logs.utils";
import BotAvatar from "./BotAvatar.vue";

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
</script>

<template>
  <div class="flex-1 flex flex-col bg-white min-h-0" aria-label="Alerts and events">
    <header
      class="px-4 py-2.5 lg:h-15 border-b border-black flex flex-col justify-center shrink-0"
    >
      <div class="flex items-center justify-between gap-2">
        <h2 class="m-0 text-sm font-bold tracking-tight text-black">
          Alerts &amp; Events
        </h2>
        <span
          :class="[
            'min-w-5 h-5 px-1.5 rounded-sm border font-mono text-[10px] font-semibold flex items-center justify-center',
            props.alerts.length > 0
              ? 'bg-red-100 text-red-800 border-red-700/50'
              : 'bg-neutral-100 text-neutral-600 border-black',
          ]"
        >
          {{ props.alerts.length }}
        </span>
      </div>
      <p
        v-if="props.activeChannelId !== 'all'"
        class="m-0 mt-0.5 font-mono text-[10px] uppercase text-neutral-500"
      >
        Filtered: {{ props.activeChannelName }}
      </p>
    </header>

    <div class="flex-1 overflow-y-auto divide-y divide-black">
      <div
        v-if="props.alerts.length === 0"
        class="p-4 text-center space-y-1"
      >
        <p class="m-0 text-xs font-medium text-black">No alerts</p>
        <p class="m-0 text-[11px] font-mono text-neutral-500">
          All recent events are INFO level.
        </p>
      </div>

      <button
        v-for="alert in props.alerts"
        :key="alert.id"
        type="button"
        class="w-full text-left px-3 py-3 bg-white hover:bg-neutral-100 transition-colors duration-150 flex items-start gap-2.5 cursor-pointer border-0"
        @click="emit('jump', alert.id)"
      >
        <BotAvatar
          :channel-id="alert.botId"
          :code="alert.avatarCode"
          :bg-class="alert.avatarBgClass"
          size="sm"
        />

        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-1">
            <span class="text-xs font-semibold text-black truncate">
              {{ alert.botName }}
            </span>
            <span class="font-mono text-[10px] uppercase text-neutral-500">
              [{{ alert.sourceTag }}]
            </span>
            <span
              :class="[
                'px-1 py-0.5 border rounded-sm font-mono text-[9px] font-semibold uppercase',
                getLevelBadgeClass(alert.level),
              ]"
            >
              {{ alert.level }}
            </span>
          </div>

          <p class="m-0 mt-1 text-xs text-neutral-800 line-clamp-2 leading-snug">
            {{ alert.message }}
          </p>

          <span class="inline-block mt-1 font-mono text-[10px] text-neutral-500">
            {{ formatRelativeTime(alert.timestampMs, props.nowMs) }}
          </span>
        </div>
      </button>
    </div>

    <div class="px-3 py-2.5 border-t border-black bg-neutral-50">
      <p class="m-0 text-[10px] font-mono text-neutral-500 leading-relaxed">
        Only WARN, ERROR, and PAUSED events appear here. Click an alert to jump to message.
      </p>
    </div>
  </div>
</template>
