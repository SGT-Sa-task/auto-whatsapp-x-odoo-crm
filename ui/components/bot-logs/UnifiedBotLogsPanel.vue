<script setup lang="ts">
import { useUnifiedBotLogs } from "@/composables/useUnifiedBotLogs";
import LogAlertsPanel from "./LogAlertsPanel.vue";
import LogChannelList from "./LogChannelList.vue";
import LogMessageStream from "./LogMessageStream.vue";

const {
  channels,
  activeChannelId,
  activeChannel,
  channelQuery,
  streamQuery,
  levelFilter,
  autoScroll,
  debugEnabled,
  hiddenDebugCount,
  isRefreshing,
  nowMs,
  highlightedEntryId,
  totalInChannel,
  filteredMessages,
  groupedMessages,
  alertEntries,
  selectChannel,
  clearCurrentChannel,
  refreshStatus,
  jumpToEntry,
} = useUnifiedBotLogs();
</script>

<template>
  <div
    class="bg-white border border-black rounded-sm grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)_270px] min-h-[600px] lg:h-[calc(100vh-220px)] lg:max-h-[760px] overflow-hidden"
  >
    <LogChannelList
      :channels="channels"
      :active-channel-id="activeChannelId"
      :search-query="channelQuery"
      @select="selectChannel"
      @update:search-query="channelQuery = $event"
    />

    <LogMessageStream
      :active-channel="activeChannel"
      :grouped-messages="groupedMessages"
      :filtered-count="filteredMessages.length"
      :total-count="totalInChannel"
      :level-filter="levelFilter"
      :stream-query="streamQuery"
      :auto-scroll="autoScroll"
      :debug-enabled="debugEnabled"
      :hidden-debug-count="hiddenDebugCount"
      :is-refreshing="isRefreshing"
      :highlighted-entry-id="highlightedEntryId"
      @update:level-filter="levelFilter = $event"
      @update:stream-query="streamQuery = $event"
      @update:auto-scroll="autoScroll = $event"
      @update:debug-enabled="debugEnabled = $event"
      @clear="clearCurrentChannel"
      @refresh="refreshStatus"
    />

    <LogAlertsPanel
      :alerts="alertEntries"
      :active-channel-id="activeChannelId"
      :active-channel-name="activeChannel.name"
      :now-ms="nowMs"
      @jump="jumpToEntry"
    />
  </div>
</template>
