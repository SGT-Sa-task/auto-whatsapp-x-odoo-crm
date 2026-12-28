<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useChromeProfilesStore } from "@/stores/chrome-profiles.store";
import { useSgtCommentStore } from "@/stores/sgt-comment.store";

const commentStore = useSgtCommentStore();
const fbStore = useChromeProfilesStore();

const selectedProfileId = ref("");
const targetCount = ref(5);
const delayMinMs = ref(1500);
const delayMaxMs = ref(3200);

const s360Url = ref("https://social360.sge.vn");
const s360Db = ref("social360");
const s360Login = ref("");
const s360Password = ref("");

const isIdle = computed(() => commentStore.snapshot.state === "idle");
const isPaused = computed(
  () => commentStore.snapshot.state === "paused_for_human",
);

onMounted(async () => {
  await commentStore.initListener();
  await Promise.all([fbStore.loadProfiles(), commentStore.refreshAll()]);
  if (!selectedProfileId.value && fbStore.profiles.length > 0) {
    selectedProfileId.value = fbStore.profiles[0].id;
  }
  if (commentStore.s360Status) {
    s360Url.value = commentStore.s360Status.url;
    s360Db.value = commentStore.s360Status.database;
  }
});

onUnmounted(() => {
  commentStore.disposeListener();
});

async function handleStart() {
  if (!selectedProfileId.value) return;
  await commentStore.startRun({
    profile_id: selectedProfileId.value,
    target: Math.max(1, Math.min(50, Number(targetCount.value) || 1)),
    delay_min_ms: Number(delayMinMs.value) || 1500,
    delay_max_ms: Number(delayMaxMs.value) || 3200,
  });
}

async function handleS360Login() {
  const ok = await commentStore.loginS360({
    url: s360Url.value,
    database: s360Db.value,
    login: s360Login.value,
    password: s360Password.value,
  });
  if (ok) {
    s360Password.value = "";
  }
}
</script>

