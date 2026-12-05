<script setup lang="ts">
import ConnectionView from './ConnectionView.vue';
import InstancesView from './InstancesView.vue';
import LogsView from './LogsView.vue';
import MessagingView from './MessagingView.vue';
</script>

<template>
  <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
    <ConnectionView />
    <InstancesView />
    <MessagingView />
    <LogsView />
  </div>
</template>
