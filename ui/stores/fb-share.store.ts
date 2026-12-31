import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { defineStore } from "pinia";
import { ref } from "vue";
import {
  chromeListProfiles,
  chromeResumeTask,
  fbShareClearHistory,
  fbShareGetState,
  fbShareRunLatest,
  fbShareSaveConfig,
  fbShareStop,
} from "@/services/commands";
import { isTauriRuntime } from "@/services/plugins/tauri";
import type { ChromeProfile } from "@/types/chrome-profiles.types";
import type { FbShareEvent, FbShareHistoryItem } from "@/types/fb-share.types";

function formatError(err: unknown): string {
  if (typeof err === "object" && err !== null && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return String(err);
}

export const useFbShareStore = defineStore("fbShare", () => {
  const profiles = ref<ChromeProfile[]>([]);
  const fanpageUrl = ref("");
  const profileId = ref("");
  const history = ref<FbShareHistoryItem[]>([]);
  const logs = ref<FbShareEvent[]>([]);

  const isLoading = ref(false);
  const isSaving = ref(false);
  const isRunning = ref(false);
  const isPaused = ref(false);
  const isWaitingQueue = ref(false);

  const statusMessage = ref<string | null>(null);
  const statusVariant = ref<"info" | "success" | "error">("info");
  const duplicateWarning = ref<string | null>(null);

  let unlisten: UnlistenFn | null = null;
  let initialized = false;

  function appendLog(event: FbShareEvent) {
    logs.value = [event, ...logs.value].slice(0, 80);
    if (event.kind === "waiting_queue") {
      isWaitingQueue.value = true;
      statusVariant.value = "info";
      statusMessage.value = event.message;
    } else if (event.kind === "paused_for_human") {
      isPaused.value = true;
      isWaitingQueue.value = false;
    } else if (event.kind === "completed") {
      isPaused.value = false;
      isWaitingQueue.value = false;
    } else if (event.kind === "duplicate_warning") {
      duplicateWarning.value = event.message;
    } else if (event.kind === "log") {
      isWaitingQueue.value = false;
    }
  }

  async function initListener(): Promise<void> {
    if (unlisten || !isTauriRuntime()) return;
    unlisten = await listen<FbShareEvent>("fb-share:event", (ev) => {
      appendLog(ev.payload);
    });
  }

  async function loadInitial(force = false): Promise<void> {
    await initListener();
    if (initialized && !force) {
      try {
        profiles.value = await chromeListProfiles();
      } catch {
        // Keep cached profiles if refresh fails silently
      }
      return;
    }

    isLoading.value = true;
    try {
      const [profileList, shareState] = await Promise.all([
        chromeListProfiles(),
        fbShareGetState(),
      ]);
      profiles.value = profileList;
      if (!isRunning.value) {
        fanpageUrl.value = shareState.config.fanpageUrl || "";
        profileId.value =
          shareState.config.profileId || profileList[0]?.id || "";
      }
      history.value = shareState.history;
      initialized = true;
    } catch (err) {
      statusVariant.value = "error";
      statusMessage.value = formatError(err);
    } finally {
      isLoading.value = false;
    }
  }

  async function saveConfig(): Promise<void> {
    isSaving.value = true;
    statusMessage.value = null;
    try {
      const saved = await fbShareSaveConfig({
        fanpageUrl: fanpageUrl.value,
        profileId: profileId.value,
      });
      fanpageUrl.value = saved.fanpageUrl;
      profileId.value = saved.profileId;
      statusVariant.value = "success";
      statusMessage.value = "Đã lưu cấu hình Fanpage và Profile.";
    } catch (err) {
      statusVariant.value = "error";
      statusMessage.value = formatError(err);
    } finally {
      isSaving.value = false;
    }
  }

  async function runLatest(): Promise<void> {
    if (isRunning.value) return;
    await initListener();
    isRunning.value = true;
    isPaused.value = false;
    isWaitingQueue.value = false;
    statusMessage.value = null;
    duplicateWarning.value = null;
    logs.value = [];

    try {
      await fbShareSaveConfig({
        fanpageUrl: fanpageUrl.value,
        profileId: profileId.value,
      });
      const outcome = await fbShareRunLatest();
      if (outcome.item.status !== "stopped") {
        history.value = [outcome.item, ...history.value].slice(0, 200);
      }
      if (outcome.duplicateWarning) {
        duplicateWarning.value = outcome.duplicateWarning;
      }
      if (outcome.item.status === "success") {
        statusVariant.value = "success";
        const likeNote = outcome.item.liked ? "đã thích" : "bỏ qua thích";
        statusMessage.value = `Hoàn tất: ${likeNote} & đã share công khai.`;
      } else if (outcome.item.status === "stopped") {
        statusVariant.value = "info";
        statusMessage.value =
          outcome.item.error || "Đã dừng tác vụ FB Auto Share.";
      } else {
        statusVariant.value = "error";
        statusMessage.value =
          outcome.item.error || "Chưa hoàn tất được thao tác chia sẻ.";
      }
    } catch (err) {
      statusVariant.value = "error";
      statusMessage.value = formatError(err);
    } finally {
      isRunning.value = false;
      isPaused.value = false;
      isWaitingQueue.value = false;
    }
  }

  async function resume(): Promise<void> {
    if (!profileId.value) return;
    try {
      await chromeResumeTask(profileId.value);
      isPaused.value = false;
    } catch (err) {
      statusVariant.value = "error";
      statusMessage.value = formatError(err);
    }
  }

  async function stop(): Promise<void> {
    if (!profileId.value) return;
    try {
      await fbShareStop(profileId.value);
      isPaused.value = false;
      isWaitingQueue.value = false;
    } catch (err) {
      statusVariant.value = "error";
      statusMessage.value = formatError(err);
    }
  }

  async function clearHistory(): Promise<void> {
    try {
      await fbShareClearHistory();
      history.value = [];
      duplicateWarning.value = null;
      statusVariant.value = "info";
      statusMessage.value = "Đã xóa lịch sử share.";
    } catch (err) {
      statusVariant.value = "error";
      statusMessage.value = formatError(err);
    }
  }

  return {
    profiles,
    fanpageUrl,
    profileId,
    history,
    logs,
    isLoading,
    isSaving,
    isRunning,
    isPaused,
    isWaitingQueue,
    statusMessage,
    statusVariant,
    duplicateWarning,
    initListener,
    loadInitial,
    saveConfig,
    runLatest,
    resume,
    stop,
    clearHistory,
  };
});
