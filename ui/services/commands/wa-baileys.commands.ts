import {
  invokeCommand,
  isTauriRuntime,
  listenEvent,
} from "@/services/plugins/tauri";
import type { UnlistenFn } from "@/types/ipc.types";
import type {
  WaBaileysEvent,
  WaBaileysLogoutResultDto,
  WaBaileysStatusDto,
} from "@/types/wa-baileys.types";
import { mockCommands } from "./mock";

export async function waBaileysListenEvents(
  handler: (event: WaBaileysEvent) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) {
    return mockCommands.waBaileysSubscribe(handler);
  }
  return listenEvent("wa-baileys://event", handler);
}

export async function waBaileysConnect(accountId: string): Promise<void> {
  if (!isTauriRuntime()) {
    mockCommands.waBaileysConnect(accountId);
    return;
  }
  return invokeCommand("wa_baileys_connect", { accountId });
}

export async function waBaileysStatus(): Promise<WaBaileysStatusDto> {
  if (!isTauriRuntime()) {
    return mockCommands.waBaileysStatus();
  }
  return invokeCommand("wa_baileys_status");
}

export async function waBaileysLogout(): Promise<WaBaileysLogoutResultDto> {
  if (!isTauriRuntime()) {
    return mockCommands.waBaileysLogout();
  }
  return invokeCommand("wa_baileys_logout");
}

export async function waBaileysClose(): Promise<void> {
  if (!isTauriRuntime()) {
    mockCommands.waBaileysClose();
    return;
  }
  return invokeCommand("wa_baileys_close");
}
