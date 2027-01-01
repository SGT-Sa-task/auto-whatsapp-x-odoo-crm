<script setup lang="ts">
import type {
  BotChannelSummary,
  BotLogLevelFilter,
  UnifiedLogDateGroup,
} from "@/types/unified-logs.types";
import {
  getBubbleSurfaceClass,
  getLevelBadgeClass,
} from "@/utils/unified-logs.utils";
import { nextTick, ref, watch } from "vue";
import BotAvatar from "./BotAvatar.vue";

export interface Props {
  activeChannel: BotChannelSummary;
  groupedMessages: UnifiedLogDateGroup[];
  filteredCount: number;
  totalCount: number;
  levelFilter: BotLogLevelFilter;
  streamQuery: string;
  autoScroll: boolean;
  debugEnabled: boolean;
  hiddenDebugCount: number;
  isRefreshing: boolean;
  highlightedEntryId: string | null;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  "update:levelFilter": [value: BotLogLevelFilter];
  "update:streamQuery": [value: string];
  "update:autoScroll": [value: boolean];
  "update:debugEnabled": [value: boolean];
  clear: [];
  refresh: [];
}>();

const levelOptions: readonly BotLogLevelFilter[] = [
  "ALL",
  "INFO",
  "WARN",
  "ERROR",
];
const feedRef = ref<HTMLDivElement | null>(null);

function scrollToBottom(): void {
  if (!feedRef.value) return;
  feedRef.value.scrollTop = feedRef.value.scrollHeight;
}

function handleQueryInput(event: Event): void {
  const target = event.target as HTMLInputElement;
  emit("update:streamQuery", target.value);
}

watch(
  () => props.filteredCount,
  async () => {
    if (!props.autoScroll) return;
    await nextTick();
    scrollToBottom();
  },
);

watch(
  () => props.highlightedEntryId,
  async (entryId) => {
    if (!entryId) return;
    await nextTick();
    const el = feedRef.value?.querySelector(
      `[data-log-id="${CSS.escape(entryId)}"]`,
    );
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  },
);

function getStatusPillClass(status: string): string {
  if (status === "PAUSED_FOR_HUMAN") {
    return "bg-orange-100 text-orange-800 border-orange-700/50";
  }
  if (status === "RUNNING" || status === "CONNECTED") {
    return "bg-emerald-100 text-emerald-800 border-emerald-700/50";
  }
  return "bg-neutral-100 text-black border-black";
}
</script>

