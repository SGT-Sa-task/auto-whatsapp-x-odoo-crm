<script setup lang="ts">
import { computed, onMounted, reactive, ref } from "vue";
import { useChromeProfilesStore } from "@/stores/chrome-profiles.store";
import type { ChromeTaskAction } from "@/types/chrome-profiles.types";

const store = useChromeProfilesStore();

const newProfile = reactive({
  name: "",
  notes: "",
  dailyLimit: 20,
});

const taskForm = reactive<{
  action: ChromeTaskAction;
  targetUrl: string;
  content: string;
  minDelayMs: number;
  maxDelayMs: number;
}>({
  action: "check_session",
  targetUrl: "https://www.facebook.com",
  content: "",
  minDelayMs: 1200,
  maxDelayMs: 2800,
});

const localError = ref<string | null>(null);

const selectedProfile = computed(
  () =>
    store.profiles.find((p) => p.id === store.selectedProfileId) ?? null,
);

onMounted(async () => {
  await store.initEventListener();
  await store.loadProfiles();
});

async function handleCreateProfile() {
  localError.value = null;
  if (!newProfile.name.trim()) {
    localError.value = "Vui lòng nhập tên Profile.";
    return;
  }
  try {
    await store.createProfile({
      name: newProfile.name.trim(),
      notes: newProfile.notes.trim(),
      dailyLimit: Number(newProfile.dailyLimit) || 20,
    });
    newProfile.name = "";
    newProfile.notes = "";
    newProfile.dailyLimit = 20;
  } catch (err) {
    localError.value = err instanceof Error ? err.message : String(err);
  }
}

async function handleDelete(profileId: string) {
  localError.value = null;
  try {
    await store.deleteProfile(profileId);
  } catch (err) {
    localError.value = err instanceof Error ? err.message : String(err);
  }
}

async function handleOpenManual(profileId: string) {
  localError.value = null;
  try {
    await store.openManual(profileId);
  } catch (err) {
    localError.value = err instanceof Error ? err.message : String(err);
  }
}

async function handleRunTask() {
  localError.value = null;
  if (!selectedProfile.value) {
    localError.value = "Vui lòng chọn một Chrome Profile.";
    return;
  }
  try {
    await store.runTask(selectedProfile.value.id, {
      action: taskForm.action,
      targetUrl: taskForm.targetUrl.trim() || "https://www.facebook.com",
      content: taskForm.content.trim() || undefined,
      minDelayMs: Number(taskForm.minDelayMs) || 1200,
      maxDelayMs: Number(taskForm.maxDelayMs) || 2800,
    });
  } catch (err) {
    localError.value = err instanceof Error ? err.message : String(err);
  }
}

async function handleResume(profileId: string) {
  localError.value = null;
  try {
    await store.resumeTask(profileId);
  } catch (err) {
    localError.value = err instanceof Error ? err.message : String(err);
  }
}

async function handleStop(profileId: string) {
  localError.value = null;
  try {
    await store.stopTask(profileId);
  } catch (err) {
    localError.value = err instanceof Error ? err.message : String(err);
  }
}
</script>

