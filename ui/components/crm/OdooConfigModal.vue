<script setup lang="ts">
import { reactive, watch } from "vue";
import AppAlert from "@/components/common/AppAlert.vue";
import AppButton from "@/components/common/AppButton.vue";
import AppModal from "@/components/common/AppModal.vue";
import type { OdooConnectionConfig } from "@/types/crm.types";

export interface Props {
  open: boolean;
  config: OdooConnectionConfig;
  isTesting?: boolean;
  isConnected?: boolean;
  statusMessage?: string;
}

const props = withDefaults(defineProps<Props>(), {
  isTesting: false,
  isConnected: false,
  statusMessage: "",
});

const emit = defineEmits<{
  close: [];
  save: [config: OdooConnectionConfig];
  test: [config: OdooConnectionConfig];
}>();

const form = reactive<OdooConnectionConfig>({
  url: props.config.url,
  database: props.config.database,
  username: props.config.username,
  apiKey: props.config.apiKey,
});

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      Object.assign(form, props.config);
    }
  },
);

function handleSave(): void {
  emit("save", { ...form });
  emit("close");
}
</script>

<template>
  <AppModal :open="open" title="Odoo CRM Connection" @close="emit('close')">
    <form class="flex flex-col gap-3" @submit.prevent="handleSave">
      <AppAlert
        v-if="statusMessage"
        :message="statusMessage"
        :variant="isConnected ? 'success' : 'info'"
      />

      <label class="flex flex-col gap-1">
        <span class="font-mono text-xs uppercase font-semibold text-black">
          Odoo URL
        </span>
        <input
          v-model="form.url"
          type="url"
          required
          placeholder="https://crm.yourcompany.com"
          class="w-full px-3 py-2 text-sm bg-white text-black border border-black rounded-sm focus:outline-none focus:bg-neutral-50"
        />
      </label>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <label class="flex flex-col gap-1">
          <span class="font-mono text-xs uppercase font-semibold text-black">
            Database (Optional)
          </span>
          <input
            v-model="form.database"
            type="text"
            placeholder="Để trống nếu Odoo tự nhận"
            class="w-full px-3 py-2 text-sm bg-white text-black border border-black rounded-sm focus:outline-none focus:bg-neutral-50"
          />
        </label>

        <label class="flex flex-col gap-1">
          <span class="font-mono text-xs uppercase font-semibold text-black">
            Username / Email
          </span>
          <input
            v-model="form.username"
            type="text"
            required
            placeholder="sales@company.vn"
            class="w-full px-3 py-2 text-sm bg-white text-black border border-black rounded-sm focus:outline-none focus:bg-neutral-50"
          />
        </label>
      </div>

      <label class="flex flex-col gap-1">
        <span class="font-mono text-xs uppercase font-semibold text-black">
          API Key / Password (Bearer Token)
        </span>
        <input
          v-model="form.apiKey"
          type="password"
          required
          placeholder="••••••••••••"
          class="w-full px-3 py-2 text-sm bg-white text-black border border-black rounded-sm focus:outline-none focus:bg-neutral-50"
        />
      </label>
    </form>

    <template #footer>
      <AppButton
        variant="secondary"
        :loading="isTesting"
        @click="emit('test', { ...form })"
      >
        {{ isTesting ? "Testing..." : "Test Connection" }}
      </AppButton>
      <AppButton variant="primary" @click="handleSave"> Save Config </AppButton>
    </template>
  </AppModal>
</template>
