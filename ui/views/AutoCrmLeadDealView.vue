<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import AppAlert from "@/components/common/AppAlert.vue";
import AppButton from "@/components/common/AppButton.vue";
import AppCard from "@/components/common/AppCard.vue";
import {
  autoCrmWaOpenLogin,
  autoCrmWaSendText,
} from "@/services/commands/auto-crm-deal.commands";
import { useAutoCrmDealStore } from "@/stores/auto-crm-deal.store";
import { useChromeProfilesStore } from "@/stores/chrome-profiles.store";

const dealStore = useAutoCrmDealStore();
const chromeStore = useChromeProfilesStore();

const isOpeningLogin = ref(false);
const isSending = ref(false);
const errorMessage = ref<string | null>(null);
const successMessage = ref<string | null>(null);

const selectedDeal = computed(
  () =>
    dealStore.deals.find((d) => d.id === dealStore.selectedDealId) ??
    dealStore.deals[0] ??
    null,
);

const selectedProfile = computed(
  () =>
    chromeStore.profiles.find((p) => p.id === chromeStore.selectedProfileId) ??
    null,
);

function statusBadgeClass(status: string): string {
  switch (status) {
    case "sent":
      return "bg-black text-white border-black";
    case "sending":
      return "bg-neutral-200 text-black border-black";
    case "error":
      return "bg-white text-black border-black";
    default:
      return "bg-neutral-100 text-neutral-700 border-black";
  }
}

