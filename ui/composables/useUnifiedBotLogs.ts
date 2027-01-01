import { computed, onMounted, onUnmounted, ref } from "vue";
import { isTauriRuntime } from "@/services/plugins/tauri";
import {
  useAutoCrmDealStore,
  useChromeProfilesStore,
  useFbShareStore,
  useSgtCommentStore,
  useWaBaileysStore,
} from "@/stores";
import type {
  BotChannelId,
  BotChannelSummary,
  BotId,
  BotLogLevelFilter,
  BotLogMetadataChip,
  UnifiedLogEntry,
} from "@/types/unified-logs.types";
import {
  BOT_CHANNELS,
  BOT_META_MAP,
  filterUnifiedLogs,
  formatDateKey,
  formatShortTimeLabel,
  formatTimeLabel,
  getChannelById,
  groupLogsByDate,
  isAlertLevel,
  isVisibleInMainChannel,
  normalizeLevel,
  normalizeTier,
  parseTimestampToMs,
} from "@/utils/unified-logs.utils";

const MAX_UNIFIED_LOGS = 400;

export function useUnifiedBotLogs() {
  const autoCrmStore = useAutoCrmDealStore();
  const waBaileysStore = useWaBaileysStore();
  const fbShareStore = useFbShareStore();
  const sgtCommentStore = useSgtCommentStore();
  const chromeStore = useChromeProfilesStore();

  const activeChannelId = ref<BotChannelId>("all");
  const channelQuery = ref("");
  const streamQuery = ref("");
  const levelFilter = ref<BotLogLevelFilter>("ALL");
  const autoScroll = ref(true);
  // Dev builds enable debug logs by default; production builds hide them unless toggled on.
  const debugEnabled = ref<boolean>(import.meta.env.DEV);
  const isRefreshing = ref(false);
  const nowMs = ref(Date.now());
  const highlightedEntryId = ref<string | null>(null);

  /**
   * Non-destructive UI clear watermarks per channel so clearing here
   * does not wipe the legacy log cards in individual feature views.
   */
  const clearedBefore = ref<Partial<Record<BotChannelId, number>>>({});

  let tickTimer: ReturnType<typeof setInterval> | null = null;
  let highlightTimer: ReturnType<typeof setTimeout> | null = null;

  async function initListeners(): Promise<void> {
    if (!isTauriRuntime()) return;
    await Promise.allSettled([
      chromeStore.initEventListener(),
      fbShareStore.initListener(),
      waBaileysStore.initEventListener(),
      sgtCommentStore.initListener(),
    ]);
  }

  async function refreshStatus(): Promise<void> {
    if (!isTauriRuntime()) return;
    isRefreshing.value = true;
    try {
      await Promise.allSettled([
        chromeStore.loadProfiles(),
        sgtCommentStore.refreshAll(),
        waBaileysStore.refreshStatus(),
      ]);
      nowMs.value = Date.now();
    } finally {
      isRefreshing.value = false;
    }
  }

  onMounted(() => {
    void initListeners();
    tickTimer = setInterval(() => {
      nowMs.value = Date.now();
    }, 30_000);
  });

  onUnmounted(() => {
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    if (highlightTimer) {
      clearTimeout(highlightTimer);
      highlightTimer = null;
    }
  });

  function isVisibleAfterClear(botId: BotId, timestampMs: number): boolean {
    const allCut = clearedBefore.value.all ?? 0;
    const botCut = clearedBefore.value[botId] ?? 0;
    const cutoff = Math.max(allCut, botCut);
    return timestampMs > cutoff;
  }

  const allEntries = computed<UnifiedLogEntry[]>(() => {
    const fallbackNow = nowMs.value;
    const entries: UnifiedLogEntry[] = [];

    // 1. Bot: CRM & WhatsApp (Auto CRM Lead Deal + WA Baileys)
    const crmWaMeta = BOT_META_MAP.crm_wa;
    for (const item of autoCrmStore.logs) {
      const ts = parseTimestampToMs(item.timestamp, fallbackNow);
      if (!isVisibleAfterClear("crm_wa", ts)) continue;
      const level = normalizeLevel(item.level);
      entries.push({
        id: `crm-${item.id}`,
        botId: "crm_wa",
        botName: crmWaMeta.name,
        avatarCode: crmWaMeta.avatarCode,
        avatarBgClass: crmWaMeta.avatarBgClass,
        sourceTag: "CRM",
        level,
        tier: normalizeTier(item.tier, level),
        message: item.message,
        timestampMs: ts,
        timeLabel: formatTimeLabel(ts),
        dateKey: formatDateKey(ts),
        metadata: [],
      });
    }

    for (const item of waBaileysStore.logEntries) {
      if (!isVisibleAfterClear("crm_wa", item.timestampMs)) continue;
      const level = normalizeLevel(item.level);
      entries.push({
        id: item.id,
        botId: "crm_wa",
        botName: crmWaMeta.name,
        avatarCode: crmWaMeta.avatarCode,
        avatarBgClass: crmWaMeta.avatarBgClass,
        sourceTag: "WA",
        level,
        tier: normalizeTier(item.tier, level),
        message: item.message,
        timestampMs: item.timestampMs,
        timeLabel: formatTimeLabel(item.timestampMs),
        dateKey: formatDateKey(item.timestampMs),
        metadata: waBaileysStore.activeAccountId
          ? [{ label: "ACCOUNT", value: waBaileysStore.activeAccountId }]
          : [],
      });
    }

    // 2. Bot: Facebook (FB Auto Share + Auto Comment)
    const fbMeta = BOT_META_MAP.facebook;
    fbShareStore.logs.forEach((ev, idx) => {
      const ts = parseTimestampToMs(ev.timestamp, fallbackNow);
      if (!isVisibleAfterClear("facebook", ts)) return;
      const metadata: BotLogMetadataChip[] = [];
      if (ev.profileId) metadata.push({ label: "PROFILE", value: ev.profileId });
      if (ev.kind && ev.kind !== "log") metadata.push({ label: "EVENT", value: ev.kind });
      const level = normalizeLevel(ev.level, ev.kind);
      entries.push({
        id: `fb-${ev.timestamp}-${idx}`,
        botId: "facebook",
        botName: fbMeta.name,
        avatarCode: fbMeta.avatarCode,
        avatarBgClass: fbMeta.avatarBgClass,
        sourceTag: "FB",
        level,
        tier: normalizeTier(ev.tier, level),
        message: ev.message,
        timestampMs: ts,
        timeLabel: formatTimeLabel(ts),
        dateKey: formatDateKey(ts),
        metadata,
      });
    });

    sgtCommentStore.logs.forEach((ev, idx) => {
      const ts = parseTimestampToMs(ev.timestamp, fallbackNow);
      if (!isVisibleAfterClear("facebook", ts)) return;
      const metadata: BotLogMetadataChip[] = [];
      if (ev.task_id !== null) metadata.push({ label: "TASK", value: `#${ev.task_id}` });
      const level = normalizeLevel(ev.level);
      entries.push({
        id: `cmt-${ev.timestamp}-${ev.task_id ?? "none"}-${idx}`,
        botId: "facebook",
        botName: fbMeta.name,
        avatarCode: fbMeta.avatarCode,
        avatarBgClass: fbMeta.avatarBgClass,
        sourceTag: "CMT",
        level,
        tier: normalizeTier(ev.tier, level),
        message: ev.message,
        timestampMs: ts,
        timeLabel: formatTimeLabel(ts),
        dateKey: formatDateKey(ts),
        metadata,
      });
    });

    // 3. Bot: Chrome Sidecar
    const chromeMeta = BOT_META_MAP.chrome;
    chromeStore.logs.forEach((ev, idx) => {
      const ts = parseTimestampToMs(ev.timestamp, fallbackNow);
      if (!isVisibleAfterClear("chrome", ts)) return;
      const metadata: BotLogMetadataChip[] = [];
      if (ev.profileId) metadata.push({ label: "PROFILE", value: ev.profileId });
      if (ev.eventType && ev.eventType !== "log") {
        metadata.push({ label: "EVENT", value: ev.eventType });
      }
      if (ev.reason) metadata.push({ label: "REASON", value: ev.reason });
      const level = normalizeLevel(ev.level, ev.eventType);
      entries.push({
        id: `chrome-${ev.timestamp}-${ev.profileId}-${idx}`,
        botId: "chrome",
        botName: chromeMeta.name,
        avatarCode: chromeMeta.avatarCode,
        avatarBgClass: chromeMeta.avatarBgClass,
        sourceTag: "CHROME",
        level,
        tier: normalizeTier(ev.tier, level),
        message: ev.message,
        timestampMs: ts,
        timeLabel: formatTimeLabel(ts),
        dateKey: formatDateKey(ts),
        metadata,
      });
    });

    return entries
      .sort((a, b) => b.timestampMs - a.timestampMs)
      .slice(0, MAX_UNIFIED_LOGS);
  });

  function resolveChannelStatus(channelId: BotChannelId): {
    statusPill: string | null;
    subtitle: string;
  } {
    if (channelId === "chrome") {
      const pausedProfile = chromeStore.profiles.find(
        (p) => p.status === "paused_for_human",
      );
      if (pausedProfile) {
        return {
          statusPill: "PAUSED_FOR_HUMAN",
          subtitle: `Profile: ${pausedProfile.name}`,
        };
      }
      const runningProfile = chromeStore.profiles.find((p) => p.status === "running");
      if (runningProfile) {
        return {
          statusPill: "RUNNING",
          subtitle: `Profile: ${runningProfile.name}`,
        };
      }
      return {
        statusPill: null,
        subtitle: `${chromeStore.profiles.length} profile(s)`,
      };
    }

    if (channelId === "facebook") {
      if (sgtCommentStore.snapshot.state === "paused_for_human" || fbShareStore.isPaused) {
        return {
          statusPill: "PAUSED_FOR_HUMAN",
          subtitle: "FB Auto Share + Auto Comment",
        };
      }
      if (sgtCommentStore.snapshot.state === "running" || fbShareStore.isRunning) {
        return {
          statusPill: "RUNNING",
          subtitle: "FB Auto Share + Auto Comment",
        };
      }
      return {
        statusPill: null,
        subtitle: "FB Auto Share + Auto Comment",
      };
    }

    if (channelId === "crm_wa") {
      if (waBaileysStore.status === "open") {
        return {
          statusPill: "CONNECTED",
          subtitle: waBaileysStore.phone
            ? `WA: ${waBaileysStore.phone}`
            : "Auto CRM + WA Baileys",
        };
      }
      if (waBaileysStore.status === "connecting") {
        return {
          statusPill: "CONNECTING",
          subtitle: "Auto CRM + WA Baileys",
        };
      }
      return {
        statusPill: null,
        subtitle: "Auto CRM + WA Baileys",
      };
    }

    return {
      statusPill: null,
      subtitle: "Milestones & alerts only",
    };
  }

  function scopedEntriesForChannel(channelId: BotChannelId): UnifiedLogEntry[] {
    if (channelId === "all") {
      return allEntries.value.filter(isVisibleInMainChannel);
    }
    return allEntries.value.filter((entry) => {
      if (entry.botId !== channelId) return false;
      if (!debugEnabled.value && entry.tier === "debug") return false;
      return true;
    });
  }

  const channels = computed<BotChannelSummary[]>(() => {
    const query = channelQuery.value.trim().toLowerCase();

    return BOT_CHANNELS.map((meta) => {
      const scoped = scopedEntriesForChannel(meta.id);
      const latest = scoped[0];
      const alertCount = scoped.filter((entry) => isAlertLevel(entry.level)).length;
      const { statusPill, subtitle } = resolveChannelStatus(meta.id);
      const lastTimeLabel = latest ? formatShortTimeLabel(latest.timestampMs) : "--:--";
      const lastMessage = latest
        ? meta.id === "all"
          ? `[${latest.sourceTag}] ${latest.message}`
          : latest.message
        : meta.id === "all"
          ? "Chưa có milestone / cảnh báo"
          : meta.description;

      const statusSubtitle = latest
        ? `${subtitle} · Last event ${latest.timeLabel}`
        : `${subtitle} · No events yet`;

      return {
        id: meta.id,
        name: meta.name,
        avatarCode: meta.avatarCode,
        avatarBgClass: meta.avatarBgClass,
        lastMessage,
        lastTimeLabel,
        totalCount: scoped.length,
        alertCount,
        statusPill,
        statusSubtitle,
      };
    }).filter((channel) => {
      if (!query) return true;
      return (
        channel.name.toLowerCase().includes(query) ||
        channel.lastMessage.toLowerCase().includes(query)
      );
    });
  });

  const activeChannel = computed<BotChannelSummary>(() => {
    const found = channels.value.find((c) => c.id === activeChannelId.value);
    if (found) return found;
    const meta = getChannelById(activeChannelId.value);
    const { statusPill, subtitle } = resolveChannelStatus(meta.id);
    return {
      id: meta.id,
      name: meta.name,
      avatarCode: meta.avatarCode,
      avatarBgClass: meta.avatarBgClass,
      lastMessage: meta.description,
      lastTimeLabel: "--:--",
      totalCount: 0,
      alertCount: 0,
      statusPill,
      statusSubtitle: `${subtitle} · No events yet`,
    };
  });

  const totalInChannel = computed<number>(
    () => scopedEntriesForChannel(activeChannelId.value).length,
  );

  const hiddenDebugCount = computed<number>(() => {
    if (activeChannelId.value === "all" || debugEnabled.value) return 0;
    return allEntries.value.filter(
      (entry) => entry.botId === activeChannelId.value && entry.tier === "debug",
    ).length;
  });

  const filteredMessages = computed<UnifiedLogEntry[]>(() =>
    filterUnifiedLogs(allEntries.value, {
      channelId: activeChannelId.value,
      levelFilter: levelFilter.value,
      query: streamQuery.value,
      debugEnabled: debugEnabled.value,
    }),
  );

  const groupedMessages = computed(() =>
    groupLogsByDate(filteredMessages.value, nowMs.value),
  );

  const alertEntries = computed<UnifiedLogEntry[]>(() => {
    const scoped =
      activeChannelId.value === "all"
        ? allEntries.value
        : allEntries.value.filter((entry) => entry.botId === activeChannelId.value);
    return scoped.filter((entry) => isAlertLevel(entry.level)).slice(0, 40);
  });

  function selectChannel(id: BotChannelId): void {
    activeChannelId.value = id;
    highlightedEntryId.value = null;
  }

  function clearCurrentChannel(): void {
    const now = Date.now();
    clearedBefore.value = {
      ...clearedBefore.value,
      [activeChannelId.value]: now,
    };
    highlightedEntryId.value = null;
  }

  function jumpToEntry(entryId: string): void {
    if (levelFilter.value !== "ALL") {
      levelFilter.value = "ALL";
    }
    if (streamQuery.value.trim()) {
      streamQuery.value = "";
    }
    highlightedEntryId.value = entryId;
    if (highlightTimer) {
      clearTimeout(highlightTimer);
    }
    highlightTimer = setTimeout(() => {
      highlightedEntryId.value = null;
    }, 2200);
  }

  return {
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
  };
}
