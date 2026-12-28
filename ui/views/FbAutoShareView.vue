<script setup lang="ts">
import { onMounted, ref } from "vue";
import AppAlert from "@/components/common/AppAlert.vue";
import AppButton from "@/components/common/AppButton.vue";
import AppCard from "@/components/common/AppCard.vue";
import { useTauriEvent } from "@/composables/useTauriEvent";
import {
  chromeListProfiles,
  chromeResumeTask,
  chromeStopTask,
  fbShareClearHistory,
  fbShareGetState,
  fbShareRunLatest,
  fbShareSaveConfig,
} from "@/services/commands";
import type { ChromeProfile } from "@/types/chrome-profiles.types";
import type { FbShareEvent, FbShareHistoryItem } from "@/types/fb-share.types";

const profiles = ref<ChromeProfile[]>([]);
const fanpageUrl = ref("");
const profileId = ref("");
const history = ref<FbShareHistoryItem[]>([]);
const logs = ref<FbShareEvent[]>([]);

const isLoading = ref(false);
const isSaving = ref(false);
const isRunning = ref(false);
const isPaused = ref(false);

const statusMessage = ref<string | null>(null);
const statusVariant = ref<"info" | "success" | "error">("info");
const duplicateWarning = ref<string | null>(null);

function formatError(err: unknown): string {
  if (typeof err === "object" && err !== null && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return String(err);
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

function appendLog(event: FbShareEvent) {
  logs.value = [event, ...logs.value].slice(0, 80);
  if (event.kind === "paused_for_human") {
    isPaused.value = true;
  } else if (event.kind === "completed") {
    isPaused.value = false;
  }
}

useTauriEvent("fb-share:event", (payload) => {
  appendLog(payload);
  if (payload.kind === "duplicate_warning") {
    duplicateWarning.value = payload.message;
  }
});

async function loadInitial() {
  isLoading.value = true;
  statusMessage.value = null;
  try {
    const [profileList, shareState] = await Promise.all([
      chromeListProfiles(),
      fbShareGetState(),
    ]);
    profiles.value = profileList;
    fanpageUrl.value = shareState.config.fanpageUrl || "";
    profileId.value = shareState.config.profileId || profileList[0]?.id || "";
    history.value = shareState.history;
  } catch (err) {
    statusVariant.value = "error";
    statusMessage.value = formatError(err);
  } finally {
    isLoading.value = false;
  }
}

async function handleSaveConfig() {
  isSaving.value = true;
  statusMessage.value = null;
  try {
    const saved = await fbShareSaveConfig({
      fanpageUrl: fanpageUrl.value,
      profileId: profileId.value,
    });
    fanpageUrl.value = saved.fanpageUrl;
    profileId.value = saved.profileId;
    statusVariant.value = "success";
    statusMessage.value = "Đã lưu cấu hình Fanpage và Profile.";
  } catch (err) {
    statusVariant.value = "error";
    statusMessage.value = formatError(err);
  } finally {
    isSaving.value = false;
  }
}

async function handleRunLatest() {
  isRunning.value = true;
  isPaused.value = false;
  statusMessage.value = null;
  duplicateWarning.value = null;
  logs.value = [];

  try {
    await fbShareSaveConfig({
      fanpageUrl: fanpageUrl.value,
      profileId: profileId.value,
    });
    const outcome = await fbShareRunLatest();
    history.value = [outcome.item, ...history.value].slice(0, 200);
    if (outcome.duplicateWarning) {
      duplicateWarning.value = outcome.duplicateWarning;
    }
    if (outcome.item.status === "success") {
      statusVariant.value = "success";
      const likeNote = outcome.item.liked ? "đã thích" : "bỏ qua thích";
      statusMessage.value = `Hoàn tất: ${likeNote} & đã share công khai.`;
    } else {
      statusVariant.value = "error";
      statusMessage.value =
        outcome.item.error || "Chưa hoàn tất được thao tác chia sẻ.";
    }
  } catch (err) {
    statusVariant.value = "error";
    statusMessage.value = formatError(err);
  } finally {
    isRunning.value = false;
    isPaused.value = false;
  }
}

async function handleResume() {
  if (!profileId.value) return;
  try {
    await chromeResumeTask(profileId.value);
    isPaused.value = false;
  } catch (err) {
    statusVariant.value = "error";
    statusMessage.value = formatError(err);
  }
}

async function handleStop() {
  if (!profileId.value) return;
  try {
    await chromeStopTask(profileId.value);
    isPaused.value = false;
  } catch (err) {
    statusVariant.value = "error";
    statusMessage.value = formatError(err);
  }
}

async function handleClearHistory() {
  try {
    await fbShareClearHistory();
    history.value = [];
    duplicateWarning.value = null;
    statusVariant.value = "info";
    statusMessage.value = "Đã xóa lịch sử share.";
  } catch (err) {
    statusVariant.value = "error";
    statusMessage.value = formatError(err);
  }
}

onMounted(() => {
  void loadInitial();
});
</script>

<template>
  <div class="space-y-4">
    <AppCard title="FB Auto Share — Cấu hình">
      <div class="space-y-3">
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label class="block space-y-1">
            <span class="block font-mono text-xs uppercase text-neutral-700">
              Link Fanpage Facebook
            </span>
            <input
              v-model="fanpageUrl"
              type="url"
              placeholder="https://www.facebook.com/ten-fanpage"
              class="w-full px-3 py-2 text-xs font-mono bg-white border border-black rounded-sm focus:outline-none"
              :disabled="isRunning"
            />
          </label>

          <label class="block space-y-1">
            <span class="block font-mono text-xs uppercase text-neutral-700">
              Chrome Profile Facebook
            </span>
            <select
              v-model="profileId"
              class="w-full px-3 py-2 text-xs font-mono bg-white border border-black rounded-sm focus:outline-none"
              :disabled="isRunning || profiles.length === 0"
            >
              <option value="" disabled>
                {{
                  profiles.length === 0
                    ? "Chưa có profile (tạo ở tab Chrome Profiles)"
                    : "-- Chọn profile --"
                }}
              </option>
              <option v-for="p in profiles" :key="p.id" :value="p.id">
                {{ p.name }} ({{ p.status }})
              </option>
            </select>
          </label>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <AppButton
            variant="secondary"
            :disabled="isLoading || isRunning || isSaving"
            @click="handleSaveConfig"
          >
            {{ isSaving ? "Đang lưu..." : "Lưu cấu hình" }}
          </AppButton>

          <AppButton
            variant="primary"
            :disabled="isLoading || isRunning || !fanpageUrl || !profileId"
            @click="handleRunLatest"
          >
            {{ isRunning ? "Đang chạy..." : "Like & Share bài mới nhất" }}
          </AppButton>

          <AppButton
            v-if="isPaused"
            variant="secondary"
            @click="handleResume"
          >
            Tiếp tục
          </AppButton>

          <AppButton
            v-if="isRunning || isPaused"
            variant="danger"
            @click="handleStop"
          >
            Dừng
          </AppButton>
        </div>

        <AppAlert :message="duplicateWarning" variant="info" />
        <AppAlert :message="statusMessage" :variant="statusVariant" />
      </div>
    </AppCard>

    <AppCard v-if="logs.length > 0" title="Nhật ký lần chạy">
      <div class="max-h-48 overflow-y-auto space-y-1 font-mono text-xs">
        <div
          v-for="(entry, idx) in logs"
          :key="`${entry.timestamp}-${idx}`"
          class="flex gap-2 border-b border-neutral-200 pb-1 last:border-0"
        >
          <span class="text-neutral-500 shrink-0">
            [{{ entry.level }}]
          </span>
          <span
            :class="
              entry.level === 'ERROR'
                ? 'text-red-700'
                : entry.level === 'WARN'
                  ? 'text-amber-700'
                  : 'text-black'
            "
          >
            {{ entry.message }}
          </span>
        </div>
      </div>
    </AppCard>

    <AppCard title="Lịch sử Share">
      <div class="space-y-3">
        <div class="flex items-center justify-between">
          <span class="font-mono text-xs text-neutral-600">
            Tổng: {{ history.length }} bản ghi
          </span>
          <AppButton
            v-if="history.length > 0"
            variant="ghost"
            :disabled="isRunning"
            @click="handleClearHistory"
          >
            Xóa lịch sử
          </AppButton>
        </div>

        <div
          v-if="history.length === 0"
          class="font-mono text-xs text-neutral-500 py-4 text-center"
        >
          Chưa có lần chạy nào.
        </div>

        <div v-else class="overflow-x-auto">
          <table class="w-full text-left font-mono text-xs border-collapse">
            <thead>
              <tr class="border-b border-black">
                <th class="py-1.5 pr-3">Thời gian</th>
                <th class="py-1.5 pr-3">Trạng thái</th>
                <th class="py-1.5 pr-3">Like</th>
                <th class="py-1.5 pr-3">Share</th>
                <th class="py-1.5 pr-3">Bài viết / Ghi chú</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="item in history"
                :key="item.id"
                class="border-b border-neutral-200 align-top"
              >
                <td class="py-1.5 pr-3 whitespace-nowrap text-neutral-600">
                  {{ formatTime(item.ranAt) }}
                </td>
                <td class="py-1.5 pr-3 whitespace-nowrap">
                  <span
                    :class="
                      item.status === 'success'
                        ? 'text-emerald-700 font-semibold'
                        : 'text-red-700 font-semibold'
                    "
                  >
                    {{ item.status }}
                  </span>
                  <span
                    v-if="item.isDuplicate"
                    class="ml-1 px-1 py-0.5 border border-black text-[10px] uppercase"
                  >
                    Trùng
                  </span>
                </td>
                <td class="py-1.5 pr-3 whitespace-nowrap">
                  {{ item.liked ? "OK" : "-" }}
                </td>
                <td class="py-1.5 pr-3 whitespace-nowrap">
                  {{ item.shared ? "OK" : "-" }}
                </td>
                <td class="py-1.5 break-all">
                  <div v-if="item.postUrl">
                    <span class="text-neutral-500">Gốc:</span> {{ item.postUrl }}
                  </div>
                  <div v-else-if="item.postKey">
                    <span class="text-neutral-500">Key:</span> {{ item.postKey }}
                  </div>
                  <div v-if="item.sharedPostUrl" class="text-emerald-700">
                    <span class="text-neutral-500">Đã share:</span> {{ item.sharedPostUrl }}
                  </div>
                  <div v-if="item.error" class="text-red-700">
                    {{ item.error }}
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </AppCard>
  </div>
</template>
