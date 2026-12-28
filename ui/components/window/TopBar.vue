<script setup lang="ts">
import AppButton from "@/components/common/AppButton.vue";
import { useWorkspaceStore } from "@/stores";

const workspaceStore = useWorkspaceStore();
</script>

<template>
  <header
    class="flex flex-wrap justify-between items-center gap-4 p-4 bg-white border-2 border-black rounded-sm shadow-[2px_2px_0px_0px_#000] mb-4"
  >
    <div class="flex items-center gap-4">
      <div
        class="w-10 h-10 rounded-sm bg-black text-white border border-black font-mono font-bold grid place-items-center text-xs"
      >
        CRM
      </div>
      <div>
        <div class="flex items-center gap-2">
          <h1 class="text-lg font-bold tracking-tight text-black m-0">
            Auto CRM Lead Deal
          </h1>
          <span
            class="font-mono text-xs uppercase border border-black px-1.5 py-0.5 bg-neutral-100 text-black"
          >
            [UNRELEASED]
          </span>
        </div>
        <p class="mt-0.5 text-xs text-neutral-600 m-0">
          Tauri v2 &bull; Chrome Playwright Sidecar &bull; Auto WhatsApp CRM Lead
        </p>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <AppButton variant="secondary" @click="workspaceStore.openLogsFolder()">
        Open Logs
      </AppButton>
      <AppButton variant="danger" @click="workspaceStore.quitApp()">
        Quit
      </AppButton>
    </div>
  </header>
</template>
