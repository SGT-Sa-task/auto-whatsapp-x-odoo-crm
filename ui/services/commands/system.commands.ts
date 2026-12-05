import { invokeCommand, isTauriRuntime } from '@/services/plugins/tauri';
import type { RecentLogs } from '@/types/models';
import { mockCommands } from './mock';

export async function getRecentLogs(maxLines = 120): Promise<RecentLogs> {
  if (!isTauriRuntime()) {
    return mockCommands.getRecentLogs(maxLines);
  }
  return invokeCommand('get_recent_logs', { maxLines });
}

export async function openLogsFolder(): Promise<void> {
  if (!isTauriRuntime()) {
    mockCommands.openLogsFolder();
    return;
  }
  return invokeCommand('open_logs_folder');
}

export async function quitApp(): Promise<void> {
  if (!isTauriRuntime()) {
    mockCommands.quitApp();
    return;
  }
  return invokeCommand('quit_app');
}
