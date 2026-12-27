<script setup lang="ts">
import OdooLoginModal from "@/components/auth/OdooLoginModal.vue";
import AppAlert from "@/components/common/AppAlert.vue";
import AppButton from "@/components/common/AppButton.vue";
import { useOdooAuth } from "@/composables/useOdooAuth";
import { useOdooAuthStore } from "@/stores/odoo-auth.store";
import { storeToRefs } from "pinia";

const { login, restoreSession, isSubmitting, errorMessage } = useOdooAuth();
const { authStatus } = storeToRefs(useOdooAuthStore());
</script>

<template>
  <div class="min-h-screen flex items-center justify-center p-4 bg-neutral-50">
    <div
      class="w-full max-w-md bg-white border-2 border-black rounded-sm shadow-[2px_2px_0px_0px_#000] p-6 space-y-5"
    >
      <OdooLoginModal
        v-show="authStatus !== 'network_error'"
        :open="true"
        :isSubmitting="isSubmitting"
        :errorMessage="errorMessage"
        @submit="login"
      />
      <AppButton
        :disabled="isSubmitting"
        @click="restoreSession"
        variant="secondary"
      >
        {{ isSubmitting ? "Đang xử lý..." : "Thử lại" }}
      </AppButton>
      <AppAlert
        v-if="authStatus === 'network_error'"
        :message="errorMessage"
        variant="info"
      />
    </div>
  </div>
</template>