<template>
  <div class="space-y-4">
    <div
      class="bg-white border border-black rounded-sm p-4 flex flex-wrap items-center justify-between gap-3"
    >
      <div>
        <h1 class="font-mono text-sm uppercase font-semibold text-black">
          SGT Auto Comment
        </h1>
        <p class="text-xs text-neutral-600 mt-1">
          State:
          <span class="font-mono font-semibold uppercase text-black">{{
            commentStore.snapshot.state
          }}</span>
          <span class="mx-2">|</span>
          Tiến độ:
          <span class="font-mono text-black"
            >{{ commentStore.snapshot.done }}/{{
              commentStore.snapshot.total
            }}</span
          >
          <span
            v-if="commentStore.snapshot.pause_reason"
            class="ml-2 font-mono text-black underline"
          >
            ({{ commentStore.snapshot.pause_reason }})
          </span>
        </p>
      </div>
      <div class="flex gap-2">
        <button
          type="button"
          class="px-3 py-1.5 rounded-sm border border-black bg-white text-black font-mono text-xs uppercase hover:bg-neutral-100"
          :disabled="commentStore.loading"
          @click="commentStore.refreshAll()"
        >
          Làm mới
        </button>
      </div>
    </div>

    <div
      v-if="commentStore.error"
      class="bg-white border border-black rounded-sm p-3 text-xs font-mono text-black"
    >
      ERROR: {{ commentStore.error }}
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <!-- Run Control -->
      <section class="bg-white border border-black rounded-sm p-4 space-y-3">
        <h2 class="font-mono text-xs uppercase font-semibold text-black">
          Điều khiển chạy
        </h2>
        <div class="grid grid-cols-2 gap-2">
          <label class="col-span-2 block text-xs font-mono uppercase">
            Chrome Profile
            <select
              v-model="selectedProfileId"
              class="mt-1 w-full border border-black rounded-sm px-2 py-1.5 text-xs bg-white"
            >
              <option value="" disabled>Chọn profile...</option>
              <option
                v-for="p in fbStore.profiles"
                :key="p.id"
                :value="p.id"
              >
                {{ p.name }}
              </option>
            </select>
          </label>
          <label class="block text-xs font-mono uppercase">
            Số bài (1-50)
            <input
              v-model.number="targetCount"
              type="number"
              min="1"
              max="50"
              class="mt-1 w-full border border-black rounded-sm px-2 py-1.5 text-xs"
            />
          </label>
          <label class="block text-xs font-mono uppercase">
            Delay min (ms)
            <input
              v-model.number="delayMinMs"
              type="number"
              min="300"
              class="mt-1 w-full border border-black rounded-sm px-2 py-1.5 text-xs"
            />
          </label>
          <label class="block text-xs font-mono uppercase">
            Delay max (ms)
            <input
              v-model.number="delayMaxMs"
              type="number"
              min="500"
              class="mt-1 w-full border border-black rounded-sm px-2 py-1.5 text-xs"
            />
          </label>
        </div>

        <div class="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            class="px-3 py-1.5 rounded-sm border border-black bg-black text-white font-mono text-xs uppercase disabled:opacity-40"
            :disabled="!isIdle || !selectedProfileId"
            @click="handleStart"
          >
            Bắt đầu chạy
          </button>
          <button
            v-if="isPaused"
            type="button"
            class="px-3 py-1.5 rounded-sm border border-black bg-white text-black font-mono text-xs uppercase hover:bg-neutral-100"
            @click="commentStore.resumeRun()"
          >
            Tiếp tục
          </button>
          <button
            type="button"
            class="px-3 py-1.5 rounded-sm border border-black bg-white text-black font-mono text-xs uppercase disabled:opacity-40 hover:bg-neutral-100"
            :disabled="isIdle"
            @click="commentStore.stopRun()"
          >
            Dừng
          </button>
        </div>
      </section>

      <!-- Social360 Auth -->
      <section class="bg-white border border-black rounded-sm p-4 space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="font-mono text-xs uppercase font-semibold text-black">
            Kết nối Social360
          </h2>
          <span class="font-mono text-xs uppercase text-black">
            {{
              commentStore.s360Status?.logged_in
                ? `Connected (uid ${commentStore.s360Status.uid})`
                : "Chưa đăng nhập"
            }}
          </span>
        </div>

        <div v-if="!commentStore.s360Status?.logged_in" class="grid grid-cols-2 gap-2">
          <input
            v-model="s360Url"
            placeholder="https://social360.sge.vn"
            class="col-span-2 border border-black rounded-sm px-2 py-1.5 text-xs"
          />
          <input
            v-model="s360Db"
            placeholder="Database"
            class="border border-black rounded-sm px-2 py-1.5 text-xs"
          />
          <input
            v-model="s360Login"
            placeholder="Tài khoản"
            class="border border-black rounded-sm px-2 py-1.5 text-xs"
          />
          <input
            v-model="s360Password"
            type="password"
            placeholder="Mật khẩu"
            class="col-span-2 border border-black rounded-sm px-2 py-1.5 text-xs"
          />
          <button
            type="button"
            class="col-span-2 px-3 py-1.5 rounded-sm border border-black bg-black text-white font-mono text-xs uppercase"
            @click="handleS360Login"
          >
            Đăng nhập Social360
          </button>
        </div>
        <div v-else>
          <button
            type="button"
            class="px-3 py-1.5 rounded-sm border border-black bg-white text-black font-mono text-xs uppercase hover:bg-neutral-100"
            @click="commentStore.logoutS360()"
          >
            Đăng xuất Social360
          </button>
        </div>
      </section>
    </div>

    <!-- Pending Review -->
    <section
      v-if="commentStore.pending.length > 0"
      class="bg-white border border-black rounded-sm p-4 space-y-2"
    >
      <h2 class="font-mono text-xs uppercase font-semibold text-black">
        Cần kiểm tra ({{ commentStore.pending.length }})
      </h2>
      <div
        v-for="item in commentStore.pending"
        :key="item.task_id"
        class="border border-black rounded-sm p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
      >
        <div class="min-w-0">
          <div class="font-semibold text-black">
            #{{ item.task_id }} — {{ item.name }}
            <span class="font-mono uppercase ml-1">[{{ item.stage }}]</span>
          </div>
          <div v-if="item.last_error" class="text-neutral-700 font-mono mt-0.5">
            {{ item.last_error }}
          </div>
        </div>
        <div class="flex gap-2">
          <button
            v-if="item.comment_url"
            type="button"
            class="px-2.5 py-1 rounded-sm border border-black bg-black text-white font-mono text-xs uppercase"
            @click="commentStore.resumePending(item.task_id)"
          >
            Nộp tiếp
          </button>
          <button
            type="button"
            class="px-2.5 py-1 rounded-sm border border-black bg-white text-black font-mono text-xs uppercase hover:bg-neutral-100"
            @click="commentStore.clearPending(item.task_id)"
          >
            Xác nhận chưa đăng
          </button>
        </div>
      </div>
    </section>

    <!-- Open Tasks -->
    <section class="bg-white border border-black rounded-sm p-4 space-y-2">
      <h2 class="font-mono text-xs uppercase font-semibold text-black">
        Task COMMENT từ SGT ({{ commentStore.tasks.length }})
      </h2>
      <div v-if="commentStore.tasks.length === 0" class="text-xs text-neutral-600">
        Chưa có task nào (hoặc chưa đăng nhập SGT).
      </div>
      <div v-else class="overflow-x-auto">
        <table class="w-full text-xs border-collapse">
          <thead>
            <tr class="border-b border-black text-left font-mono uppercase">
              <th class="py-1.5 pr-2">ID</th>
              <th class="py-1.5 pr-2">Task</th>
              <th class="py-1.5 pr-2">Project</th>
              <th class="py-1.5 pr-2">Rolls</th>
              <th class="py-1.5">Trạng thái</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="t in commentStore.tasks"
              :key="t.id"
              class="border-b border-neutral-200"
            >
              <td class="py-1.5 pr-2 font-mono">{{ t.id }}</td>
              <td class="py-1.5 pr-2">{{ t.name }}</td>
              <td class="py-1.5 pr-2">{{ t.project }}</td>
              <td class="py-1.5 pr-2 font-mono">{{ t.rolls }}/{{ t.max_rolls }}</td>
              <td class="py-1.5 font-mono uppercase">
                {{ t.completed ? "done" : "open" }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- Logs & History -->
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <section class="bg-white border border-black rounded-sm p-4 space-y-2">
        <h2 class="font-mono text-xs uppercase font-semibold text-black">
          Log realtime
        </h2>
        <div class="max-h-60 overflow-y-auto space-y-1 font-mono text-[11px]">
          <div v-if="commentStore.logs.length === 0" class="text-neutral-500">
            Chưa có log.
          </div>
          <div v-for="(entry, idx) in commentStore.logs" :key="idx">
            [{{ entry.level }}] {{ entry.message }}
          </div>
        </div>
      </section>

      <section class="bg-white border border-black rounded-sm p-4 space-y-2">
        <h2 class="font-mono text-xs uppercase font-semibold text-black">
          Lịch sử chạy ({{ commentStore.history.length }})
        </h2>
        <div class="max-h-60 overflow-y-auto space-y-1.5 text-xs">
          <div v-if="commentStore.history.length === 0" class="text-neutral-500">
            Chưa có lịch sử.
          </div>
          <div
            v-for="h in commentStore.history"
            :key="h.run_id"
            class="border border-neutral-300 rounded-sm p-2 font-mono text-[11px]"
          >
            {{ h.run_id }} — ok: {{ h.succeeded }}, fail: {{ h.failed }}, skip:
            {{ h.skipped }}, reroll: {{ h.rerolled }}
          </div>
        </div>
      </section>
    </div>
  </div>
</template>
