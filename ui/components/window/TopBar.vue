<script setup lang="ts">
import AppButton from '@/components/common/AppButton.vue';
import StatusPill from '@/components/common/StatusPill.vue';
import { useAppStore } from '@/stores';

const appStore = useAppStore();
</script>

<template>
  <header
    class="flex flex-wrap justify-between items-center gap-4 p-4 bg-white border-2 border-black rounded-sm shadow-[2px_2px_0px_0px_#000] mb-4"
  >
    <div class="flex items-center gap-4">
      <div
        class="w-10 h-10 rounded-sm bg-black text-white border border-black font-mono font-bold grid place-items-center text-sm"
      >
        WA
      </div>
      <div>
        <div class="flex items-center gap-2">
          <h1 class="text-lg font-bold tracking-tight text-black m-0">Auto-WhatsApp Desktop</h1>
          <span class="font-mono text-xs uppercase border border-black px-1.5 py-0.5 bg-neutral-100 text-black">
            [UNRELEASED]
          </span>
        </div>
        <p class="mt-0.5 text-xs text-neutral-600 m-0">
          Thin Client &bull; Docker Local / VPS Caddy HTTPS &bull; Evolution API v2
        </p>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <StatusPill
        :variant="appStore.statusPillVariant"
        :label="appStore.statusPillLabel"
      />
      <AppButton
        variant="secondary"
        :loading="appStore.isTestingConnection"
        @click="appStore.runTestConnection()"
      >
        Test Connection
      </AppButton>
      <AppButton variant="secondary" @click="appStore.openLogsFolder()">
        Open Logs
      </AppButton>
      <AppButton variant="danger" @click="appStore.quitApp()">
        Quit
      </AppButton>
    </div>
  </header>
</template>
