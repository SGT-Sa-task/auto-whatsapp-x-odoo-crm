<script setup lang="ts">
import AppButton from "@/components/common/AppButton.vue";
import AppCard from "@/components/common/AppCard.vue";
import InstanceCreateForm from "@/components/instances/InstanceCreateForm.vue";
import InstanceListItem from "@/components/instances/InstanceListItem.vue";
import InstanceQrPanel from "@/components/instances/InstanceQrPanel.vue";
import { useInstanceActions } from "@/composables";
import { useWorkspaceStore } from "@/stores";
import { getInstanceName } from "@/utils/instance.utils";
import { ref } from "vue";

const workspaceStore = useWorkspaceStore();
const {
  isCreating,
  busyInstanceName,
  qrPanel,
  closeQrPanel,
  connectAndShowQr,
  createAndConnect,
  checkState,
  logout,
  remove,
} = useInstanceActions();

const newInstanceName = ref("");

async function handleCreateInstance(name: string): Promise<void> {
  const created = await createAndConnect(name);
  if (created) {
    newInstanceName.value = "";
  }
}
</script>

<template>
  <AppCard title="WhatsApp Instances & QR Pairing">
    <template #actions>
      <AppButton
        variant="ghost"
        :loading="workspaceStore.isLoadingInstances"
        @click="workspaceStore.refreshInstances()"
      >
        Reload
      </AppButton>
    </template>

    <InstanceCreateForm
      v-model="newInstanceName"
      :loading="isCreating"
      @submit="handleCreateInstance"
    />

    <div class="flex flex-col gap-2 max-h-[250px] overflow-y-auto">
      <p
        v-if="!workspaceStore.isAuthenticated"
        class="text-neutral-600 text-xs font-mono m-0"
      >
        Connect and authenticate to manage instances.
      </p>
      <p
        v-else-if="workspaceStore.instancesError"
        class="text-red-700 text-xs font-mono m-0"
      >
        {{ workspaceStore.instancesError }}
      </p>
      <p
        v-else-if="workspaceStore.instances.length === 0"
        class="text-neutral-600 text-xs font-mono m-0"
      >
        No WhatsApp instances found. Create one above to get a QR code.
      </p>

      <InstanceListItem
        v-for="item in workspaceStore.instances"
        v-else
        :key="getInstanceName(item)"
        :item="item"
        :busy="busyInstanceName === getInstanceName(item)"
        @connect="connectAndShowQr"
        @check="checkState"
        @logout="logout"
        @delete="remove"
      />
    </div>

    <InstanceQrPanel :panel="qrPanel" @close="closeQrPanel" />
  </AppCard>
</template>
