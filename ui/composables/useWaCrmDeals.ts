import {
  fetchWaCrmDeals,
  loadWaCrmMetadata,
} from "@/services/commands/wa-crm.commands";
import { useUiStore } from "@/stores/ui.store";
import { useWaCrmStore } from "@/stores/wa-crm.store";
import { formatIpcError } from "@/utils/format.utils";
import { ref } from "vue";

export function useWaCrmDeals() {
  const waCrmStore = useWaCrmStore();
  const uiStore = useUiStore();

  const isLoadingMetadata = ref(false);
  const isLoadingDeals = ref(false);
  const errorMessage = ref<string | null>(null);

  async function refreshMetadata(force = false): Promise<boolean> {
    if (waCrmStore.metadataLoaded && !force) {
      return true;
    }
    isLoadingMetadata.value = true;
    errorMessage.value = null;
    try {
      const meta = await loadWaCrmMetadata();
      waCrmStore.setMetadata(meta);
      return true;
    } catch (err) {
      const msg = formatIpcError(err);
      errorMessage.value = msg;
      uiStore.setFeedback(msg, true);
      return false;
    } finally {
      isLoadingMetadata.value = false;
    }
  }

  async function loadDeals(): Promise<void> {
    isLoadingDeals.value = true;
    errorMessage.value = null;
    try {
      const list = await fetchWaCrmDeals(waCrmStore.filter);
      waCrmStore.setDeals(list);
      uiStore.setFeedback(`Đã tải ${list.length} CRM Deals từ Odoo`);
    } catch (err) {
      const msg = formatIpcError(err);
      errorMessage.value = msg;
      uiStore.setFeedback(msg, true);
    } finally {
      isLoadingDeals.value = false;
    }
  }

  return {
    isLoadingMetadata,
    isLoadingDeals,
    errorMessage,
    refreshMetadata,
    loadDeals,
  };
}
