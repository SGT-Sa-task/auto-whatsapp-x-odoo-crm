<script setup lang="ts">
import { usePolling } from "@/composables/usePolling";
import { useTauriEvent } from "@/composables/useTauriEvent";
import MainLayout from "@/layouts/MainLayout.vue";
import { useWorkspaceStore } from "@/stores";
import OdooLoginView from "@/views/OdooLoginView.vue";
import { onMounted, onUnmounted } from "vue";
import { useOdooAuth } from "./composables/useOdooAuth";
import { useOdooAuthStore } from "./stores/odoo-auth.store";

const workspaceStore = useWorkspaceStore();
const authOdooStore = useOdooAuthStore();

useTauriEvent("client-status", (payload) => {
  workspaceStore.applyStatus(payload);
  if (payload.connected && payload.authenticated) {
    void workspaceStore.refreshInstances();
  }
});

useTauriEvent("test-event", (payload) => {
  console.log(payload);
});

usePolling(() => workspaceStore.refreshLogs(), 8000, true);

function handleContextMenu(event: MouseEvent): void {
  const target = event.target as HTMLElement | null;
  if (
    target &&
    (target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.tagName === "CODE" ||
      target.tagName === "PRE")
  ) {
    return;
  }
  event.preventDefault();
}

onMounted(async () => {
  document.addEventListener("contextmenu", handleContextMenu);
  const status = await workspaceStore.refreshStatus();
  // if (status?.connected && status.authenticated) {
  //   await workspaceStore.refreshInstances();
  // }
  if (authOdooStore.authStatus === "authenticated")
    await workspaceStore.refreshInstances();
  await useOdooAuth().restoreSession();
});

onUnmounted(() => {
  document.removeEventListener("contextmenu", handleContextMenu);
});
</script>

<template>
  <div
    v-if="authOdooStore.authStatus === 'checking'"
    class="min-h-screen flex items-center justify-center p-4 bg-neutral-50"
  >
    <div
      class="bg-white border-2 border-black rounded-sm shadow-[2px_2px_0px_0px_#000] px-6 py-4 text-sm font-medium text-black"
    >
      Đang kiểm tra phiên đăng nhập<span
        class="loading-dots inline-block w-4 text-left"
      ></span>
    </div>
  </div>
  <OdooLoginView v-else-if="!authOdooStore.isAuthenticated" />
  <MainLayout v-else>
    <RouterView />
  </MainLayout>
</template>
<style scoped>
.loading-dots::after {
  content: ".";
  animation: loading-dots 1.2s steps(1, end) infinite;
}

@keyframes loading-dots {
  0% {
    content: ".";
  }
  33% {
    content: "..";
  }
  66% {
    content: "...";
  }
}
</style>