function formatError(err: unknown): string {
  if (typeof err === "object" && err !== null && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return String(err);
}

async function handleOpenWaLogin(): Promise<void> {
  errorMessage.value = null;
  successMessage.value = null;
  if (!selectedProfile.value) {
    errorMessage.value =
      "Chưa có Chrome Profile. Hãy tạo profile ở tab Chrome Profiles trước.";
    return;
  }

  isOpeningLogin.value = true;
  try {
    await autoCrmWaOpenLogin(selectedProfile.value.id);
    const msg = `Đã mở WhatsApp Web bằng profile "${selectedProfile.value.name}". Hãy quét QR nếu chưa đăng nhập.`;
    successMessage.value = msg;
    dealStore.addLog("INFO", msg);
  } catch (err) {
    const msg = formatError(err);
    errorMessage.value = msg;
    dealStore.addLog("ERROR", `Mở WhatsApp Web thất bại: ${msg}`);
  } finally {
    isOpeningLogin.value = false;
  }
}

async function handleSendWa(): Promise<void> {
  errorMessage.value = null;
  successMessage.value = null;

  const deal = selectedDeal.value;
  if (!deal) {
    errorMessage.value = "Chưa có deal nào được chọn.";
    return;
  }
  if (!selectedProfile.value) {
    errorMessage.value =
      "Chưa có Chrome Profile. Hãy tạo profile ở tab Chrome Profiles trước.";
    return;
  }
  const text = dealStore.messageText.trim();
  if (!text) {
    errorMessage.value = "Nội dung tin nhắn không được để trống.";
    return;
  }

  isSending.value = true;
  deal.waStatus = "sending";
  deal.lastError = null;
  dealStore.addLog(
    "INFO",
    `Đang gửi WhatsApp tới ${deal.phone} (profile: ${selectedProfile.value.name})...`,
  );

  try {
    const res = await autoCrmWaSendText({
      profileId: selectedProfile.value.id,
      phone: deal.phone,
      text,
    });

    deal.lastNormalizedPhone = res.normalizedPhone;
    if (res.status === "sent") {
      deal.waStatus = "sent";
      deal.lastSentAt = new Date().toLocaleTimeString();
      const msg = `Đã gửi thành công tới ${res.normalizedPhone ?? deal.phone}.`;
      successMessage.value = msg;
      dealStore.addLog("INFO", msg);
    } else {
      deal.waStatus = "error";
      deal.lastError = res.error ?? res.errorCode ?? "Gửi thất bại";
      errorMessage.value = deal.lastError;
      dealStore.addLog(
        "ERROR",
        `[${res.errorCode ?? "error"}] ${deal.lastError}`,
      );
    }
  } catch (err) {
    const msg = formatError(err);
    deal.waStatus = "error";
    deal.lastError = msg;
    errorMessage.value = msg;
    dealStore.addLog("ERROR", msg);
  } finally {
    isSending.value = false;
  }
}

onMounted(async () => {
  await chromeStore.initEventListener();
  await chromeStore.loadProfiles();
});
</script>

<template>
  <div class="flex flex-col gap-4">
    <!-- Header -->
    <div
      class="bg-white border-2 border-black rounded-sm shadow-[2px_2px_0px_0px_#000] p-4 flex flex-wrap items-center justify-between gap-4"
    >
      <div>
        <div class="flex items-center gap-2">
          <h1 class="text-lg font-bold tracking-tight text-black m-0">
            Auto CRM Lead Deal
          </h1>
          <span
            class="px-2 py-0.5 border border-black bg-neutral-100 font-mono text-xs uppercase text-black"
          >
            [PHASE 1: WHATSAPP PLAYWRIGHT]
          </span>
        </div>
        <p class="mt-1 text-xs text-neutral-600 m-0">
          Gửi tin nhắn WhatsApp text thuần qua Chrome Playwright sidecar trên
          mock <code>crm.lead</code> (<code>0896915391</code>). Odoo sync để
          Phase 2.
        </p>
      </div>

      <AppButton variant="secondary" @click="dealStore.resetMockDeal()">
        Reset Mock Deal
      </AppButton>
    </div>

    <AppAlert v-if="errorMessage" :message="errorMessage" variant="error" />
    <AppAlert
      v-if="successMessage"
      :message="successMessage"
      variant="success"
    />

    <!-- Chrome Profile Selector -->
    <AppCard title="1. Phiên Chrome Playwright (WhatsApp Web)">
      <div class="flex flex-wrap items-end gap-4">
        <label
          class="flex-1 min-w-[240px] flex flex-col gap-1 font-mono text-xs uppercase text-neutral-600"
        >
          <span>Chrome Profile dùng chung</span>
          <select
            v-model="chromeStore.selectedProfileId"
            class="bg-white border border-black rounded-sm px-3 py-2 text-sm font-sans text-black focus:outline-none focus:ring-1 focus:ring-black"
          >
            <option v-if="chromeStore.profiles.length === 0" value="">
              -- Chưa có profile (tạo tại Chrome Profiles) --
            </option>
            <option
              v-for="profile in chromeStore.profiles"
              :key="profile.id"
              :value="profile.id"
            >
              {{ profile.name }} ({{ profile.status }})
            </option>
          </select>
        </label>

        <div class="flex flex-wrap gap-2">
          <AppButton
            variant="secondary"
            :loading="chromeStore.loading"
            @click="chromeStore.loadProfiles()"
          >
            Tải lại Profiles
          </AppButton>
          <AppButton
            variant="primary"
            :loading="isOpeningLogin"
            :disabled="!selectedProfile"
            @click="handleOpenWaLogin()"
          >
            Mở WhatsApp Web (QR)
          </AppButton>
        </div>
      </div>

      <p
        v-if="chromeStore.profiles.length === 0"
        class="mt-3 text-xs text-neutral-600 m-0"
      >
        Chưa có profile nào. Vào tab
        <RouterLink
          to="/chrome-profiles"
          class="underline text-black font-medium"
        >
          Chrome Profiles
        </RouterLink>
        để tạo một profile trước khi đăng nhập WhatsApp Web.
      </p>
    </AppCard>

    <!-- Mock crm.lead Table -->
    <AppCard title="2. Danh sách Deal (Mock crm.lead)">
      <div class="overflow-x-auto">
        <table class="w-full border-collapse text-left text-sm">
          <thead>
            <tr
              class="border-b border-black font-mono text-xs uppercase text-neutral-600"
            >
              <th class="py-2 pr-4">Deal</th>
              <th class="py-2 pr-4">Khách hàng</th>
              <th class="py-2 pr-4">SĐT</th>
              <th class="py-2 pr-4">Stage</th>
              <th class="py-2 pr-4">Trạng thái WA</th>
              <th class="py-2">Cập nhật</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-black">
            <tr
              v-for="deal in dealStore.deals"
              :key="deal.id"
              class="hover:bg-neutral-100 cursor-pointer transition-colors duration-150"
              @click="dealStore.selectedDealId = deal.id"
            >
              <td class="py-3 pr-4 font-medium text-black">
                {{ deal.name }}
                <span
                  v-if="deal.isMock"
                  class="ml-2 px-1.5 py-0.5 border border-black bg-neutral-100 font-mono text-[10px] uppercase"
                >
                  [MOCK]
                </span>
              </td>
              <td class="py-3 pr-4 text-neutral-800">{{ deal.partnerName }}</td>
              <td class="py-3 pr-4 font-mono text-xs text-black">
                {{ deal.phone }}
                <span
                  v-if="deal.lastNormalizedPhone"
                  class="block text-neutral-500"
                >
                  → {{ deal.lastNormalizedPhone }}
                </span>
              </td>
              <td class="py-3 pr-4 text-neutral-700">{{ deal.stageName }}</td>
              <td class="py-3 pr-4">
                <span
                  :class="[
                    'inline-block px-2 py-0.5 border rounded-sm font-mono text-xs uppercase',
                    statusBadgeClass(deal.waStatus),
                  ]"
                >
                  {{ deal.waStatus }}
                </span>
              </td>
              <td class="py-3 font-mono text-xs text-neutral-600">
                <span v-if="deal.lastError" class="text-black">{{
                  deal.lastError
                }}</span>
                <span v-else-if="deal.lastSentAt">
                  Sent {{ deal.lastSentAt }}
                </span>
                <span v-else>--</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </AppCard>

    <!-- Message Composer -->
    <AppCard title="3. Soạn tin nhắn text thuần & Gửi WhatsApp">
      <div class="flex flex-col gap-4">
        <div
          v-if="selectedDeal"
          class="font-mono text-xs text-neutral-600 uppercase"
        >
          Đích gửi:
          <strong class="text-black">{{ selectedDeal.partnerName }}</strong>
          ({{ selectedDeal.phone }})
        </div>

        <label
          class="flex flex-col gap-1 font-mono text-xs uppercase text-neutral-600"
        >
          <span>Nội dung tin nhắn (text thuần)</span>
          <textarea
            v-model="dealStore.messageText"
            rows="4"
            placeholder="Nhập nội dung tin nhắn WhatsApp..."
            class="bg-white border border-black rounded-sm px-3 py-2 text-sm font-sans text-black placeholder:text-neutral-500 focus:outline-none focus:ring-1 focus:ring-black"
          />
        </label>

        <div class="flex justify-end">
          <AppButton
            variant="primary"
            :loading="isSending"
            :disabled="!selectedDeal || !selectedProfile"
            @click="handleSendWa()"
          >
            Gửi WhatsApp
          </AppButton>
        </div>
      </div>
    </AppCard>

    <!-- Activity Logs -->
    <AppCard title="4. Nhật ký chạy gần đây">
      <div
        v-if="dealStore.logs.length === 0"
        class="font-mono text-xs text-neutral-500"
      >
        Chưa có log thao tác nào.
      </div>
      <ul
        v-else
        class="m-0 p-0 list-none divide-y divide-black max-h-[220px] overflow-auto"
      >
        <li
          v-for="item in dealStore.logs"
          :key="item.id"
          class="py-2 font-mono text-xs flex gap-3 items-start"
        >
          <span class="text-neutral-500 shrink-0">{{ item.timestamp }}</span>
          <span class="font-semibold text-black shrink-0"
            >[{{ item.level }}]</span
          >
          <span class="text-black break-words">{{ item.message }}</span>
        </li>
      </ul>
    </AppCard>
  </div>
</template>
