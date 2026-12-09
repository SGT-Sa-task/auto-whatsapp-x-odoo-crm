<script setup lang="ts">
import { testOdooConnection } from "@/services/commands/crm.commands.ts";
import { OdooLoginPayload } from "@/services/commands/odoo.commands.ts";
import { useCrmStore } from "@/stores/crm.store.ts";
import { AppError } from "@/types/ipc.types.ts";
import { ref } from "vue";
import AppAlert from "../common/AppAlert.vue";
import AppButton from "../common/AppButton.vue";
import AppModal from "../common/AppModal.vue";

interface Props {
  open: boolean;
  // email?: string;
  // apiKeyOrPassWord?: string;
}

const props = defineProps<Props>();
const emit = defineEmits<{
  close: [];
  submit: [data: { email: string; apiKeyOrPassword: string }];
}>();

// const email = ref<string>(props.email || "");
// const apiKeyOrPassword = ref<string>(props.apiKeyOrPassWord || "");
const email = ref<string>("");
const apiKeyOrPassword = ref<string>("");
const statusMessage = ref<string>("");
const isSuccess = ref<boolean>(false);

const crmStore = useCrmStore();
const isAppError = (err: any) =>
  typeof err === "object" && err !== null && "kind" in err;
async function login(credential: OdooLoginPayload) {
  try {
    // const res = await odooLogin(credential);
    const odooConfig = crmStore.odooConfig;
    const res = await testOdooConnection({
      apiKey: credential.apiKeyOrPassword,
      database: odooConfig.database,
      username: credential.email,
      url: odooConfig.url,
    });
    if (res.ok) {
      isSuccess.value = true;
      statusMessage.value = "Đăng nhập thành công";
    }
  } catch (error) {
    if (isAppError(error)) {
      console.log("Thuộc app error");
    }
    console.table(error);
    const t = error as AppError;
    t.message;
  }
}
</script>

<template>
  <AppModal title="Đăng nhập Odoo" :open="open" @close="emit('close')">
    <form @submit.prevent="login({ email, apiKeyOrPassword })">
      <label for="email">Email</label>
      <input
        class="border-2"
        type="text"
        v-model="email"
        id="email"
        name="email"
        autocomplete="true"
      />
      <div></div>
      <label for="api_key_or_password">Api key/Mật khẩu</label>
      <input
        class="border-2"
        type="text"
        id="api_key_or_password"
        name="api_key_or_password"
        :value="apiKeyOrPassword"
        @input="apiKeyOrPassword = ($event.target as HTMLInputElement).value"
      />
      <AppButton
        variant="primary"
        @click="console.log(`email: ${email}, password: ${apiKeyOrPassword}`)"
      >
        Hiển thị dữ liệu
      </AppButton>
      <AppButton type="submit"> Đăng nhập </AppButton>
    </form>
    <AppAlert
      :message="statusMessage"
      :variant="isSuccess ? 'success' : 'error'"
    ></AppAlert>
  </AppModal>
</template>
