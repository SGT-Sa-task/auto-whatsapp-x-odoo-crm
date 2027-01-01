import { defineStore } from "pinia";
import { ref } from "vue";
import { sgtCommentCommands } from "@/services/commands/sgt-comment.commands";
import type {
  PendingCommentTask,
  RunHistoryEntry,
  RunSnapshot,
  S360StatusDto,
  SgtCommentLogEntry,
  SgtCommentRunOptions,
  SgtCommentTask,
} from "@/types/sgt-comment.types";
import type { UnlistenFn } from "@/types/ipc.types";

function extractError(err: unknown): string {
  if (typeof err === "string") return err;
  if (err && typeof err === "object" && "message" in err) {
    const m = (err as { message: unknown }).message;
    if (typeof m === "string") return m;
    if (m && typeof m === "object" && "message" in m) {
      return String((m as { message: unknown }).message);
    }
  }
  return String(err);
}

export const useSgtCommentStore = defineStore("sgt-comment", () => {
  const snapshot = ref<RunSnapshot>({
    state: "idle",
    run_id: null,
    profile_id: null,
    current_task_id: null,
    done: 0,
    total: 0,
    pause_reason: null,
  });
  const tasks = ref<SgtCommentTask[]>([]);
  const pending = ref<PendingCommentTask[]>([]);
  const history = ref<RunHistoryEntry[]>([]);
  const logs = ref<SgtCommentLogEntry[]>([]);
  const s360Status = ref<S360StatusDto | null>(null);
  const loading = ref(false);
  const error = ref<string | null>(null);
  let unlisten: UnlistenFn | null = null;

  async function initListener(): Promise<void> {
    if (unlisten) return;
    unlisten = await sgtCommentCommands.onEvent((event) => {
      if (event.kind === "snapshot") {
        snapshot.value = event.snapshot;
      } else if (event.kind === "log") {
        logs.value.unshift({
          level: event.level,
          tier: event.tier,
          message: event.message,
          task_id: event.task_id,
          timestamp: event.timestamp,
        });
        if (logs.value.length > 200) logs.value.pop();
      } else if (event.kind === "pending_changed") {
        void loadPending();
      } else if (event.kind === "tasks_changed") {
        void loadTasks();
      } else if (event.kind === "history_changed") {
        void loadHistory();
      }
    });
  }

  async function loadSnapshot(): Promise<void> {
    snapshot.value = await sgtCommentCommands.getSnapshot();
  }

  async function loadTasks(): Promise<void> {
    try {
      tasks.value = await sgtCommentCommands.listTasks();
    } catch (err) {
      error.value = extractError(err);
    }
  }

  async function loadPending(): Promise<void> {
    try {
      pending.value = await sgtCommentCommands.listPending();
    } catch (err) {
      error.value = extractError(err);
    }
  }

  async function loadHistory(): Promise<void> {
    try {
      history.value = await sgtCommentCommands.listHistory();
    } catch (err) {
      error.value = extractError(err);
    }
  }

  async function loadS360Status(): Promise<void> {
    try {
      s360Status.value = await sgtCommentCommands.getS360Status();
    } catch (err) {
      error.value = extractError(err);
    }
  }

  async function refreshAll(): Promise<void> {
    loading.value = true;
    error.value = null;
    try {
      await Promise.all([
        loadSnapshot(),
        loadS360Status(),
        loadTasks(),
        loadPending(),
        loadHistory(),
      ]);
    } finally {
      loading.value = false;
    }
  }

  async function startRun(options: SgtCommentRunOptions): Promise<void> {
    error.value = null;
    try {
      snapshot.value = await sgtCommentCommands.startRun(options);
    } catch (err) {
      error.value = extractError(err);
    }
  }

  async function stopRun(): Promise<void> {
    error.value = null;
    try {
      await sgtCommentCommands.stopRun();
    } catch (err) {
      error.value = extractError(err);
    }
  }

  async function resumeRun(): Promise<void> {
    error.value = null;
    try {
      await sgtCommentCommands.resumeRun();
    } catch (err) {
      error.value = extractError(err);
    }
  }

  async function resumePending(taskId: number): Promise<void> {
    error.value = null;
    try {
      await sgtCommentCommands.resumePending(taskId);
      await Promise.all([loadPending(), loadTasks()]);
    } catch (err) {
      error.value = extractError(err);
    }
  }

  async function clearPending(taskId: number): Promise<void> {
    error.value = null;
    try {
      await sgtCommentCommands.clearPending(taskId);
      await loadPending();
    } catch (err) {
      error.value = extractError(err);
    }
  }

  async function loginS360(payload: {
    url: string;
    database: string;
    login: string;
    password: string;
  }): Promise<boolean> {
    error.value = null;
    try {
      s360Status.value = await sgtCommentCommands.loginS360(payload);
      return true;
    } catch (err) {
      error.value = extractError(err);
      return false;
    }
  }

  async function logoutS360(): Promise<void> {
    error.value = null;
    try {
      await sgtCommentCommands.logoutS360();
      await loadS360Status();
    } catch (err) {
      error.value = extractError(err);
    }
  }

  function disposeListener(): void {
    if (unlisten) {
      unlisten();
      unlisten = null;
    }
  }

  return {
    snapshot,
    tasks,
    pending,
    history,
    logs,
    s360Status,
    loading,
    error,
    initListener,
    disposeListener,
    refreshAll,
    loadTasks,
    loadPending,
    loadHistory,
    loadS360Status,
    startRun,
    stopRun,
    resumeRun,
    resumePending,
    clearPending,
    loginS360,
    logoutS360,
  };
});
