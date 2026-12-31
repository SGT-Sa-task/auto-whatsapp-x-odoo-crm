import { AuthStatus, AuthUserInfo } from "@/types/odoo.types";
import { defineStore } from "pinia";
import { computed, ref } from "vue";

export const useOdooAuthStore = defineStore("odoo_auth", () => {
  const user = ref<AuthUserInfo | null>(null);
  const authStatus = ref<AuthStatus>("checking");
  const isAuthenticated = computed(
    () => authStatus.value === "authenticated" && user !== null,
  );
  // const isAuthenticated = ref(true);

  function setAuthenticated(userInfo: AuthUserInfo) {
    user.value = userInfo;
    authStatus.value = "authenticated";
  }

  function setUnauthenticated() {
    authStatus.value = "unauthenticated";
    user.value = null;
  }
  function setNetworkError() {
    authStatus.value = "network_error";
    user.value = null;
  }

  function setChecking() {
    authStatus.value = "checking";
    user.value = null;
  }

  return {
    user,
    authStatus,
    isAuthenticated,
    setAuthenticated,
    setUnAuthenticated: setUnauthenticated,
    setNetworkError,
    setChecking,
  };
});
