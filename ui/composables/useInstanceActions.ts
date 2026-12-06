import {
  connectInstance,
  createInstance,
  deleteInstance as deleteInstanceCmd,
  getInstanceStatus,
  logoutInstance as logoutInstanceCmd,
} from "@/services/commands";
import { useUiStore, useWorkspaceStore } from "@/stores";
import { formatIpcError } from "@/utils/format.utils";
import {
  extractQrBase64,
  extractQrBase64New,
  toQrDataUrl,
} from "@/utils/instance.utils";
import { ref } from "vue";

export interface QrPanelState {
  visible: boolean;
  instanceName: string;
  title: string;
  imageUrl: string | null;
  codeText: string | null;
  hint: string;
}

/**
 * Feature controller composable for WhatsApp instance lifecycle actions
 * (create, QR pairing, status check, logout, delete) and ephemeral QR panel state.
 */
export function useInstanceActions() {
  const workspaceStore = useWorkspaceStore();
  const uiStore = useUiStore();

  const isCreating = ref(false);
  const busyInstanceName = ref<string | null>(null);
  const qrPanel = ref<QrPanelState>({
    visible: false,
    instanceName: "",
    title: "Scan QR Code",
    imageUrl: null,
    codeText: null,
    hint: "",
  });

  function closeQrPanel(): void {
    qrPanel.value.visible = false;
  }

  // nếu đang bận thì không thao tác gì
  async function withInstanceBusy(
    instanceName: string,
    task: () => Promise<void>,
  ): Promise<void> {
    if (busyInstanceName.value === instanceName) return;
    busyInstanceName.value = instanceName;
    try {
      await task();
    } finally {
      // trả về trạng thái như cũ
      if (busyInstanceName.value === instanceName) {
        busyInstanceName.value = null;
      }
    }
  }

  async function connectAndShowQr(instanceName: string): Promise<void> {
    await withInstanceBusy(instanceName, async () => {
      workspaceStore.selectInstance(instanceName);
      qrPanel.value = {
        visible: true,
        instanceName,
        title: `Connect Instance: ${instanceName}`,
        imageUrl: null,
        codeText: null,
        hint: "Requesting QR / pairing status from Evolution API...",
      };

      try {
        const res = await connectInstance(instanceName);
        const base64 = extractQrBase64New(res);
        const pairingCode = res.pairingCode;
        const code = res.code;

        if (base64) {
          qrPanel.value.imageUrl = toQrDataUrl(base64);
          qrPanel.value.hint =
            "Open WhatsApp > Linked Devices > Link a Device and scan this QR code.";
        } else if (pairingCode || code) {
          // có thể không đi vào được luồng này
          qrPanel.value.codeText = pairingCode
            ? `Pairing Code: ${pairingCode}`
            : `Code: ${code}`;
          qrPanel.value.hint =
            "Use the pairing code above or check connection state.";
        } else {
          qrPanel.value.codeText = JSON.stringify(res, null, 2);
          qrPanel.value.hint = "Instance response received.";
        }
      } catch (err) {
        qrPanel.value.hint = `Failed to connect instance: ${formatIpcError(err)}`;
      }
    });
  }

  async function createAndConnect(instanceName: string): Promise<boolean> {
    const clean = instanceName.trim();
    if (!clean || isCreating.value) return false;

    isCreating.value = true;
    try {
      const res = await createInstance(clean, true);
      workspaceStore.selectInstance(clean);
      await workspaceStore.refreshInstances();

      const base64 = extractQrBase64(res);
      if (base64) {
        qrPanel.value = {
          visible: true,
          instanceName: clean,
          title: `Connect Instance: ${clean}`,
          imageUrl: toQrDataUrl(base64),
          codeText: null,
          hint: "Scan QR code with WhatsApp Linked Devices.",
        };
      } else {
        await connectAndShowQr(clean);
      }
      return true;
    } catch (err) {
      uiStore.setFeedback(
        `Create instance failed: ${formatIpcError(err)}`,
        true,
      );
      return false;
    } finally {
      isCreating.value = false;
    }
  }

  async function checkState(instanceName: string): Promise<void> {
    await withInstanceBusy(instanceName, async () => {
      try {
        const res = await getInstanceStatus(instanceName);
        const state = res.instance?.state || JSON.stringify(res);
        qrPanel.value = {
          visible: true,
          instanceName,
          title: `Status: ${instanceName}`,
          imageUrl: null,
          codeText: `Connection State: ${state}`,
          hint: "",
        };
        await workspaceStore.refreshInstances();
      } catch (err) {
        uiStore.setFeedback(
          `Failed to check state: ${formatIpcError(err)}`,
          true,
        );
      }
    });
  }

  async function logout(instanceName: string): Promise<void> {
    await withInstanceBusy(instanceName, async () => {
      try {
        await logoutInstanceCmd(instanceName);
        await workspaceStore.refreshInstances();
      } catch (err) {
        uiStore.setFeedback(
          `Failed to logout instance: ${formatIpcError(err)}`,
          true,
        );
      }
    });
  }

  async function remove(instanceName: string): Promise<void> {
    await withInstanceBusy(instanceName, async () => {
      try {
        await deleteInstanceCmd(instanceName);
        if (qrPanel.value.instanceName === instanceName) {
          closeQrPanel();
        }
        await workspaceStore.refreshInstances();
      } catch (err) {
        uiStore.setFeedback(
          `Failed to delete instance: ${formatIpcError(err)}`,
          true,
        );
      }
    });
  }

  return {
    isCreating,
    busyInstanceName,
    qrPanel,
    closeQrPanel,
    connectAndShowQr,
    createAndConnect,
    checkState,
    logout,
    remove,
  };
}
