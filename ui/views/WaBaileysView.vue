<script setup lang="ts">
import { computed, onMounted } from "vue";
import AppAlert from "@/components/common/AppAlert.vue";
import AppButton from "@/components/common/AppButton.vue";
import AppCard from "@/components/common/AppCard.vue";
import { useWaBaileysStore } from "@/stores/wa-baileys.store";

const store = useWaBaileysStore();

const isActive = computed(() => store.activeAccountId !== null);

const statusBadgeClass = computed(() => {
  switch (store.status) {
    case "open":
      return "bg-black text-white border-black";
    case "connecting":
      return "bg-neutral-200 text-black border-black";
    case "close":
      return "bg-white text-black border-black";
    default:
      return "bg-neutral-100 text-neutral-700 border-black";
  }
});

function formatTimestamp(unixSeconds: number): string {
  if (!Number.isFinite(unixSeconds) || unixSeconds <= 0) {
    return "--:--:--";
  }
  return new Date(unixSeconds * 1000).toLocaleString("vi-VN", {
    hour12: false,
  });
}

onMounted(async () => {
  await store.initEventListener();
  await store.refreshStatus();
});
</script>

<template>
  <div class="flex flex-col gap-4">
    <!-- Header -->
    <div
      class="bg-white border-2 border-black rounded-sm shadow-[2px_2px_0px_0px_#000] p-4 flex flex-wrap items-center justify-between gap-4"
    >
      <div>
        <div class="flex flex-wrap items-center gap-2">
          <h1 class="text-lg font-bold tracking-tight text-black m-0">
            WA Baileys Listener
          </h1>
          <span
            class="px-2 py-0.5 border border-black bg-neutral-100 font-mono text-xs uppercase text-black"
          >
            [READ-ONLY]
          </span>
          <span
            class="px-2 py-0.5 border border-black bg-white font-mono text-xs uppercase text-neutral-700"
          >
            [SINGLE ACCOUNT]
          </span>
        </div>
        <p class="mt-1 text-xs text-neutral-600 m-0">
          Lắng nghe tin nhắn đến từ WhatsApp qua sidecar
          <code>wa-baileys</code>. Không gửi tin nhắn và không tạo/quản lý nhóm.
        </p>
      </div>

      <span
        :class="[
          'px-2.5 py-1 border font-mono text-xs uppercase font-semibold',
          statusBadgeClass,
        ]"
      >
        {{ store.status }}
      </span>
    </div>

    <AppAlert
      v-if="store.errorMessage"
      :message="store.errorMessage"
      variant="error"
    />
    <AppAlert
      v-if="store.infoMessage"
      :message="store.infoMessage"
      variant="info"
    />

    <!-- Connection & QR -->
    <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <AppCard title="1. Kết nối tài khoản (Tối đa 1)" class="lg:col-span-2">
        <div class="flex flex-col gap-4">
          <label
            class="flex flex-col gap-1 font-mono text-xs uppercase text-neutral-600"
          >
            <span>Account ID (chỉ dùng chữ, số, '-' hoặc '_')</span>
            <input
              v-model="store.accountId"
              type="text"
              :disabled="isActive || store.isBusy"
              placeholder="default"
              class="bg-white border border-black rounded-sm px-3 py-2 text-sm font-mono text-black focus:outline-none focus:ring-1 focus:ring-black disabled:bg-neutral-100 disabled:text-neutral-500"
            />
          </label>

          <div
            class="grid grid-cols-1 sm:grid-cols-3 gap-3 border border-black bg-neutral-50 p-3"
          >
            <div>
              <div class="font-mono text-xs uppercase text-neutral-500">
                Active Account
              </div>
              <div class="font-mono text-sm font-semibold text-black mt-0.5">
                {{ store.activeAccountId ?? "—" }}
              </div>
            </div>
            <div>
              <div class="font-mono text-xs uppercase text-neutral-500">
                Số điện thoại
              </div>
              <div class="font-mono text-sm font-semibold text-black mt-0.5">
                {{ store.phone ?? "—" }}
              </div>
            </div>
            <div>
              <div class="font-mono text-xs uppercase text-neutral-500">
                Lý do ngắt gần nhất
              </div>
              <div class="font-mono text-sm text-black mt-0.5">
                {{ store.disconnectReason ?? "—" }}
              </div>
            </div>
          </div>

          <div class="flex flex-wrap gap-2">
            <AppButton
              variant="primary"
              :loading="store.isBusy"
              @click="store.connect()"
            >
              Kết nối (QR)
            </AppButton>
            <AppButton
              variant="secondary"
              :disabled="store.isBusy"
              @click="store.refreshStatus()"
            >
              Làm mới trạng thái
            </AppButton>
            <AppButton
              variant="secondary"
              :disabled="!isActive || store.isBusy"
              @click="store.closeSession()"
            >
              Ngắt (giữ phiên)
            </AppButton>
            <AppButton
              variant="danger"
              :disabled="!isActive || store.isBusy"
              @click="store.logoutSession()"
            >
              Đăng xuất (xóa phiên)
            </AppButton>
          </div>

          <p class="text-xs text-neutral-600 m-0 font-mono">
            Phiên đăng nhập lưu cục bộ tại:
            <code>%LOCALAPPDATA%\AutoWhatsApp\wa-baileys\&lt;accountId&gt;\</code>
            <span v-if="store.savedAccountId" class="block mt-1 text-black">
              Phiên đã lưu trên máy: <strong>{{ store.savedAccountId }}</strong>
            </span>
          </p>
        </div>
      </AppCard>

      <AppCard title="2. Mã QR đăng nhập">
        <div class="flex flex-col items-center justify-center gap-3 min-h-[240px]">
          <img
            v-if="store.qrDataUrl && store.status !== 'open'"
            :src="store.qrDataUrl"
            alt="WhatsApp Baileys QR Code"
            class="w-[220px] h-[220px] border-2 border-black bg-white p-1"
          />
          <div
            v-else
            class="w-[220px] h-[220px] bg-neutral-100 border border-black flex items-center justify-center p-4 text-center font-mono text-xs uppercase text-neutral-500"
          >
            <span v-if="store.status === 'open'">[ĐÃ KẾT NỐI]</span>
            <span v-else-if="store.status === 'connecting'">
              [ĐANG CHỜ MÃ QR]
            </span>
            <span v-else>[CHƯA KẾT NỐI]</span>
          </div>
          <p class="text-xs text-neutral-600 text-center m-0">
            Mở WhatsApp trên điện thoại → Thiết bị đã liên kết → Quét mã QR.
          </p>
        </div>
      </AppCard>
    </div>

    <!-- Incoming Messages Feed -->
    <AppCard title="3. Tin nhắn đến (Realtime Read-Only Feed)">
      <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
        <span class="font-mono text-xs uppercase text-neutral-600">
          Hiển thị {{ store.messages.length }} tin gần nhất (tối đa 200)
        </span>
        <AppButton
          variant="ghost"
          :disabled="store.messages.length === 0"
          @click="store.clearMessages()"
        >
          Xóa danh sách trên UI
        </AppButton>
      </div>

      <div
        v-if="store.messages.length === 0"
        class="bg-neutral-50 border border-black p-6 text-center font-mono text-xs uppercase text-neutral-500"
      >
        [CHƯA CÓ TIN NHẮN ĐẾN]
      </div>

      <ul
        v-else
        class="m-0 p-0 list-none border border-black divide-y divide-black max-h-[360px] overflow-y-auto"
      >
        <li
          v-for="msg in store.messages"
          :key="`${msg.id}-${msg.timestamp}`"
          class="p-3 bg-white hover:bg-neutral-50 transition-colors duration-150"
        >
          <div class="flex flex-wrap items-center justify-between gap-2 mb-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-mono text-xs font-semibold text-black">
                {{ msg.phone || msg.from }}
              </span>
              <span
                v-if="msg.pushName"
                class="text-xs text-neutral-600"
              >
                ({{ msg.pushName }})
              </span>
              <span
                v-if="msg.isGroup"
                class="px-1.5 py-0.5 border border-black bg-neutral-100 font-mono text-[10px] uppercase text-black"
              >
                GROUP
              </span>
              <span
                v-if="msg.fromMe"
                class="px-1.5 py-0.5 border border-black bg-black font-mono text-[10px] uppercase text-white"
              >
                FROM ME
              </span>
            </div>
            <span class="font-mono text-xs text-neutral-500">
              {{ formatTimestamp(msg.timestamp) }}
            </span>
          </div>
          <p class="text-sm text-black m-0 whitespace-pre-wrap break-words">
            {{ msg.text }}
          </p>
        </li>
      </ul>
    </AppCard>

    <!-- Event Log -->
    <AppCard title="4. Log sự kiện wa-baileys">
      <div class="flex items-center justify-between gap-2 mb-2">
        <span class="font-mono text-xs uppercase text-neutral-600">
          {{ store.logs.length }} dòng log gần nhất
        </span>
        <AppButton
          variant="ghost"
          :disabled="store.logs.length === 0"
          @click="store.clearLogs()"
        >
          Xóa log UI
        </AppButton>
      </div>
      <div
        class="bg-neutral-50 border border-black p-3 font-mono text-xs text-black max-h-[180px] overflow-y-auto whitespace-pre-wrap"
      >
        <template v-if="store.logs.length === 0">
          [Chưa có sự kiện nào]
        </template>
        <template v-else>{{ store.logs.join("\n") }}</template>
      </div>
    </AppCard>
  </div>
</template>
