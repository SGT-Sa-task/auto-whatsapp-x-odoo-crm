<script setup lang="ts">
import AppAlert from "@/components/common/AppAlert.vue";
import AppButton from "@/components/common/AppButton.vue";
import AppCard from "@/components/common/AppCard.vue";
import { useSettingsStore, useUiStore, useWorkspaceStore } from "@/stores";
import {
  ENV_LOCAL_DOCKER,
  ENV_VPS,
  type EnvironmentType,
} from "@/types/models";
import { ref } from "vue";

const uiStore = useUiStore();
const workspaceStore = useWorkspaceStore();
const settingsStore = useSettingsStore();

const showApiKey = ref(false);

const inputClass =
  "bg-white border border-black rounded-sm px-3 py-2 text-black text-sm font-sans placeholder:text-neutral-500 focus:outline-none focus:ring-1 focus:ring-black";

function handleEnvironmentChange(event: Event): void {
  const target = event.target as HTMLSelectElement;
  settingsStore.applyEnvironmentPreset(target.value as EnvironmentType);
}

async function handleSubmit(): Promise<void> {
  await settingsStore.saveAndTestConfig();
}
</script>

<template>
  <AppCard title="Server Connection & Profile">
    <template #actions>
      <span class="font-mono text-xs uppercase text-neutral-600">{{
        workspaceStore.latencyLabel
      }}</span>
    </template>

    <form class="flex flex-col gap-3" @submit.prevent="handleSubmit">
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <label
          class="flex flex-col gap-1 font-mono text-xs uppercase text-neutral-600"
        >
          <span>Environment Preset</span>
          <select
            :value="settingsStore.config.environment"
            :class="inputClass"
            @change="handleEnvironmentChange"
          >
            <option :value="ENV_LOCAL_DOCKER">
              Local Docker (127.0.0.1:8080)
            </option>
            <option :value="ENV_VPS">VPS Caddy HTTPS</option>
          </select>
        </label>

        <label
          class="flex flex-col gap-1 font-mono text-xs uppercase text-neutral-600"
        >
          <span>Profile Name</span>
          <input
            v-model="settingsStore.config.profile_name"
            type="text"
            placeholder="Local Docker"
            :class="inputClass"
            required
          />
        </label>
      </div>

      <label
        class="flex flex-col gap-1 font-mono text-xs uppercase text-neutral-600"
      >
        <span>Evolution API URL (http:// or https://)</span>
        <input
          v-model="settingsStore.config.server_url"
          type="url"
          placeholder="http://127.0.0.1:8080"
          :class="inputClass"
          required
        />
      </label>

      <label
        class="flex flex-col gap-1 font-mono text-xs uppercase text-neutral-600"
      >
        <span>AUTHENTICATION_API_KEY</span>
        <div class="flex gap-2">
          <input
            v-model="settingsStore.config.api_key"
            :type="showApiKey ? 'text' : 'password'"
            placeholder="Paste API key from .env or VPS"
            :class="['flex-1', inputClass]"
          />
          <AppButton variant="secondary" @click="showApiKey = !showApiKey">
            {{ showApiKey ? "Hide" : "Show" }}
          </AppButton>
        </div>
      </label>

      <div class="flex justify-end">
        <AppButton
          type="submit"
          variant="primary"
          :loading="settingsStore.isSavingConfig"
        >
          Save &amp; Test Connection
        </AppButton>
      </div>
    </form>

    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div class="bg-neutral-50 border border-black rounded-sm p-3">
        <span class="block font-mono text-xs uppercase text-neutral-600">
          Status
        </span>
        <strong class="block mt-1 text-sm font-semibold text-black">{{
          workspaceStore.connectionMessage
        }}</strong>
      </div>
      <div class="bg-neutral-50 border border-black rounded-sm p-3">
        <span class="block font-mono text-xs uppercase text-neutral-600">
          Server Version
        </span>
        <strong class="block mt-1 text-sm font-semibold text-black">{{
          workspaceStore.serverVersionLabel
        }}</strong>
      </div>
    </div>

    <AppAlert
      :message="uiStore.feedback?.text"
      :variant="uiStore.feedback?.isError ? 'error' : 'info'"
    />

    <div
      class="bg-neutral-50 border border-black rounded-sm p-3 text-xs flex flex-col gap-1"
    >
      <div class="flex gap-2 items-baseline">
        <span class="font-mono uppercase text-neutral-600 min-w-[80px]"
          >Config Dir:</span
        >
        <code class="break-all font-mono text-black">{{
          workspaceStore.configDir
        }}</code>
      </div>
      <div class="flex gap-2 items-baseline">
        <span class="font-mono uppercase text-neutral-600 min-w-[80px]"
          >Logs Dir:</span
        >
        <code class="break-all font-mono text-black">{{
          workspaceStore.logsDir
        }}</code>
      </div>
    </div>
  </AppCard>
</template>
