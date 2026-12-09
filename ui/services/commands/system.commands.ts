import { commands } from '@/services/bindings.generated';
import { isTauriRuntime, unwrapSpectaResult } from '@/services/plugins/tauri';
import type { RecentLogs } from '@/types/models';
import { mockCommands } from './mock';

export async function getRecentLogs(maxLines = 120): Promise<RecentLogs> {
  if (!isTauriRuntime()) {
    return mockCommands.getRecentLogs(maxLines);
  }
  return unwrapSpectaResult(await commands.getRecentLogs(maxLines));
}

export async function openLogsFolder(): Promise<void> {
  if (!isTauriRuntime()) {
    mockCommands.openLogsFolder();
    return;
  }
  unwrapSpectaResult(await commands.openLogsFolder());
}

export async function quitApp(): Promise<void> {
  if (!isTauriRuntime()) {
    mockCommands.quitApp();
    return;
  }
  unwrapSpectaResult(await commands.quitApp());
}
