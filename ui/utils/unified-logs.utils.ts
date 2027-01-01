import type {
  BotChannelId,
  BotChannelMeta,
  BotId,
  BotLogLevel,
  BotLogLevelFilter,
  BotLogTier,
  UnifiedLogDateGroup,
  UnifiedLogEntry,
  UnifiedLogFilterOptions,
} from "@/types/unified-logs.types";

export const BOT_CHANNELS: readonly BotChannelMeta[] = [
  {
    id: "all",
    name: "All Bots",
    avatarCode: "AB",
    avatarBgClass: "bg-zinc-900 text-white",
    subTags: ["CRM", "WA", "FB", "CMT", "CHROME"],
    description: "3 bots",
  },
  {
    id: "crm_wa",
    name: "CRM & WhatsApp",
    avatarCode: "CW",
    avatarBgClass: "bg-emerald-500 text-white",
    subTags: ["CRM", "WA"],
    description: "Auto CRM + WA Baileys",
  },
  {
    id: "facebook",
    name: "Facebook Bot",
    avatarCode: "FB",
    avatarBgClass: "bg-indigo-600 text-white",
    subTags: ["FB", "CMT"],
    description: "FB Auto Share + Auto Comment",
  },
  {
    id: "chrome",
    name: "Chrome Sidecar",
    avatarCode: "CS",
    avatarBgClass: "bg-amber-600 text-white",
    subTags: ["CHROME"],
    description: "Playwright Chrome profiles",
  },
] as const;

export const BOT_META_MAP: Record<BotId, BotChannelMeta> = {
  crm_wa: BOT_CHANNELS[1],
  facebook: BOT_CHANNELS[2],
  chrome: BOT_CHANNELS[3],
};

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * Parses ISO strings, epoch strings, or locale time-only strings (e.g. `14:32:10` / `2:32:10 PM`).
 */
export function parseTimestampToMs(
  raw: string | undefined,
  fallbackMs: number,
): number {
  if (!raw) return fallbackMs;
  const trimmed = raw.trim();
  if (!trimmed) return fallbackMs;

  const direct = Date.parse(trimmed);
  if (!Number.isNaN(direct)) {
    return direct;
  }

  const timeOnlyMatch = trimmed.match(
    /^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?$/i,
  );
  if (timeOnlyMatch) {
    const base = new Date(fallbackMs);
    let hours = Number(timeOnlyMatch[1]);
    const minutes = Number(timeOnlyMatch[2]);
    const seconds = Number(timeOnlyMatch[3] ?? "0");
    const period = timeOnlyMatch[4]?.toUpperCase();

    if (period === "PM" && hours < 12) hours += 12;
    if (period === "AM" && hours === 12) hours = 0;

    base.setHours(hours, minutes, seconds, 0);
    return base.getTime();
  }

  return fallbackMs;
}