<template>
  <div class="space-y-4">
    <section class="bg-white border border-black rounded-sm p-4">
      <div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-black">
        <div>
          <span class="font-mono text-xs uppercase text-neutral-600">
            [CHROME PLAYWRIGHT PROFILES]
          </span>
          <h1 class="text-lg font-bold tracking-tight text-black">
            Quản Lý Chrome Profiles &amp; Tác Vụ Facebook
          </h1>
        </div>
        <button
          type="button"
          class="px-3 py-1.5 border border-black rounded-sm bg-white text-black font-mono text-xs uppercase hover:bg-neutral-100 active:translate-y-0.5 transition-colors duration-150"
          @click="store.loadProfiles()"
        >
          Làm mới
        </button>
      </div>

      <div
        v-if="localError || store.errorMessage"
        class="mt-3 p-3 border border-black bg-neutral-100 font-mono text-xs text-red-700"
      >
        {{ localError || store.errorMessage }}
      </div>

      <div class="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
        <div class="md:col-span-1 border border-black p-3 bg-neutral-50 space-y-3">
          <h2 class="font-mono text-xs uppercase font-bold text-black">
            Tạo Profile Mới
          </h2>
          <div class="space-y-2">
            <label class="block font-mono text-xs uppercase text-neutral-700">
              Tên tài khoản / Profile
              <input
                v-model="newProfile.name"
                type="text"
                placeholder="VD: FB Sale 01"
                class="mt-1 w-full px-2.5 py-1.5 border border-black rounded-sm bg-white text-sm text-black"
              />
            </label>
            <label class="block font-mono text-xs uppercase text-neutral-700">
              Giới hạn thao tác / ngày
              <input
                v-model.number="newProfile.dailyLimit"
                type="number"
                min="1"
                max="200"
                class="mt-1 w-full px-2.5 py-1.5 border border-black rounded-sm bg-white text-sm text-black"
              />
            </label>
            <label class="block font-mono text-xs uppercase text-neutral-700">
              Ghi chú
              <input
                v-model="newProfile.notes"
                type="text"
                placeholder="Tuỳ chọn"
                class="mt-1 w-full px-2.5 py-1.5 border border-black rounded-sm bg-white text-sm text-black"
              />
            </label>
            <button
              type="button"
              class="w-full px-3 py-2 border border-black rounded-sm bg-black text-white font-mono text-xs uppercase hover:bg-neutral-800 active:translate-y-0.5 transition-colors duration-150"
              @click="handleCreateProfile"
            >
              + Thêm Profile
            </button>
          </div>
        </div>

        <div class="md:col-span-2 border border-black p-3 bg-white">
          <h2 class="font-mono text-xs uppercase font-bold text-black mb-3">
            Danh Sách Chrome Profiles ({{ store.profiles.length }})
          </h2>

          <div
            v-if="store.profiles.length === 0"
            class="p-6 border border-black bg-neutral-50 text-center font-mono text-xs text-neutral-600"
          >
            Chưa có profile nào. Hãy tạo profile mới để mở Chrome đăng nhập Facebook.
          </div>

          <div v-else class="divide-y divide-black border border-black">
            <div
              v-for="profile in store.profiles"
              :key="profile.id"
              class="p-3 flex flex-wrap items-center justify-between gap-3 transition-colors duration-150"
              :class="
                store.selectedProfileId === profile.id
                  ? 'bg-neutral-100'
                  : 'bg-white hover:bg-neutral-50'
              "
              @click="store.selectedProfileId = profile.id"
            >
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2">
                  <span class="font-semibold text-sm text-black">
                    {{ profile.name }}
                  </span>
                  <span class="px-1.5 py-0.5 border border-black font-mono text-[10px] uppercase">
                    {{ profile.status }}
                  </span>
                  <span class="font-mono text-xs text-neutral-600">
                    {{ profile.actionsToday }}/{{ profile.dailyLimit }} lượt
                  </span>
                </div>
                <p class="mt-1 font-mono text-[11px] text-neutral-500 truncate">
                  {{ profile.userDataDir }}
                </p>
              </div>

              <div class="flex flex-wrap items-center gap-2" @click.stop>
                <button
                  v-if="profile.status === 'idle' || profile.status === 'error'"
                  type="button"
                  class="px-2.5 py-1.5 border border-black rounded-sm bg-white text-black font-mono text-xs uppercase hover:bg-neutral-100"
                  @click="handleOpenManual(profile.id)"
                >
                  Mở Login Tay
                </button>
                <button
                  v-if="profile.status === 'paused_for_human'"
                  type="button"
                  class="px-2.5 py-1.5 border border-black rounded-sm bg-black text-white font-mono text-xs uppercase hover:bg-neutral-800"
                  @click="handleResume(profile.id)"
                >
                  Tiếp tục
                </button>
                <button
                  v-if="profile.status === 'running' || profile.status === 'paused_for_human'"
                  type="button"
                  class="px-2.5 py-1.5 border border-black rounded-sm bg-white text-black font-mono text-xs uppercase hover:bg-neutral-100"
                  @click="handleStop(profile.id)"
                >
                  Dừng
                </button>
                <button
                  v-if="profile.status === 'idle' || profile.status === 'error'"
                  type="button"
                  class="px-2 py-1.5 border border-black rounded-sm bg-white text-neutral-700 font-mono text-xs uppercase hover:bg-neutral-100"
                  @click="handleDelete(profile.id)"
                >
                  Xoá
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div class="bg-white border border-black rounded-sm p-4 space-y-3">
        <div class="pb-2 border-b border-black">
          <h2 class="font-mono text-xs uppercase font-bold text-black">
            Chạy Tác Vụ Cơ Bản
          </h2>
          <p class="text-xs text-neutral-600 mt-0.5">
            Profile đang chọn:
            <span class="font-semibold text-black">
              {{ selectedProfile ? selectedProfile.name : "Chưa chọn" }}
            </span>
          </p>
        </div>

        <label class="block font-mono text-xs uppercase text-neutral-700">
          Loại tác vụ
          <select
            v-model="taskForm.action"
            class="mt-1 w-full px-2.5 py-1.5 border border-black rounded-sm bg-white text-sm text-black"
          >
            <option value="check_session">Kiểm tra phiên đăng nhập (Check Session)</option>
            <option value="like_post">Like bài viết</option>
            <option value="comment_post">Comment bài viết</option>
            <option value="create_post">Đăng bài mới</option>
            <option value="group_action">Tham gia / Đăng bài nhóm</option>
          </select>
        </label>

        <label class="block font-mono text-xs uppercase text-neutral-700">
          URL mục tiêu
          <input
            v-model="taskForm.targetUrl"
            type="text"
            placeholder="https://www.facebook.com/..."
            class="mt-1 w-full px-2.5 py-1.5 border border-black rounded-sm bg-white text-sm text-black"
          />
        </label>

        <label class="block font-mono text-xs uppercase text-neutral-700">
          Nội dung (nếu comment / đăng bài)
          <textarea
            v-model="taskForm.content"
            rows="3"
            placeholder="Nhập nội dung tương tác..."
            class="mt-1 w-full px-2.5 py-1.5 border border-black rounded-sm bg-white text-sm text-black"
          />
        </label>

        <div class="grid grid-cols-2 gap-3">
          <label class="block font-mono text-xs uppercase text-neutral-700">
            Delay Min (ms)
            <input
              v-model.number="taskForm.minDelayMs"
              type="number"
              min="300"
              class="mt-1 w-full px-2.5 py-1.5 border border-black rounded-sm bg-white text-sm text-black"
            />
          </label>
          <label class="block font-mono text-xs uppercase text-neutral-700">
            Delay Max (ms)
            <input
              v-model.number="taskForm.maxDelayMs"
              type="number"
              min="500"
              class="mt-1 w-full px-2.5 py-1.5 border border-black rounded-sm bg-white text-sm text-black"
            />
          </label>
        </div>

        <button
          type="button"
          :disabled="!selectedProfile || selectedProfile.status === 'running'"
          class="w-full px-3 py-2 border border-black rounded-sm bg-black text-white font-mono text-xs uppercase hover:bg-neutral-800 disabled:opacity-40 active:translate-y-0.5 transition-colors duration-150"
          @click="handleRunTask"
        >
          Chạy Tác Vụ Trên Chrome
        </button>
      </div>

      <div class="bg-white border border-black rounded-sm p-4 flex flex-col">
        <div class="flex items-center justify-between pb-2 border-b border-black">
          <h2 class="font-mono text-xs uppercase font-bold text-black">
            Nhật Ký Chrome Sidecar ({{ store.logs.length }})
          </h2>
          <button
            type="button"
            class="px-2 py-1 border border-black rounded-sm bg-white font-mono text-[11px] uppercase hover:bg-neutral-100"
            @click="store.clearLogs()"
          >
            Xoá log
          </button>
        </div>

        <div class="mt-3 flex-1 max-h-80 overflow-y-auto border border-black bg-neutral-50 p-2 space-y-1.5 font-mono text-xs">
          <div
            v-if="store.logs.length === 0"
            class="text-neutral-500 p-2 text-center"
          >
            Chưa có sự kiện nào.
          </div>
          <div
            v-for="(entry, idx) in store.logs"
            :key="`${entry.timestamp}-${idx}`"
            class="p-1.5 border border-black bg-white"
          >
            <div class="flex items-center justify-between gap-2 text-[10px] text-neutral-600">
              <span>[{{ entry.level }}] {{ entry.eventType }}</span>
              <span>{{ entry.timestamp.slice(11, 19) }}</span>
            </div>
            <p class="text-black mt-0.5 break-words">{{ entry.message }}</p>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
