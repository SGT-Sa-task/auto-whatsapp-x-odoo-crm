<script setup lang="ts">
import { useAppStore } from '@/stores';

const appStore = useAppStore();
</script>

<template>
  <footer
    class="mt-4 px-4 py-2 bg-white border border-black rounded-sm flex flex-wrap justify-between items-center gap-4 font-mono text-xs text-neutral-600"
  >
    <div class="flex flex-wrap items-center gap-4">
      <span>STATUS: <strong class="text-black font-semibold">{{ appStore.connectionMessage }}</strong></span>
      <span>VERSION: <strong class="text-black font-semibold">{{ appStore.serverVersionLabel }}</strong></span>
      <span>LATENCY: <strong class="text-black font-semibold">{{ appStore.latencyLabel }}</strong></span>
    </div>
    <div class="flex items-center gap-4">
      <span>ENV: <strong class="text-black font-semibold">{{ appStore.status?.environment ?? '--' }}</strong></span>
    </div>
  </footer>
</template>
