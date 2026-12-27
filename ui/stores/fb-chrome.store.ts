import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { defineStore } from "pinia";
import { ref } from "vue";
import {
  fbCreateProfile,
  fbDeleteProfile,
  fbListProfiles,
  fbOpenManual,
  fbResumeTask,
  fbRunTask,
  fbStopTask,
} from "@/services/commands/fb-chrome.commands";
import { isTauriRuntime } from "@/services/plugins/tauri";
import type {
  CreateFbProfileInput,
  FbChromeEvent,
  FbProfile,
  FbTaskConfig,
} from "@/types/fb-chrome.types";

export const useFbChromeStore = defineStore("fbChrome", () => {
  const profiles = ref<FbProfile[]>([]);
  const selectedProfileId = ref<string>("");
  const logs = ref<FbChromeEvent[]>([]);
  const loading = ref(false);
  const errorMessage = ref<string | null>(null);
  let unlisten: UnlistenFn | null = null;

  function appendLog(event: FbChromeEvent) {
    logs.value = [event, ...logs.value].slice(0, 120);
  }

  async function initEventListener() {
    if (unlisten || !isTauriRuntime()) return;
    unlisten = await listen<FbChromeEvent>("fb-chrome://event", (ev) => {
      const payload = ev.payload;
      appendLog(payload);

      const target = profiles.value.find((p) => p.id === payload.profileId);
      if (target) {
        if (payload.eventType === "paused_for_human") {
          target.status = "paused_for_human";
        } else if (
          payload.eventType === "completed" ||
          payload.eventType === "stopped" ||
          payload.eventType === "session_ended"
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
    });
  }

  async function loadProfiles() {
    loading.value = true;
    errorMessage.value = null;
    try {
      profiles.value = await fbListProfiles();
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

  async function createProfile(input: CreateFbProfileInput) {
    errorMessage.value = null;
    const created = await fbCreateProfile(input);
    profiles.value.push(created);
    selectedProfileId.value = created.id;
    return created;
  }

  async function deleteProfile(profileId: string) {
    errorMessage.value = null;
    await fbDeleteProfile(profileId);
    profiles.value = profiles.value.filter((p) => p.id !== profileId);
    if (selectedProfileId.value === profileId) {
      selectedProfileId.value = profiles.value[0]?.id ?? "";
    }
  }

  async function openManual(profileId: string) {
    errorMessage.value = null;
    await fbOpenManual(profileId);
    const target = profiles.value.find((p) => p.id === profileId);
    if (target) target.status = "running";
  }

  async function runTask(profileId: string, task: FbTaskConfig) {
    errorMessage.value = null;
    await fbRunTask(profileId, task);
    const target = profiles.value.find((p) => p.id === profileId);
    if (target) target.status = "running";
  }

  async function resumeTask(profileId: string) {
    errorMessage.value = null;
    await fbResumeTask(profileId);
  }

  async function stopTask(profileId: string) {
    errorMessage.value = null;
    await fbStopTask(profileId);
    const target = profiles.value.find((p) => p.id === profileId);
    if (target) target.status = "idle";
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
    initEventListener,
    loadProfiles,
    createProfile,
    deleteProfile,
    openManual,
    runTask,
    resumeTask,
    stopTask,
    clearLogs,
  };
});
