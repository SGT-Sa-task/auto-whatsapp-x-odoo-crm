import { defineStore } from "pinia";
import { ref } from "vue";
import {
  getRecentLogs,
  openLogsFolder as openLogsFolderCmd,
  quitApp as quitAppCmd,
} from "@/services/commands";
import { formatIpcError } from "@/utils/format.utils";
import { useUiStore } from "./ui.store";

/**
 * Shell Workspace Store: manages local logs and OS shell actions.
 */
export const useWorkspaceStore = defineStore("workspace", () => {
  const logs = ref("");
  const isLoadingLogs = ref(false);
  const logsError = ref<string | null>(null);

  async function refreshLogs(maxLines = 120): Promise<void> {
    isLoadingLogs.value = true;
    logsError.value = null;
    try {
      const res = await getRecentLogs(maxLines);
      logs.value = res.shell || "(no log lines yet)";
    } catch (err) {
      logsError.value = `Failed to load logs: ${formatIpcError(err)}`;
    } finally {
      isLoadingLogs.value = false;
    }
  }

  async function openLogsFolder(): Promise<void> {
    const uiStore = useUiStore();
    try {
      await openLogsFolderCmd();
    } catch (err) {
      uiStore.setFeedback(`Failed to open logs folder: ${formatIpcError(err)}`, true);
    }
  }

  async function quitApp(): Promise<void> {
    const uiStore = useUiStore();
    try {
      await quitAppCmd();
    } catch (err) {
      uiStore.setFeedback(`Failed to quit app: ${formatIpcError(err)}`, true);
    }
  }

  return {
    logs,
    isLoadingLogs,
    logsError,
    refreshLogs,
    openLogsFolder,
    quitApp,
  };
});
