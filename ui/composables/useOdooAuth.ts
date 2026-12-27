import {
  authLoginCmd,
  authLogoutCmd,
  authRestoreSessionCmd,
} from "@/services/commands/odoo.commands";
import { useOdooAuthStore } from "@/stores/odoo-auth.store";
import { AppError, AppErrorKind } from "@/types/ipc.types";
import { OdooLoginPayload } from "@/types/odoo.types";
import { formatIpcError } from "@/utils";
import { storeToRefs } from "pinia";
import { ref } from "vue";
function checkErrorType<K extends AppErrorKind>(
  err: unknown,
  kind: K,
): err is Extract<AppError, { kind: K }> {
  return (
    typeof err === "object" &&
    err !== null &&
    "kind" in err &&
    (err as { kind: unknown }).kind === kind
  );
}
export function useOdooAuth() {
  const authStore = useOdooAuthStore();
  const {} = storeToRefs(authStore);

  const isSubmitting = ref<boolean>(false);
  const errorMessage = ref<string>("");

  async function restoreSession() {
    authStore.setChecking();
    try {
      let result = await authRestoreSessionCmd();
      if (result) {
        authStore.setAuthenticated(result);
      } else {
        authStore.setUnAuthenticated();
      }
    } catch (err) {
      if (checkErrorType(err, "Network")) authStore.setNetworkError();
      else authStore.setUnAuthenticated();
      errorMessage.value = formatIpcError(err);
    }
  }

  async function login(payload: OdooLoginPayload) {
    isSubmitting.value = true;
    errorMessage.value = "";
    try {
      let result = await authLoginCmd(payload);
      authStore.setAuthenticated(result);
    } catch (err) {
      errorMessage.value = formatIpcError(err);
      authStore.setUnAuthenticated();
    } finally {
      isSubmitting.value = false;
    }
  }

  async function logout() {
    errorMessage.value = "";
    try {
      await authLogoutCmd();
    } catch (err) {
      errorMessage.value = formatIpcError(err);
    } finally {
      authStore.setUnAuthenticated();
    }
  }

  return {
    login,
    logout,
    restoreSession,
    isSubmitting,
    errorMessage,
  };
}
