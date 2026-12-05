<script setup lang="ts">
import { ref } from 'vue';
import AppButton from '@/components/common/AppButton.vue';
import AppCard from '@/components/common/AppCard.vue';
import { useAppStore, useInstancesStore } from '@/stores';
import { getInstanceName, getInstanceState } from '@/utils/instance.utils';

const appStore = useAppStore();
const instancesStore = useInstancesStore();

const newInstanceName = ref('');

async function handleCreateInstance(): Promise<void> {
  const created = await instancesStore.createAndConnectInstance(newInstanceName.value);
  if (created) {
    newInstanceName.value = '';
  }
}
</script>

<template>
  <AppCard title="WhatsApp Instances & QR Pairing">
    <template #actions>
      <AppButton
        variant="ghost"
        :loading="instancesStore.isLoadingInstances"
        @click="instancesStore.refreshInstances()"
      >
        Reload
      </AppButton>
    </template>

    <form class="flex gap-2" @submit.prevent="handleCreateInstance">
      <input
        v-model="newInstanceName"
        type="text"
        placeholder="Instance name (e.g. main-office)"
        pattern="[a-zA-Z0-9_-]+"
        class="flex-1 bg-white border border-black rounded-sm px-3 py-2 text-black text-sm font-sans placeholder:text-neutral-500 focus:outline-none focus:ring-1 focus:ring-black"
        required
      />
      <AppButton
        type="submit"
        variant="primary"
        :loading="instancesStore.isCreatingInstance"
      >
        Create &amp; Connect
      </AppButton>
    </form>

    <div class="flex flex-col gap-2 max-h-[250px] overflow-y-auto">
      <p v-if="!appStore.isAuthenticated" class="text-neutral-600 text-xs font-mono m-0">
        Connect and authenticate to manage instances.
      </p>
      <p v-else-if="instancesStore.instancesError" class="text-red-700 text-xs font-mono m-0">
        {{ instancesStore.instancesError }}
      </p>
      <p v-else-if="instancesStore.instances.length === 0" class="text-neutral-600 text-xs font-mono m-0">
        No WhatsApp instances found. Create one above to get a QR code.
      </p>

      <div
        v-for="item in instancesStore.instances"
        v-else
        :key="getInstanceName(item)"
        class="flex flex-wrap justify-between items-center gap-3 bg-white border border-black rounded-sm p-3 transition-colors duration-150 hover:bg-neutral-100"
      >
        <div class="flex flex-col gap-0.5">
          <strong class="text-sm font-semibold text-black">{{ getInstanceName(item) }}</strong>
          <span class="font-mono text-xs uppercase text-neutral-600">
            State: {{ getInstanceState(item) }}
          </span>
        </div>

        <div class="flex flex-wrap gap-1.5">
          <AppButton
            variant="primary"
            @click="instancesStore.connectAndShowQr(getInstanceName(item))"
          >
            QR / Connect
          </AppButton>
          <AppButton
            variant="secondary"
            @click="instancesStore.checkInstanceState(getInstanceName(item))"
          >
            Check
          </AppButton>
          <AppButton
            variant="secondary"
            @click="instancesStore.logoutInstance(getInstanceName(item))"
          >
            Logout
          </AppButton>
          <AppButton
            variant="danger"
            @click="instancesStore.deleteInstance(getInstanceName(item))"
          >
            Delete
          </AppButton>
        </div>
      </div>
    </div>

    <div
      v-if="instancesStore.qrPanel.visible"
      class="bg-neutral-50 border border-black rounded-sm p-4"
    >
      <div class="flex justify-between items-center mb-3 border-b border-black pb-2">
        <h3 class="m-0 text-sm font-bold tracking-tight text-black">{{ instancesStore.qrPanel.title }}</h3>
        <AppButton variant="ghost" @click="instancesStore.closeQrPanel()">
          Close
        </AppButton>
      </div>
      <div class="flex flex-col items-center gap-2">
        <img
          v-if="instancesStore.qrPanel.imageUrl"
          :src="instancesStore.qrPanel.imageUrl"
          alt="WhatsApp QR Code"
          class="max-w-[220px] border border-black rounded-none bg-white p-2"
        />
        <div
          v-if="instancesStore.qrPanel.codeText"
          class="font-mono text-xs bg-white border border-black px-3 py-2 rounded-sm break-all text-black"
        >
          {{ instancesStore.qrPanel.codeText }}
        </div>
        <p v-if="instancesStore.qrPanel.hint" class="text-neutral-600 text-xs font-mono m-0">
          {{ instancesStore.qrPanel.hint }}
        </p>
      </div>
    </div>
  </AppCard>
</template>
