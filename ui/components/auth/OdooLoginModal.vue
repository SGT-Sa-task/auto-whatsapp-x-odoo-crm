<script setup lang="ts">
import { OdooLoginPayload } from "@/types/odoo.types";
import { ref } from "vue";
import AppAlert from "../common/AppAlert.vue";
import AppButton from "../common/AppButton.vue";
import AppModal from "../common/AppModal.vue";

interface Props {
  open: boolean;
  email?: string;
  // password?: string;
  isSubmitting?: boolean;
  errorMessage?: string;
}

const props = defineProps<Props>();
const emit = defineEmits<{
  submit: [data: OdooLoginPayload];
}>();

const emailRef = ref<string>(props.email || "");
const passwordRef = ref<string>("Qf8d1kBANxRJUIdn");
</script>

<template>
  <AppModal title="Đăng nhập Odoo" :open="open" @close="emit('close')">
    <form
      @submit.prevent="
        emit('submit', { login: emailRef, password: passwordRef })
      "
    >
      <label for="email">Email</label>
      <input
        class="border-2"
        type="text"
        v-model="emailRef"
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
        :value="passwordRef"
        @input="passwordRef = ($event.target as HTMLInputElement).value"
      />
      <br />
      <AppButton type="submit" :disabled="isSubmitting">
        {{ isSubmitting ? "Đang đăng nhập..." : "Đăng nhập" }}
      </AppButton>
    </form>
    <AppAlert :message="errorMessage" variant="error" />
  </AppModal>
</template>
