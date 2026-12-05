import type { AppError } from '@/types/ipc.types';

function isAppError(err: unknown): err is AppError {
  return (
    typeof err === 'object' &&
    err !== null &&
    'kind' in err &&
    'message' in err &&
    typeof (err as { kind: unknown }).kind === 'string'
  );
}

/**
 * Formats an error thrown by Tauri `invoke()` (including serialized `AppError` enums)
 * or standard JS `Error` objects into a readable string for the UI.
 */
export function formatIpcError(err: unknown): string {
  if (typeof err === 'string') {
    return err;
  }

  if (isAppError(err)) {
    if (err.kind === 'Api' && typeof err.message === 'object' && err.message !== null) {
      return `Evolution API HTTP ${err.message.status}: ${err.message.message}`;
    }
    if (typeof err.message === 'string') {
      return err.message;
    }
  }

  if (err instanceof Error) {
    return err.message;
  }

  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

export function formatLatency(latencyMs: number | null | undefined): string {
  return typeof latencyMs === 'number' ? `${latencyMs} ms` : '--';
}

export function formatServerVersion(version: string | null | undefined): string {
  return version ? `v${version}` : '--';
}
