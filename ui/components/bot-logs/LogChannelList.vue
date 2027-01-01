<script setup lang="ts">
import type { BotChannelId, BotChannelSummary } from "@/types/unified-logs.types";
import BotAvatar from "./BotAvatar.vue";

export interface Props {
  channels: BotChannelSummary[];
  activeChannelId: BotChannelId;
  searchQuery: string;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  select: [channelId: BotChannelId];
  "update:searchQuery": [value: string];
}>();

function handleSearchInput(event: Event): void {
  const target = event.target as HTMLInputElement;
  emit("update:searchQuery", target.value);
}
</script>

<template>
  <aside
    class="flex flex-col bg-white border-b lg:border-b-0 lg:border-r border-black min-h-0"
    aria-label="Bot channels"
  >
    <header
      class="px-4 py-2.5 lg:h-15 border-b border-black flex items-center justify-between gap-2 shrink-0"
    >
      <h2 class="m-0 text-sm font-bold tracking-tight text-black">Bot Channels</h2>
      <span class="font-mono text-[10px] uppercase text-neutral-500">
        {{ props.channels.length }} ITEMS
      </span>
    </header>

    <div class="p-3 border-b border-black bg-neutral-50">
      <div class="relative">
        <svg
          class="w-4 h-4 text-neutral-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" />
        </svg>
        <input
          :value="props.searchQuery"
          type="text"
          placeholder="Search bots or logs..."
          class="w-full pl-8 pr-3 py-1.5 bg-white border border-black rounded-sm text-xs text-black placeholder:text-neutral-500 focus:outline-none focus:ring-1 focus:ring-black"
          @input="handleSearchInput"
        />
      </div>
    </div>

    <div class="flex-1 overflow-y-auto divide-y divide-black">
      <div
        v-if="props.channels.length === 0"
        class="p-4 text-xs font-mono text-neutral-500 text-center"
      >
        No matching bots.
      </div>

      <button
        v-for="channel in props.channels"
        :key="channel.id"
        type="button"
        :class="[
          'w-full text-left px-3 py-3 flex items-center gap-3 transition-colors duration-150 cursor-pointer border-0',
          channel.id === props.activeChannelId
            ? 'bg-black text-white hover:bg-neutral-900'
            : 'bg-white text-black hover:bg-neutral-100',
        ]"
        @click="emit('select', channel.id)"
      >
        <BotAvatar
          :channel-id="channel.id"
          :code="channel.avatarCode"
          :bg-class="channel.avatarBgClass"
          size="md"
          :ring-light="channel.id === props.activeChannelId"
        />

        <div class="min-w-0 flex-1">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-semibold truncate">{{ channel.name }}</span>
            <span
              :class="[
                'font-mono text-[10px] shrink-0',
                channel.id === props.activeChannelId
                  ? 'text-neutral-300'
                  : 'text-neutral-500',
              ]"
            >
              {{ channel.lastTimeLabel }}
            </span>
          </div>

          <div class="mt-0.5 flex items-center justify-between gap-2">
            <p
              :class="[
                'm-0 text-[11px] truncate',
                channel.id === props.activeChannelId
                  ? 'text-neutral-300'
                  : 'text-neutral-600',
              ]"
            >
              {{ channel.lastMessage }}
            </p>

            <span
              v-if="channel.alertCount > 0"
              :class="[
                'shrink-0 min-w-5 h-4 px-1 rounded-sm font-mono text-[10px] font-semibold flex items-center justify-center border',
                channel.id === props.activeChannelId
                  ? 'bg-white text-black border-white'
                  : 'bg-red-100 text-red-800 border-red-700/50',
              ]"
              :title="`${channel.alertCount} alert(s)`"
            >
              {{ channel.alertCount }}
            </span>
            <span
              v-else-if="channel.totalCount > 0"
              :class="[
                'shrink-0 min-w-5 h-4 px-1 rounded-sm font-mono text-[10px] font-semibold flex items-center justify-center border',
                channel.id === props.activeChannelId
                  ? 'bg-white text-black border-white'
                  : 'bg-neutral-100 text-black border-black',
              ]"
            >
              {{ channel.totalCount }}
            </span>
          </div>
        </div>
      </button>
    </div>
  </aside>
</template>
