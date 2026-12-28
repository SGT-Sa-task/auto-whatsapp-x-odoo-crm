import { AuthUserInfo, OdooLoginPayload } from "@/types/odoo.types";
import { invokeCommand, isTauriRuntime } from "../plugins";
import { mockCommands } from "./mock";

// export interface OdooLoginPayload {
//   email: string;
//   apiKeyOrPassword: string;
// }

// export async function odooLogin(credential: OdooLoginPayload) {
//   console.log(credential.email);
// }

export async function authRestoreSessionCmd(): Promise<AuthUserInfo | null> {
  if (!isTauriRuntime()) {
    return mockCommands.authRestoreSession();
  }
  return invokeCommand("auth_restore_session");
}

export async function authLoginCmd(
  payload: OdooLoginPayload,
): Promise<AuthUserInfo> {
  if (!isTauriRuntime()) {
    return mockCommands.authLogin(payload);
  }
  return invokeCommand("auth_login", { payload });
}

export async function authLogoutCmd(): Promise<void> {
  if (!isTauriRuntime()) {
    return mockCommands.authLogout();
  }
  return invokeCommand("auth_logout");
}
