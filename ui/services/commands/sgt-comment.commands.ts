import { invokeCommand, listenEvent } from "@/services/plugins/tauri";
import type { UnlistenFn } from "@/types/ipc.types";
import type {
  PendingCommentTask,
  RunHistoryEntry,
  RunSnapshot,
  S360StatusDto,
  SgtCommentEvent,
  SgtCommentRunOptions,
  SgtCommentTask,
} from "@/types/sgt-comment.types";

export const sgtCommentCommands = {
  getSnapshot: (): Promise<RunSnapshot> =>
    invokeCommand("sgt_comment_get_snapshot"),
  listTasks: (): Promise<SgtCommentTask[]> =>
    invokeCommand("sgt_comment_list_tasks"),
  listPending: (): Promise<PendingCommentTask[]> =>
    invokeCommand("sgt_comment_list_pending"),
  listHistory: (): Promise<RunHistoryEntry[]> =>
    invokeCommand("sgt_comment_list_history"),
  startRun: (options: SgtCommentRunOptions): Promise<RunSnapshot> =>
    invokeCommand("sgt_comment_start_run", { options }),
  stopRun: (): Promise<void> => invokeCommand("sgt_comment_stop_run"),
  resumeRun: (): Promise<void> => invokeCommand("sgt_comment_resume_run"),
  resumePending: (taskId: number): Promise<void> =>
    invokeCommand("sgt_comment_resume_pending", { taskId }),
  clearPending: (taskId: number): Promise<boolean> =>
    invokeCommand("sgt_comment_clear_pending", { taskId }),
  getS360Status: (): Promise<S360StatusDto> =>
    invokeCommand("sgt_comment_s360_status"),
  loginS360: (payload: {
    url: string;
    database: string;
    login: string;
    password: string;
  }): Promise<S360StatusDto> =>
    invokeCommand("sgt_comment_s360_login", payload),
  logoutS360: (): Promise<void> => invokeCommand("sgt_comment_s360_logout"),
  onEvent: (handler: (event: SgtCommentEvent) => void): Promise<UnlistenFn> =>
    listenEvent("sgt-comment://event", handler),
};