<template>
  <section
    class="flex flex-col bg-neutral-50 min-h-0"
    aria-label="Log message stream"
  >
    <!-- Header -->
    <header
      class="px-4 py-2.5 lg:min-h-15 bg-white border-b border-black flex flex-wrap items-center justify-between gap-3 shrink-0"
    >
      <div class="flex items-center gap-3 min-w-0">
        <BotAvatar
          :channel-id="props.activeChannel.id"
          :code="props.activeChannel.avatarCode"
          :bg-class="props.activeChannel.avatarBgClass"
          size="md"
        />
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <h2
              class="m-0 text-sm font-bold tracking-tight text-black truncate"
            >
              {{ props.activeChannel.name }}
            </h2>
            <span
              v-if="props.activeChannel.statusPill"
              :class="[
                'px-1.5 py-0.5 rounded-sm border font-mono text-[10px] font-semibold uppercase',
                getStatusPillClass(props.activeChannel.statusPill),
              ]"
            >
              {{ props.activeChannel.statusPill }}
            </span>
          </div>
          <p class="m-0 text-[11px] font-mono text-neutral-500 truncate">
            {{ props.activeChannel.statusSubtitle }}
          </p>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-1.5 shrink-0">
        <button
          v-if="props.activeChannel.id !== 'all'"
          type="button"
          :class="[
            'px-2.5 py-1 rounded-sm border border-black font-mono text-[10px] uppercase font-medium cursor-pointer transition-colors duration-150 active:translate-y-0.5',
            props.debugEnabled
              ? 'bg-black text-white hover:bg-neutral-800'
              : 'bg-white text-black hover:bg-neutral-100',
          ]"
          :title="
            props.hiddenDebugCount > 0
              ? `${props.hiddenDebugCount} debug log(s) hidden`
              : 'Toggle debug-tier logs'
          "
          @click="emit('update:debugEnabled', !props.debugEnabled)"
        >
          Debug: {{ props.debugEnabled ? "ON" : "OFF" }}
          <span v-if="!props.debugEnabled && props.hiddenDebugCount > 0">
            ({{ props.hiddenDebugCount }})
          </span>
        </button>
        <button
          type="button"
          :class="[
            'px-2.5 py-1 rounded-sm border border-black font-mono text-[10px] uppercase font-medium cursor-pointer transition-colors duration-150 active:translate-y-0.5',
            props.autoScroll
              ? 'bg-black text-white hover:bg-neutral-800'
              : 'bg-white text-black hover:bg-neutral-100',
          ]"
          @click="emit('update:autoScroll', !props.autoScroll)"
        >
          Auto-scroll: {{ props.autoScroll ? "ON" : "OFF" }}
        </button>
        <button
          type="button"
          class="px-2.5 py-1 rounded-sm border border-black bg-white text-black font-mono text-[10px] uppercase font-medium cursor-pointer transition-colors duration-150 hover:bg-neutral-100 active:translate-y-0.5"
          @click="emit('clear')"
        >
          Clear UI
        </button>
        <button
          type="button"
          :disabled="props.isRefreshing"
          class="px-2.5 py-1 rounded-sm border border-black bg-white text-black font-mono text-[10px] uppercase font-medium cursor-pointer transition-colors duration-150 hover:bg-neutral-100 active:translate-y-0.5 disabled:opacity-50"
          @click="emit('refresh')"
        >
          {{ props.isRefreshing ? "Syncing..." : "Refresh" }}
        </button>
      </div>
    </header>

    <!-- Message Feed -->
    <div ref="feedRef" class="flex-1 overflow-y-auto px-4 py-4 space-y-4">
      <div
        v-if="props.groupedMessages.length === 0"
        class="h-full min-h-60 flex flex-col items-center justify-center text-center gap-2"
      >
        <div
          class="w-10 h-10 rounded-sm border border-black bg-white flex items-center justify-center font-mono text-xs text-neutral-500"
        >
          [0]
        </div>
        <p class="m-0 text-sm font-medium text-black">
          Chưa có dòng log nào khớp bộ lọc
        </p>
        <p class="m-0 text-xs font-mono text-neutral-500 max-w-sm">
          <template v-if="props.activeChannel.id === 'all'">
            Chưa có sự kiện quan trọng (milestone / cảnh báo). Chọn từng bot bên
            trái để xem log chi tiết.
          </template>
          <template v-else>
            Log mới từ {{ props.activeChannel.name }} sẽ xuất hiện tại đây theo
            dạng message.
          </template>
        </p>
      </div>

      <template v-else>
        <div
          v-for="group in props.groupedMessages"
          :key="group.dateKey"
          class="space-y-3"
        >
          <div class="flex justify-center">
            <span
              class="px-2.5 py-0.5 bg-white border border-black rounded-sm font-mono text-[10px] uppercase font-semibold text-neutral-700"
            >
              {{ group.dateLabel }}
            </span>
          </div>

          <article
            v-for="entry in group.items"
            :key="entry.id"
            :data-log-id="entry.id"
            :class="[
              'flex items-start gap-2.5 rounded-sm p-1 -m-1 transition-colors duration-150',
              props.highlightedEntryId === entry.id
                ? 'bg-neutral-200 ring-2 ring-black'
                : '',
            ]"
          >
            <BotAvatar
              :channel-id="entry.botId"
              :code="entry.avatarCode"
              :bg-class="entry.avatarBgClass"
              size="sm"
            />

            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-1.5 mb-1">
                <span class="text-xs font-semibold text-black">{{
                  entry.botName
                }}</span>
                <span
                  class="px-1 py-0.5 bg-neutral-100 border border-black/30 rounded-sm font-mono text-[10px] uppercase text-neutral-700"
                >
                  [{{ entry.sourceTag }}]
                </span>
                <span
                  :class="[
                    'px-1.5 py-0.5 border rounded-sm font-mono text-[10px] font-semibold uppercase',
                    getLevelBadgeClass(entry.level),
                  ]"
                >
                  {{ entry.level }}
                </span>
                <span
                  v-if="entry.tier === 'debug'"
                  class="px-1 py-0.5 bg-neutral-200 border border-black/30 rounded-sm font-mono text-[10px] uppercase text-neutral-700"
                >
                  DEBUG
                </span>
                <span
                  v-else-if="
                    entry.tier === 'milestone' &&
                    props.activeChannel.id !== 'all'
                  "
                  class="px-1 py-0.5 bg-black text-white border border-black rounded-sm font-mono text-[10px] uppercase"
                >
                  MILESTONE
                </span>
                <span class="font-mono text-[10px] text-neutral-500">
                  {{ entry.timeLabel }}
                </span>
              </div>

              <div
                :class="[
                  'inline-block max-w-full px-3 py-2 border border-black rounded-sm text-xs text-black leading-relaxed whitespace-pre-wrap wrap-break-word',
                  getBubbleSurfaceClass(entry.level),
                ]"
              >
                <p class="m-0">{{ entry.message }}</p>

                <div
                  v-if="entry.metadata.length > 0"
                  class="mt-2 pt-1.5 border-t border-black/15 flex flex-wrap gap-1.5"
                >
                  <span
                    v-for="(chip, idx) in entry.metadata"
                    :key="`${chip.label}-${idx}`"
                    class="px-1.5 py-0.5 bg-white border border-black/40 rounded-sm font-mono text-[10px] uppercase text-neutral-700"
                  >
                    {{ chip.label }}: {{ chip.value }}
                  </span>
                </div>
              </div>
            </div>
          </article>
        </div>
      </template>
    </div>

    <!-- Bottom Filter Bar -->
    <footer
      class="px-3 py-2.5 bg-white border-t border-black flex flex-wrap items-center gap-2"
    >
      <div class="relative flex-1 min-w-45">
        <svg
          class="w-3.5 h-3.5 text-neutral-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
        </svg>
        <input
          :value="props.streamQuery"
          type="text"
          :placeholder="`Filter ${props.activeChannel.name} logs...`"
          class="w-full pl-8 pr-3 py-1.5 bg-white border border-black rounded-sm text-xs text-black placeholder:text-neutral-500 focus:outline-none focus:ring-1 focus:ring-black"
          @input="handleQueryInput"
        />
      </div>

      <div
        class="flex items-center gap-1"
        role="group"
        aria-label="Filter by log level"
      >
        <button
          v-for="lvl in levelOptions"
          :key="lvl"
          type="button"
          :class="[
            'px-2 py-1 rounded-sm border border-black font-mono text-[10px] uppercase font-semibold cursor-pointer transition-colors duration-150 active:translate-y-0.5',
            props.levelFilter === lvl
              ? 'bg-black text-white hover:bg-neutral-800'
              : 'bg-white text-black hover:bg-neutral-100',
          ]"
          @click="emit('update:levelFilter', lvl)"
        >
          {{ lvl }}
        </button>
      </div>

      <span
        class="font-mono text-[10px] uppercase text-neutral-500 shrink-0 ml-auto"
      >
        {{ props.filteredCount }} / {{ props.totalCount }} LOGS
      </span>
    </footer>
  </section>
</template>
