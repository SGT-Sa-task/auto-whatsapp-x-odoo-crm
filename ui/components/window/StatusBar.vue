<script setup lang="ts">
import { useChromeProfilesStore } from "@/stores";

const chromeStore = useChromeProfilesStore();
</script>

<template>
  <footer
    class="mt-4 px-4 py-2 bg-white border border-black rounded-sm flex flex-wrap justify-between items-center gap-4 font-mono text-xs text-neutral-600"
  >
    <div class="flex flex-wrap items-center gap-4">
      <span>
        APP: <strong class="text-black font-semibold">auto-crm-lead-deal</strong>
      </span>
      <span>
        ENGINE:
        <strong class="text-black font-semibold">chrome-playwright</strong>
      </span>
      <span>
        PROFILES:
        <strong class="text-black font-semibold">{{
          chromeStore.profiles.length
        }}</strong>
      </span>
    </div>
    <div class="flex items-center gap-4">
      <span>PHASE: <strong class="text-black font-semibold">1 (WA TEXT)</strong></span>
    </div>
  </footer>
</template>
