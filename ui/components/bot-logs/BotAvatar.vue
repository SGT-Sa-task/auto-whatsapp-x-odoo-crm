<script setup lang="ts">
import type { BotChannelId } from "@/types/unified-logs.types";

export interface Props {
  channelId: BotChannelId;
  code: string;
  bgClass: string;
  size?: "sm" | "md" | "lg";
  ringLight?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  size: "md",
  ringLight: false,
});

const sizeClass: Record<NonNullable<Props["size"]>, string> = {
  sm: "w-7 h-7 text-[10px]",
  md: "w-9 h-9 text-xs",
  lg: "w-10 h-10 text-xs",
};

const iconSizeClass: Record<NonNullable<Props["size"]>, string> = {
  sm: "w-3.5 h-3.5",
  md: "w-4 h-4",
  lg: "w-5 h-5",
};
</script>

<template>
  <div
    :class="[
      'shrink-0 rounded-full flex items-center justify-center font-mono font-semibold uppercase select-none border border-black',
      sizeClass[props.size],
      props.bgClass,
      props.ringLight ? 'ring-1 ring-white border-white/80' : '',
    ]"
    aria-hidden="true"
  >
    <svg
      v-if="props.channelId === 'all'"
      :class="iconSizeClass[props.size]"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d="M12 2 2 7l10 5 10-5-10-5Z" />
      <path d="m2 17 10 5 10-5" />
      <path d="m2 12 10 5 10-5" />
    </svg>
    <span v-else>{{ props.code }}</span>
  </div>
</template>
