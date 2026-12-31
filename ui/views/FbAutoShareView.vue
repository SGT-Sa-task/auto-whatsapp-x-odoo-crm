<script setup lang="ts">
import { onMounted } from "vue";
import AppAlert from "@/components/common/AppAlert.vue";
import AppButton from "@/components/common/AppButton.vue";
import AppCard from "@/components/common/AppCard.vue";
import { useFbShareStore } from "@/stores/fb-share.store";

const shareStore = useFbShareStore();

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

onMounted(() => {
  void shareStore.loadInitial();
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
              v-model="shareStore.fanpageUrl"
              type="url"
              placeholder="https://www.facebook.com/ten-fanpage"
              class="w-full px-3 py-2 text-xs font-mono bg-white border border-black rounded-sm focus:outline-none"
              :disabled="shareStore.isRunning"
            />
          </label>

          <label class="block space-y-1">
            <span class="block font-mono text-xs uppercase text-neutral-700">
              Chrome Profile Facebook
            </span>
            <select
              v-model="shareStore.profileId"
              class="w-full px-3 py-2 text-xs font-mono bg-white border border-black rounded-sm focus:outline-none"
              :disabled="shareStore.isRunning || shareStore.profiles.length === 0"
            >
              <option value="" disabled>
                {{
                  shareStore.profiles.length === 0
                    ? "Chưa có profile (tạo ở tab Chrome Profiles)"
                    : "-- Chọn profile --"
                }}
              </option>
              <option v-for="p in shareStore.profiles" :key="p.id" :value="p.id">
                {{ p.name }} ({{ p.status }})
              </option>
            </select>
          </label>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <AppButton
            variant="secondary"
            :disabled="
              shareStore.isLoading ||
              shareStore.isRunning ||
              shareStore.isSaving
            "
            @click="shareStore.saveConfig()"
          >
            {{ shareStore.isSaving ? "Đang lưu..." : "Lưu cấu hình" }}
          </AppButton>

          <AppButton
            variant="primary"
            :disabled="
              shareStore.isLoading ||
              shareStore.isRunning ||
              !shareStore.fanpageUrl ||
              !shareStore.profileId
            "
            @click="shareStore.runLatest()"
          >
            {{
              shareStore.isWaitingQueue
                ? "Đang chờ hàng đợi FB..."
                : shareStore.isRunning
                  ? "Đang chạy..."
                  : "Like & Share bài mới nhất"
            }}
          </AppButton>

          <AppButton
            v-if="shareStore.isPaused"
            variant="secondary"
            @click="shareStore.resume()"
          >
            Tiếp tục
          </AppButton>

          <AppButton
            v-if="shareStore.isRunning || shareStore.isPaused"
            variant="danger"
            @click="shareStore.stop()"
          >
            Dừng
          </AppButton>
        </div>

        <AppAlert :message="shareStore.duplicateWarning" variant="info" />
        <AppAlert
          :message="shareStore.statusMessage"
          :variant="shareStore.statusVariant"
        />
      </div>
    </AppCard>

    <AppCard v-if="shareStore.logs.length > 0" title="Nhật ký lần chạy">
      <div class="max-h-48 overflow-y-auto space-y-1 font-mono text-xs">
        <div
          v-for="(entry, idx) in shareStore.logs"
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
            Tổng: {{ shareStore.history.length }} bản ghi
          </span>
          <AppButton
            v-if="shareStore.history.length > 0"
            variant="ghost"
            :disabled="shareStore.isRunning"
            @click="shareStore.clearHistory()"
          >
            Xóa lịch sử
          </AppButton>
        </div>

        <div
          v-if="shareStore.history.length === 0"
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
                v-for="item in shareStore.history"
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
                    <span class="text-neutral-500">Gốc:</span>
                    {{ item.postUrl }}
                  </div>
                  <div v-else-if="item.postKey">
                    <span class="text-neutral-500">Key:</span>
                    {{ item.postKey }}
                  </div>
                  <div v-if="item.sharedPostUrl" class="text-emerald-700">
                    <span class="text-neutral-500">Đã share:</span>
                    {{ item.sharedPostUrl }}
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
