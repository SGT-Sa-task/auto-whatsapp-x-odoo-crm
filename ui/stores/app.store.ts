import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import {
  getClientStatus,
  getRecentLogs,
  openLogsFolder as openLogsFolderCmd,
  quitApp as quitAppCmd,
  testConnection as testConnectionCmd,
} from '@/services/commands';
import type { ClientStatus, HealthCheckResult } from '@/types/models';
import { formatIpcError, formatLatency, formatServerVersion } from '@/utils/format.utils';

export interface FeedbackState {
  text: string;
  isError: boolean;
}

export const useAppStore = defineStore('app', () => {
  const status = ref<ClientStatus | null>(null);
  const isLoadingStatus = ref(false);
  const isTestingConnection = ref(false);
  const feedback = ref<FeedbackState | null>(null);

  const logs = ref('');
  const isLoadingLogs = ref(false);
  const logsError = ref<string | null>(null);

  const isConnected = computed(() => Boolean(status.value?.connected));
  const isAuthenticated = computed(() =>
    Boolean(status.value?.connected && status.value?.authenticated),
  );

  const statusPillVariant = computed<'ready' | 'warn' | 'error'>(() => {
    if (isAuthenticated.value) return 'ready';
    if (isConnected.value) return 'warn';
    return 'error';
  });

  const statusPillLabel = computed(() => {
    if (isAuthenticated.value) {
      return `Connected (${status.value?.profile_name ?? 'Active'})`;
    }
    if (isConnected.value) {
      return 'Reachable (Check API Key)';
    }
    return 'Disconnected';
  });

  const connectionMessage = computed(
    () => status.value?.message || (isAuthenticated.value ? 'Connected' : 'Disconnected'),
  );
  const serverVersionLabel = computed(() => formatServerVersion(status.value?.server_version));
  const latencyLabel = computed(() => formatLatency(status.value?.latency_ms));
  const configDir = computed(() => status.value?.paths?.config_dir || '--');
  const logsDir = computed(() => status.value?.paths?.logs_dir || '--');

  function setFeedback(text: string | null, isError = false): void {
    if (!text) {
      feedback.value = null;
      return;
    }
    feedback.value = { text, isError };
  }

  function clearFeedback(): void {
    feedback.value = null;
  }

  function applyStatus(nextStatus: ClientStatus): void {
    status.value = nextStatus;
  }

  async function refreshStatus(): Promise<ClientStatus | null> {
    isLoadingStatus.value = true;
    try {
      const next = await getClientStatus();
      applyStatus(next);
      return next;
    } catch (err) {
      setFeedback(formatIpcError(err), true);
      return null;
    } finally {
      isLoadingStatus.value = false;
    }
  }

  async function runTestConnection(): Promise<HealthCheckResult | null> {
    isTestingConnection.value = true;
    setFeedback('Testing connection to Evolution API...');
    try {
      const res = await testConnectionCmd();
      await refreshStatus();
      setFeedback(res.message, !res.authenticated);
      await refreshLogs();
      return res;
    } catch (err) {
      setFeedback(formatIpcError(err), true);
      return null;
    } finally {
      isTestingConnection.value = false;
    }
  }

  async function refreshLogs(maxLines = 120): Promise<void> {
    isLoadingLogs.value = true;
    logsError.value = null;
    try {
      const res = await getRecentLogs(maxLines);
      logs.value = res.shell || '(no log lines yet)';
    } catch (err) {
      logsError.value = `Failed to load logs: ${formatIpcError(err)}`;
    } finally {
      isLoadingLogs.value = false;
    }
  }

  async function openLogsFolder(): Promise<void> {
    try {
      await openLogsFolderCmd();
    } catch (err) {
      setFeedback(`Failed to open logs folder: ${formatIpcError(err)}`, true);
    }
  }

  async function quitApp(): Promise<void> {
    try {
      await quitAppCmd();
    } catch (err) {
      setFeedback(`Failed to quit app: ${formatIpcError(err)}`, true);
    }
  }

  return {
    status,
    isLoadingStatus,
    isTestingConnection,
    feedback,
    logs,
    isLoadingLogs,
    logsError,
    isConnected,
    isAuthenticated,
    statusPillVariant,
    statusPillLabel,
    connectionMessage,
    serverVersionLabel,
    latencyLabel,
    configDir,
    logsDir,
    setFeedback,
    clearFeedback,
    applyStatus,
    refreshStatus,
    runTestConnection,
    refreshLogs,
    openLogsFolder,
    quitApp,
  };
});
