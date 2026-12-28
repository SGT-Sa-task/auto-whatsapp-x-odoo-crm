<script setup lang="ts">
import AppCard from "@/components/common/AppCard.vue";
import LogsView from "./LogsView.vue";
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
      <AppCard title="Auto CRM Lead Deal">
        <p class="text-sm text-neutral-700 m-0">
          Nhắn tin tự động liên kết với <code>crm.lead</code> qua
          <strong>WhatsApp Web (Chrome Playwright)</strong>. Phase 1 hỗ trợ gửi
          text thuần trên mock deal <code>0896915391</code>.
        </p>
        <div class="mt-4">
          <RouterLink
            to="/auto-crm-lead-deal"
            class="inline-flex items-center px-3 py-2 rounded-sm font-mono text-xs uppercase font-semibold text-white bg-black border border-black no-underline hover:bg-neutral-800"
          >
            Mở Auto CRM Lead Deal
          </RouterLink>
        </div>
      </AppCard>

      <AppCard title="Chrome Profiles">
        <p class="text-sm text-neutral-700 m-0">
          Quản lý hồ sơ Chrome (<code>user-data-dir</code>) dùng chung cho
          WhatsApp Web và các tác vụ Facebook automation qua sidecar
          <code>chrome-playwright</code>.
        </p>
        <div class="mt-4">
          <RouterLink
            to="/chrome-profiles"
            class="inline-flex items-center px-3 py-2 rounded-sm font-mono text-xs uppercase font-medium text-black bg-white border border-black no-underline hover:bg-neutral-100"
          >
            Quản lý Chrome Profiles
          </RouterLink>
        </div>
      </AppCard>
    </div>

    <LogsView />
  </div>
</template>
