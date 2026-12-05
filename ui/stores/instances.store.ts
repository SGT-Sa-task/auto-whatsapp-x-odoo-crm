import { ref } from 'vue';
import { defineStore } from 'pinia';
import {
  connectInstance,
  createInstance,
  deleteInstance as deleteInstanceCmd,
  getInstanceStatus,
  listInstances,
  logoutInstance as logoutInstanceCmd,
  sendTestMessage as sendTestMessageCmd,
} from '@/services/commands';
import type { EvolutionInstanceItem } from '@/types/models';
import { formatIpcError } from '@/utils/format.utils';
import {
  extractQrBase64,
  getInstanceName,
  normalizeInstances,
  toQrDataUrl,
} from '@/utils/instance.utils';
import { useAppStore } from './app.store';

export interface QrPanelState {
  visible: boolean;
  instanceName: string;
  title: string;
  imageUrl: string | null;
  codeText: string | null;
  hint: string;
}

export const useInstancesStore = defineStore('instances', () => {
  const instances = ref<EvolutionInstanceItem[]>([]);
  const isLoadingInstances = ref(false);
  const instancesError = ref<string | null>(null);
  const isCreatingInstance = ref(false);

  const selectedInstanceName = ref('');

  const qrPanel = ref<QrPanelState>({
    visible: false,
    instanceName: '',
    title: 'Scan QR Code',
    imageUrl: null,
    codeText: null,
    hint: '',
  });

  const messageResult = ref<string | null>(null);
  const isSendingMessage = ref(false);

  function closeQrPanel(): void {
    qrPanel.value.visible = false;
  }

  async function refreshInstances(): Promise<void> {
    const appStore = useAppStore();
    if (!appStore.isAuthenticated) {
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

  async function connectAndShowQr(instanceName: string): Promise<void> {
    selectedInstanceName.value = instanceName;
    qrPanel.value = {
      visible: true,
      instanceName,
      title: `Connect Instance: ${instanceName}`,
      imageUrl: null,
      codeText: null,
      hint: 'Requesting QR / pairing status from Evolution API...',
    };

    try {
      const res = await connectInstance(instanceName);
      const base64 = extractQrBase64(res);
      const pairingCode = res.pairingCode;
      const code = res.code;

      if (base64) {
        qrPanel.value.imageUrl = toQrDataUrl(base64);
        qrPanel.value.hint =
          'Open WhatsApp > Linked Devices > Link a Device and scan this QR code.';
      } else if (pairingCode || code) {
        qrPanel.value.codeText = pairingCode ? `Pairing Code: ${pairingCode}` : `Code: ${code}`;
        qrPanel.value.hint = 'Use the pairing code above or check connection state.';
      } else {
        qrPanel.value.codeText = JSON.stringify(res, null, 2);
        qrPanel.value.hint = 'Instance response received.';
      }
    } catch (err) {
      qrPanel.value.hint = `Failed to connect instance: ${formatIpcError(err)}`;
    }
  }

  async function createAndConnectInstance(instanceName: string): Promise<boolean> {
    const appStore = useAppStore();
    const clean = instanceName.trim();
    if (!clean) return false;

    isCreatingInstance.value = true;
    try {
      const res = await createInstance(clean, true);
      selectedInstanceName.value = clean;
      await refreshInstances();

      const base64 = extractQrBase64(res);
      if (base64) {
        qrPanel.value = {
          visible: true,
          instanceName: clean,
          title: `Connect Instance: ${clean}`,
          imageUrl: toQrDataUrl(base64),
          codeText: null,
          hint: 'Scan QR code with WhatsApp Linked Devices.',
        };
      } else {
        await connectAndShowQr(clean);
      }
      return true;
    } catch (err) {
      appStore.setFeedback(`Create instance failed: ${formatIpcError(err)}`, true);
      return false;
    } finally {
      isCreatingInstance.value = false;
    }
  }

  async function checkInstanceState(instanceName: string): Promise<void> {
    const appStore = useAppStore();
    try {
      const res = await getInstanceStatus(instanceName);
      const state = res.instance?.state || JSON.stringify(res);
      qrPanel.value = {
        visible: true,
        instanceName,
        title: `Status: ${instanceName}`,
        imageUrl: null,
        codeText: `Connection State: ${state}`,
        hint: '',
      };
      await refreshInstances();
    } catch (err) {
      appStore.setFeedback(`Failed to check state: ${formatIpcError(err)}`, true);
    }
  }

  async function logoutInstance(instanceName: string): Promise<void> {
    const appStore = useAppStore();
    try {
      await logoutInstanceCmd(instanceName);
      await refreshInstances();
    } catch (err) {
      appStore.setFeedback(`Failed to logout instance: ${formatIpcError(err)}`, true);
    }
  }

  async function deleteInstance(instanceName: string): Promise<void> {
    const appStore = useAppStore();
    try {
      await deleteInstanceCmd(instanceName);
      if (qrPanel.value.instanceName === instanceName) {
        closeQrPanel();
      }
      await refreshInstances();
    } catch (err) {
      appStore.setFeedback(`Failed to delete instance: ${formatIpcError(err)}`, true);
    }
  }

  async function sendTestMessage(
    instanceName: string,
    number: string,
    text: string,
  ): Promise<void> {
    const appStore = useAppStore();
    isSendingMessage.value = true;
    messageResult.value = 'Sending message...';
    try {
      const res = await sendTestMessageCmd(instanceName.trim(), number.trim(), text.trim());
      messageResult.value = JSON.stringify(res, null, 2);
      await appStore.refreshLogs();
    } catch (err) {
      messageResult.value = `Error: ${formatIpcError(err)}`;
    } finally {
      isSendingMessage.value = false;
    }
  }

  return {
    instances,
    isLoadingInstances,
    instancesError,
    isCreatingInstance,
    selectedInstanceName,
    qrPanel,
    messageResult,
    isSendingMessage,
    closeQrPanel,
    refreshInstances,
    connectAndShowQr,
    createAndConnectInstance,
    checkInstanceState,
    logoutInstance,
    deleteInstance,
    sendTestMessage,
  };
});
