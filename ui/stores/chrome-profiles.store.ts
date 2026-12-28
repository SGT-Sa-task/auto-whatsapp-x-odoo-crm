import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { defineStore } from "pinia";
import { ref } from "vue";
import {
  chromeCloseBrowser,
  chromeCreateProfile,
  chromeDeleteProfile,
  chromeListProfiles,
  chromeOpenManual,
  chromeResumeTask,
  chromeRunTask,
  chromeShowWindow,
  chromeStopTask,
} from "@/services/commands/chrome-profiles.commands";
import { isTauriRuntime } from "@/services/plugins/tauri";
import type {
  ChromePlaywrightEvent,
  ChromeProfile,
  ChromeTaskConfig,
  CreateChromeProfileInput,
} from "@/types/chrome-profiles.types";

export const useChromeProfilesStore = defineStore("chromeProfiles", () => {
  const profiles = ref<ChromeProfile[]>([]);
  const selectedProfileId = ref<string>("");
  const logs = ref<ChromePlaywrightEvent[]>([]);
  const loading = ref(false);
  const errorMessage = ref<string | null>(null);
  let unlisten: UnlistenFn | null = null;

  function appendLog(event: ChromePlaywrightEvent) {
    logs.value = [event, ...logs.value].slice(0, 120);
  }

  async function initEventListener() {
    if (unlisten || !isTauriRuntime()) return;
    unlisten = await listen<ChromePlaywrightEvent>(
      "chrome-playwright://event",
      (ev) => {
        const payload = ev.payload;
        appendLog(payload);

        const target = profiles.value.find((p) => p.id === payload.profileId);
        if (target) {
          if (payload.eventType === "paused_for_human") {
            target.status = "paused_for_human";
          } else if (
            payload.eventType === "completed" ||
            payload.eventType === "stopped" ||
            payload.eventType === "session_ended" ||
            payload.eventType === "browser_closed"
          ) {
            target.status = "idle";
          } else if (payload.eventType === "error") {
            target.status = "error";
          } else if (
            payload.eventType === "browser_opened" ||
            payload.eventType === "resumed"
          ) {
            target.status = "running";
          }
        }

        if (payload.eventType === "completed" && payload.actionsExecuted) {
          void loadProfiles();
        }
      },
    );
  }

  async function loadProfiles() {
    loading.value = true;
    errorMessage.value = null;
    try {
      profiles.value = await chromeListProfiles();
      if (
        profiles.value.length > 0 &&
        !profiles.value.some((p) => p.id === selectedProfileId.value)
      ) {
        selectedProfileId.value = profiles.value[0].id;
      }
    } catch (err) {
      errorMessage.value = err instanceof Error ? err.message : String(err);
    } finally {
      loading.value = false;
    }
  }

  async function createProfile(input: CreateChromeProfileInput) {
    errorMessage.value = null;
    const created = await chromeCreateProfile(input);
    profiles.value.push(created);
    selectedProfileId.value = created.id;
    return created;
  }

  async function deleteProfile(profileId: string) {
    errorMessage.value = null;
    await chromeDeleteProfile(profileId);
    profiles.value = profiles.value.filter((p) => p.id !== profileId);
    if (selectedProfileId.value === profileId) {
      selectedProfileId.value = profiles.value[0]?.id ?? "";
    }
  }

  async function openManual(profileId: string, url?: string) {
    errorMessage.value = null;
    await chromeOpenManual(profileId, url);
    const target = profiles.value.find((p) => p.id === profileId);
    if (target) target.status = "running";
  }

  async function runTask(profileId: string, task: ChromeTaskConfig) {
    errorMessage.value = null;
    await chromeRunTask(profileId, task);
    const target = profiles.value.find((p) => p.id === profileId);
    if (target) target.status = "running";
  }

  async function resumeTask(profileId: string) {
    errorMessage.value = null;
    await chromeResumeTask(profileId);
  }

  async function stopTask(profileId: string) {
    errorMessage.value = null;
    await chromeStopTask(profileId);
  }

  async function showWindow(profileId: string) {
    errorMessage.value = null;
    await chromeShowWindow(profileId);
  }

  async function closeBrowser(profileId: string) {
    errorMessage.value = null;
    await chromeCloseBrowser(profileId);
  }

  function clearLogs() {
    logs.value = [];
  }

  return {
    profiles,
    selectedProfileId,
    logs,
    loading,
    errorMessage,
    clearLogs,
    initEventListener,
    loadProfiles,
    createProfile,
    deleteProfile,
    openManual,
    runTask,
    resumeTask,
    stopTask,
    showWindow,
    closeBrowser,
  };
});
