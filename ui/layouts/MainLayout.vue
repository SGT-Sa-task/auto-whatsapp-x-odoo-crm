<script setup lang="ts">
import StatusBar from "@/components/window/StatusBar.vue";
import TopBar from "@/components/window/TopBar.vue";

const navLinks = [
  { to: "/", label: "Overview" },
  { to: "/settings", label: "Connection" },
  { to: "/instances", label: "Instances & QR" },
  { to: "/messaging", label: "Send Message" },
  { to: "/wa-crm", label: "Auto WA CRM" },
  { to: "/fb-chrome", label: "FB Chrome" },
  { to: "/fb-auto-share", label: "FB Auto Share" },
  { to: "/sgt-auto-comment", label: "Auto Comment" },
  { to: "/crm-deals", label: "CRM Deals" },
  { to: "/logs", label: "Logs" },
] as const;
</script>

<template>
  <div class="max-w-295 mx-auto p-4 md:p-6 min-h-screen flex flex-col">
    <TopBar />

    <nav class="flex flex-wrap gap-2 mb-4" aria-label="Primary navigation">
      <RouterLink
        v-for="link in navLinks"
        :key="link.to"
        :to="link.to"
        class="inline-flex items-center px-3 py-2 rounded-sm font-mono text-xs uppercase font-medium text-black no-underline bg-white border border-black transition-colors duration-150 hover:bg-neutral-100 active:translate-y-0.5"
        exact-active-class="!text-white !bg-black !border-black font-semibold hover:!bg-neutral-800"
      >
        {{ link.label }}
      </RouterLink>
    </nav>

    <main class="flex-1">
      <slot />
    </main>

    <StatusBar />
  </div>
</template>