export function formatTimeLabel(timestampMs: number): string {
  const date = new Date(timestampMs);
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

export function formatShortTimeLabel(timestampMs: number): string {
  const date = new Date(timestampMs);
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function formatDateKey(timestampMs: number): string {
  const date = new Date(timestampMs);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function formatDateDividerLabel(dateKey: string, nowMs: number): string {
  const todayKey = formatDateKey(nowMs);
  if (dateKey === todayKey) {
    return `TODAY · ${dateKey}`;
  }
  const yesterdayKey = formatDateKey(nowMs - 86_400_000);
  if (dateKey === yesterdayKey) {
    return `YESTERDAY · ${dateKey}`;
  }
  return dateKey;
}

export function formatRelativeTime(timestampMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}h ago`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay}d ago`;
}

export function normalizeLevel(
  rawLevel: string,
  eventTypeOrKind?: string,
): BotLogLevel {
  const kind = (eventTypeOrKind ?? "").toLowerCase();
  if (kind === "paused_for_human" || kind === "paused") {
    return "PAUSED";
  }

  const level = rawLevel.trim().toUpperCase();
  if (level === "PAUSED" || level === "PAUSED_FOR_HUMAN") return "PAUSED";
  if (level === "WARN" || level === "WARNING") return "WARN";
  if (level === "ERROR" || level === "ERR" || level === "FATAL") return "ERROR";
  return "INFO";
}

export function parseWaBaileysLine(line: string): {
  level: BotLogLevel;
  message: string;
} {
  const match = line.match(
    /^\[(INFO|WARN|WARNING|ERROR|ERR|PAUSED)\]\s*(.*)$/i,
  );
  if (!match) {
    return { level: "INFO", message: line };
  }
  return {
    level: normalizeLevel(match[1]),
    message: match[2].trim() || line,
  };
}

export function isAlertLevel(level: BotLogLevel): boolean {
  return level === "WARN" || level === "ERROR" || level === "PAUSED";
}

export function normalizeTier(
  rawTier: string | undefined,
  level: BotLogLevel,
): BotLogTier {
  if (rawTier === "milestone" || rawTier === "normal" || rawTier === "debug") {
    return rawTier;
  }
  return isAlertLevel(level) ? "milestone" : "normal";
}

/**
 * Determines whether a log entry should appear in the main `All Bots` channel.
 */
export function isVisibleInMainChannel(entry: UnifiedLogEntry): boolean {
  return entry.tier === "milestone" || isAlertLevel(entry.level);
}

export function matchesLevelFilter(
  level: BotLogLevel,
  filter: BotLogLevelFilter,
): boolean {
  if (filter === "ALL") return true;
  if (filter === "WARN") return level === "WARN" || level === "PAUSED";
  return level === filter;
}

export function filterUnifiedLogs(
  entries: readonly UnifiedLogEntry[],
  options: UnifiedLogFilterOptions,
): UnifiedLogEntry[] {
  const needle = options.query.trim().toLowerCase();
  return entries.filter((entry) => {
    if (options.channelId === "all") {
      if (!isVisibleInMainChannel(entry)) return false;
    } else {
      if (entry.botId !== options.channelId) return false;
      if (!options.debugEnabled && entry.tier === "debug") return false;
    }
    if (!matchesLevelFilter(entry.level, options.levelFilter)) {
      return false;
    }
    if (!needle) return true;
    const metaText = entry.metadata
      .map((m) => `${m.label} ${m.value}`)
      .join(" ");
    const haystack =
      `${entry.botName} ${entry.sourceTag} ${entry.level} ${entry.tier} ${entry.message} ${metaText}`.toLowerCase();
    return haystack.includes(needle);
  });
}

export function groupLogsByDate(
  entries: readonly UnifiedLogEntry[],
  nowMs: number,
): UnifiedLogDateGroup[] {
  const sorted = [...entries].sort((a, b) => a.timestampMs - b.timestampMs);
  const groups = new Map<string, UnifiedLogEntry[]>();

  for (const item of sorted) {
    const existing = groups.get(item.dateKey);
    if (existing) {
      existing.push(item);
    } else {
      groups.set(item.dateKey, [item]);
    }
  }

  return Array.from(groups.entries()).map(([dateKey, items]) => ({
    dateKey,
    dateLabel: formatDateDividerLabel(dateKey, nowMs),
    items,
  }));
}

export function getLevelBadgeClass(level: BotLogLevel): string {
  switch (level) {
    case "WARN":
      return "bg-amber-100 text-amber-800 border-amber-700/40";
    case "ERROR":
      return "bg-red-100 text-red-800 border-red-700/40";
    case "PAUSED":
      return "bg-orange-100 text-orange-800 border-orange-700/40";
    default:
      return "bg-blue-100 text-blue-800 border-blue-700/40";
  }
}

export function getBubbleSurfaceClass(level: BotLogLevel): string {
  switch (level) {
    case "WARN":
      return "bg-amber-50/70";
    case "ERROR":
      return "bg-red-50/70";
    case "PAUSED":
      return "bg-orange-50/80";
    default:
      return "bg-white";
  }
}

export function getChannelById(id: BotChannelId): BotChannelMeta {
  return BOT_CHANNELS.find((c) => c.id === id) ?? BOT_CHANNELS[0];
}
