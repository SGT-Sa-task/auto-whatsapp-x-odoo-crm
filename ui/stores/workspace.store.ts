import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import {
  getClientStatus,
  getRecentLogs,
  listInstances,
  openLogsFolder as openLogsFolderCmd,
  quitApp as quitAppCmd,
  sendTestMessage as sendTestMessageCmd,
  testConnection as testConnectionCmd,
} from '@/services/commands';
import type { ClientStatus, EvolutionInstanceItem, HealthCheckResult } from '@/types/models';
import { formatIpcError, formatLatency, formatServerVersion } from '@/utils/format.utils';
import { getInstanceName, normalizeInstances } from '@/utils/instance.utils';
import { useUiStore } from './ui.store';

/**
 * Business Workspace Store: Manages domain data & Rust IPC commands via `ui/services/commands/`.
 */
export const useWorkspaceStore = defineStore('workspace', () => {
  // Connection & system status
  const status = ref<ClientStatus | null>(null);
  const isLoadingStatus = ref(false);
  const isTestingConnection = ref(false);

  // Shell logs
  const logs = ref('');
  const isLoadingLogs = ref(false);
  const logsError = ref<string | null>(null);

  // Evolution API instances & messaging
  const instances = ref<EvolutionInstanceItem[]>([]);
  const isLoadingInstances = ref(false);
  const instancesError = ref<string | null>(null);
  const selectedInstanceName = ref('');

  const messageResult = ref<string | null>(null);
  const isSendingMessage = ref(false);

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

  function applyStatus(nextStatus: ClientStatus): void {
    status.value = nextStatus;
  }

  async function refreshStatus(): Promise<ClientStatus | null> {
    const uiStore = useUiStore();
    isLoadingStatus.value = true;
    try {
      const next = await getClientStatus();
      applyStatus(next);
      return next;
    } catch (err) {
      uiStore.setFeedback(formatIpcError(err), true);
      return null;
    } finally {
      isLoadingStatus.value = false;
    }
  }

  async function runTestConnection(): Promise<HealthCheckResult | null> {
    const uiStore = useUiStore();
    isTestingConnection.value = true;
    uiStore.setFeedback('Testing connection to Evolution API...');
    try {
      const res = await testConnectionCmd();
      await refreshStatus();
      uiStore.setFeedback(res.message, !res.authenticated);
      await refreshLogs();
      return res;
    } catch (err) {
      uiStore.setFeedback(formatIpcError(err), true);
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

  function selectInstance(instanceName: string): void {
    selectedInstanceName.value = instanceName;
  }

  async function refreshInstances(): Promise<void> {
    if (!isAuthenticated.value) {
      instances.value = [];
      instancesError.value = null;
      return;
    }

    isLoadingInstances.value = true;
    instancesError.value = null;
    try {
      const raw = await listInstances();
      const list = normalizeInstances(raw);
      instances.value = list;
      if (list.length > 0 && !selectedInstanceName.value.trim()) {
        selectedInstanceName.value = getInstanceName(list[0]);
      }
    } catch (err) {
      instancesError.value = `Unable to fetch instances: ${formatIpcError(err)}`;
    } finally {
      isLoadingInstances.value = false;
    }
  }

  async function sendTestMessage(
    instanceName: string,
    number: string,
    text: string,
  ): Promise<void> {
    isSendingMessage.value = true;
    messageResult.value = 'Sending message...';
    try {
      const res = await sendTestMessageCmd(instanceName.trim(), number.trim(), text.trim());
      messageResult.value = JSON.stringify(res, null, 2);
      await refreshLogs();
    } catch (err) {
      messageResult.value = `Error: ${formatIpcError(err)}`;
    } finally {
      isSendingMessage.value = false;
    }
  }

  return {
    status,
    isLoadingStatus,
    isTestingConnection,
    logs,
    isLoadingLogs,
    logsError,
    instances,
    isLoadingInstances,
    instancesError,
    selectedInstanceName,
    messageResult,
    isSendingMessage,
    isConnected,
    isAuthenticated,
    statusPillVariant,
    statusPillLabel,
    connectionMessage,
    serverVersionLabel,
    latencyLabel,
    configDir,
    logsDir,
    applyStatus,
    refreshStatus,
    runTestConnection,
    refreshLogs,
    openLogsFolder,
    quitApp,
    selectInstance,
    refreshInstances,
    sendTestMessage,
  };
});
