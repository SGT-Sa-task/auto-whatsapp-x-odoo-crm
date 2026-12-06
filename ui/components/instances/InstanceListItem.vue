<script setup lang="ts">
import { computed } from 'vue';
import AppButton from '@/components/common/AppButton.vue';
import type { EvolutionInstanceItem } from '@/types/models';
import { getInstanceName, getInstanceState } from '@/utils/instance.utils';

export interface Props {
  item: EvolutionInstanceItem;
  busy?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  busy: false,
});

const emit = defineEmits<{
  connect: [name: string];
  check: [name: string];
  logout: [name: string];
  delete: [name: string];
}>();

const instanceName = computed(() => getInstanceName(props.item));
const instanceState = computed(() => getInstanceState(props.item));
</script>

<template>
  <div
    class="flex flex-wrap justify-between items-center gap-3 bg-white border border-black rounded-sm p-3 transition-colors duration-150 hover:bg-neutral-100"
  >
    <div class="flex flex-col gap-0.5">
      <strong class="text-sm font-semibold text-black">{{ instanceName }}</strong>
      <span class="font-mono text-xs uppercase text-neutral-600">
        State: {{ instanceState }}
      </span>
    </div>

    <div class="flex flex-wrap gap-1.5">
      <AppButton
        variant="primary"
        :disabled="busy"
        @click="emit('connect', instanceName)"
      >
        QR / Connect
      </AppButton>
      <AppButton
        variant="secondary"
        :disabled="busy"
        @click="emit('check', instanceName)"
      >
        Check
      </AppButton>
      <AppButton
        variant="secondary"
        :disabled="busy"
        @click="emit('logout', instanceName)"
      >
        Logout
      </AppButton>
      <AppButton
        variant="danger"
        :disabled="busy"
        @click="emit('delete', instanceName)"
      >
        Delete
      </AppButton>
    </div>
  </div>
</template>
