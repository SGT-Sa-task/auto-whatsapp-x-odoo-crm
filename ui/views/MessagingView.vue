<script setup lang="ts">
import { ref } from 'vue';
import AppButton from '@/components/common/AppButton.vue';
import AppCard from '@/components/common/AppCard.vue';
import { useInstancesStore } from '@/stores';

const instancesStore = useInstancesStore();

const recipientNumber = ref('');
const messageText = ref('');

const inputClass =
  'bg-white border border-black rounded-sm px-3 py-2 text-black text-sm font-sans placeholder:text-neutral-500 focus:outline-none focus:ring-1 focus:ring-black';

async function handleSendMessage(): Promise<void> {
  await instancesStore.sendTestMessage(
    instancesStore.selectedInstanceName,
    recipientNumber.value,
    messageText.value,
  );
}
</script>

<template>
  <AppCard title="Send Test Message">
    <form class="flex flex-col gap-3" @submit.prevent="handleSendMessage">
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <label class="flex flex-col gap-1 font-mono text-xs uppercase text-neutral-600">
          <span>Instance Name</span>
          <input
            v-model="instancesStore.selectedInstanceName"
            type="text"
            placeholder="main-office"
            :class="inputClass"
            required
          />
        </label>
        <label class="flex flex-col gap-1 font-mono text-xs uppercase text-neutral-600">
          <span>Recipient Phone (with country code)</span>
          <input
            v-model="recipientNumber"
            type="text"
            placeholder="84901234567"
            :class="inputClass"
            required
          />
        </label>
      </div>

      <label class="flex flex-col gap-1 font-mono text-xs uppercase text-neutral-600">
        <span>Message Text</span>
        <textarea
          v-model="messageText"
          rows="3"
          placeholder="Hello from Auto-WhatsApp Thin Client!"
          :class="inputClass"
          required
        />
      </label>

      <div class="flex justify-end">
        <AppButton
          type="submit"
          variant="primary"
          :loading="instancesStore.isSendingMessage"
        >
          Send Test Message
        </AppButton>
      </div>
    </form>

    <pre
      v-if="instancesStore.messageResult"
      class="m-0 bg-neutral-100 border border-black rounded-sm p-3 overflow-auto font-mono text-xs text-black leading-relaxed whitespace-pre-wrap break-words max-h-[130px]"
    >{{ instancesStore.messageResult }}</pre>
  </AppCard>
</template>
