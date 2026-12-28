import readline from "node:readline";
import type { BrowserContext, Page } from "playwright-core";
import { launchProfileBrowser, moveWindowToFront } from "./browser.js";
import { executeFacebookAction, type FbActionInput } from "./fb/actions.js";
import { ensureActiveSession } from "./fb/guard.js";
import {
  clearCommentDraft,
  executeSgtComment,
  type SgtCommentInput,
} from "./fb/sgt_comment.js";
import {
  executeFbShareLatest,
  type FbShareLatestInput,
} from "./fb/share_latest.js";
import { executeWaSendText, type WaSendTextInput } from "./wa/send_text.js";
import { humanDelay } from "./humanize.js";

export type SidecarCommand =
  | {
      id?: string;
      cmd: "open_manual";
      userDataDir: string;
      url?: string;
      executablePath?: string;
    }
  | {
      id?: string;
      cmd: "run_task";
      userDataDir: string;
      task?: FbActionInput;
      executablePath?: string;
    }
  | {
      id?: string;
      cmd: "sgt_comment_run";
      userDataDir: string;
      input: SgtCommentInput;
      executablePath?: string;
    }
  | {
      id?: string;
      cmd: "fb_share_latest";
      userDataDir: string;
      input: FbShareLatestInput;
      executablePath?: string;
    }
  | {
      id?: string;
      cmd: "wa_send_text";
      userDataDir: string;
      input: WaSendTextInput;
      executablePath?: string;
    }
  | { id?: string; cmd: "show_window" }
  | { id?: string; cmd: "resume" }
  | { id?: string; cmd: "stop" }
  | { id?: string; cmd: "close_browser" };

function emit(payload: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

function log(
  level: "INFO" | "WARN" | "ERROR",
  message: string,
  extra: Record<string, unknown> = {},
): void {
  emit({
    type: "log",
    level,
    message,
    timestamp: new Date().toISOString(),
    ...extra,
  });
}

let activeContext: BrowserContext | null = null;
let activePage: Page | null = null;
let activeUserDataDir: string | null = null;
let browserClosedFlag = false;
let stopRequested = false;
let resumeResolver: ((action: "resume" | "stop") => void) | null = null;
let workChain: Promise<void> = Promise.resolve();

function waitForResumeOrStop(): Promise<"resume" | "stop"> {
  return new Promise((resolve) => {
    resumeResolver = resolve;
  });
}

function resolvePause(action: "resume" | "stop"): void {
  if (resumeResolver) {
    const fn = resumeResolver;
    resumeResolver = null;
    fn(action);
  }
}

async function closeActiveBrowser(): Promise<void> {
  if (activeContext) {
    const ctx = activeContext;
    activeContext = null;
    activePage = null;
    activeUserDataDir = null;
    try {
      await ctx.close();
    } catch {
      // Browser may already be closed by the user
    }
  }
}

async function ensureBrowser(
  userDataDir: string,
  options: { executablePath?: string; offscreen: boolean },
): Promise<{ context: BrowserContext; page: Page }> {
  if (activeContext && activeUserDataDir === userDataDir) {
    try {
      if (!activePage || activePage.isClosed()) {
        const existingPages = activeContext.pages().filter((p) => !p.isClosed());
        activePage =
          existingPages.length > 0
            ? existingPages[0]
            : await activeContext.newPage();
      }
      browserClosedFlag = false;
      return { context: activeContext, page: activePage };
    } catch {
      // Context died underneath us; fall through to relaunch
      activeContext = null;
      activePage = null;
      activeUserDataDir = null;
    }
  } else if (activeContext) {
    await closeActiveBrowser();
  }

  browserClosedFlag = false;
  const { context, page } = await launchProfileBrowser(userDataDir, {
    executablePath: options.executablePath,
    offscreen: options.offscreen,
  });

  activeContext = context;
  activePage = page;
  activeUserDataDir = userDataDir;

  context.on("close", () => {
    if (activeContext === context) {
      activeContext = null;
      activePage = null;
      activeUserDataDir = null;
    }
    browserClosedFlag = true;
    resolvePause("stop");
    emit({ type: "browser_closed" });
  });

  return { context, page };
}

async function handleOpenManual(
  cmd: Extract<SidecarCommand, { cmd: "open_manual" }>,
): Promise<void> {
  const targetUrl = cmd.url || "https://www.facebook.com";
  log("INFO", `Opening Chrome for manual session: ${cmd.userDataDir}`);

  const alreadyOpen = Boolean(activeContext && activeUserDataDir === cmd.userDataDir);
  const { context, page } = await ensureBrowser(cmd.userDataDir, {
    executablePath: cmd.executablePath,
    offscreen: false,
  });

  if (alreadyOpen) {
    await moveWindowToFront(context, page);
  }

  await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 45000 });
  emit({
    type: "browser_opened",
    id: cmd.id || null,
    mode: "manual",
    url: page.url(),
  });
  emit({
    type: "completed",
    id: cmd.id || null,
    mode: "manual",
    reason: "opened",
    actionsExecuted: 0,
    url: page.url(),
  });
}

async function handleRunTask(
  cmd: Extract<SidecarCommand, { cmd: "run_task" }>,
): Promise<void> {
  stopRequested = false;
  const task = cmd.task || {};
  const initialUrl = task.targetUrl || "https://www.facebook.com";
  log(
    "INFO",
    `Starting task '${task.action || "check_session"}' for ${cmd.userDataDir}`,
  );

  const { context, page } = await ensureBrowser(cmd.userDataDir, {
    executablePath: cmd.executablePath,
    offscreen: true,
  });

  await page.goto(initialUrl, {
    waitUntil: "domcontentloaded",
    timeout: 45000,
  });
  await humanDelay(task.minDelayMs ?? 1200, task.maxDelayMs ?? 2500);

  const ready = await ensureActiveSession(page, {
    isStopped: () => stopRequested || browserClosedFlag,
    onPause: (reason, url) => {
      void moveWindowToFront(context, page);
      emit({
        type: "paused_for_human",
        id: cmd.id || null,
        reason,
        url,
      });
    },
    waitForResumeOrStop,
    onLog: (level, message) => log(level, message),
  });

  if (!ready) {
    emit({
      type: "completed",
      id: cmd.id || null,
      reason: browserClosedFlag ? "closed_by_user" : "stopped",
      actionsExecuted: 0,
    });
    return;
  }

  const actionsExecuted = await executeFacebookAction(
    page,
    task,
    (level, message) => log(level, message),
  );

  emit({
    type: "completed",
    id: cmd.id || null,
    reason: "done",
    actionsExecuted,
    url: page.url(),
  });
}

async function handleSgtCommentRun(
  cmd: Extract<SidecarCommand, { cmd: "sgt_comment_run" }>,
): Promise<void> {
  stopRequested = false;
  const input = cmd.input;
  log("INFO", `Starting sgt_comment_run for ${input.postUrl}`);

  const { context, page } = await ensureBrowser(cmd.userDataDir, {
    executablePath: cmd.executablePath,
    offscreen: true,
  });

  await page.goto(input.postUrl, {
    waitUntil: "domcontentloaded",
    timeout: 45000,
  });
  await humanDelay(input.minDelayMs ?? 1200, input.maxDelayMs ?? 2500);

  const ready = await ensureActiveSession(page, {
    isStopped: () => stopRequested || browserClosedFlag,
    onPause: (reason, url) => {
      void moveWindowToFront(context, page);
      emit({
        type: "paused_for_human",
        id: cmd.id || null,
        reason,
        url,
      });
    },
    waitForResumeOrStop,
    onLog: (level, message) => log(level, message),
  });

  if (!ready) {
    emit({
      type: "sgt_comment_result",
      id: cmd.id || null,
      status: "not_posted",
      error: browserClosedFlag ? "tab_closed" : "stopped",
      errorCode: browserClosedFlag ? "tab_closed" : "stopped",
      rerollable: false,
    });
    return;
  }

  const outcome = await executeSgtComment(
    page,
    input,
    (level, message) => log(level, message),
    () => stopRequested || browserClosedFlag,
  );

  if (outcome.status === "paused_for_human") {
    await moveWindowToFront(context, page);
    emit({
      type: "paused_for_human",
      id: cmd.id || null,
      reason: outcome.errorCode || "fb_login",
      url: page.url(),
    });
    const action = await waitForResumeOrStop();
    if (action === "stop" || browserClosedFlag) {
      await clearCommentDraft(page);
    }
  }

  emit({
    type: "sgt_comment_result",
    id: cmd.id || null,
    ...outcome,
  });
}

async function handleFbShareLatest(
  cmd: Extract<SidecarCommand, { cmd: "fb_share_latest" }>,
): Promise<void> {
  stopRequested = false;
  const input = cmd.input;
  log("INFO", `Starting fb_share_latest for ${input.fanpageUrl}`);

  const { context, page } = await ensureBrowser(cmd.userDataDir, {
    executablePath: cmd.executablePath,
    offscreen: true,
  });

  await page.goto(input.fanpageUrl, {
    waitUntil: "domcontentloaded",
    timeout: 45000,
  });
  await humanDelay(input.minDelayMs ?? 1200, input.maxDelayMs ?? 2500);

  const ready = await ensureActiveSession(page, {
    isStopped: () => stopRequested || browserClosedFlag,
    onPause: (reason, url) => {
      void moveWindowToFront(context, page);
      emit({
        type: "paused_for_human",
        id: cmd.id || null,
        reason,
        url,
      });
    },
    waitForResumeOrStop,
    onLog: (level, message) => log(level, message),
  });

  if (!ready) {
    emit({
      type: "fb_share_latest_result",
      id: cmd.id || null,
      status: "stopped",
      postUrl: null,
      sharedPostUrl: null,
      postKey: null,
      liked: false,
      shared: false,
      audiencePublicVerified: false,
      error: browserClosedFlag ? "tab_closed" : "stopped",
      errorCode: browserClosedFlag ? "tab_closed" : "stopped",
    });
    return;
  }

  const outcome = await executeFbShareLatest(
    page,
    input,
    (level, message) => log(level, message),
    () => stopRequested || browserClosedFlag,
  );

  emit({
    type: "fb_share_latest_result",
    id: cmd.id || null,
    ...outcome,
  });
}

async function handleWaSendText(
  cmd: Extract<SidecarCommand, { cmd: "wa_send_text" }>,
): Promise<void> {
  stopRequested = false;
  const { page } = await ensureBrowser(cmd.userDataDir, {
    executablePath: cmd.executablePath,
    offscreen: false,
  });

  const outcome = await executeWaSendText(
    page,
    cmd.input,
    (level, message) => log(level, message),
    () => stopRequested || browserClosedFlag,
  );

  emit({
    type: "wa_send_text_result",
    id: cmd.id || null,
    ...outcome,
  });
}

function enqueueWork(cmd: SidecarCommand, fn: () => Promise<void>): void {
  workChain = workChain.then(async () => {
    try {
      await fn();
    } catch (err) {
      emit({
        type: "error",
        id: cmd.id || null,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  });
}

async function processCommand(line: string): Promise<void> {
  let cmd: SidecarCommand;
  try {
    cmd = JSON.parse(line) as SidecarCommand;
  } catch (err) {
    emit({
      type: "error",
      message: `Invalid JSON command: ${err instanceof Error ? err.message : String(err)}`,
    });
    return;
  }

  if (cmd.cmd === "open_manual") {
    enqueueWork(cmd, () => handleOpenManual(cmd));
  } else if (cmd.cmd === "run_task") {
    enqueueWork(cmd, () => handleRunTask(cmd));
  } else if (cmd.cmd === "sgt_comment_run") {
    enqueueWork(cmd, () => handleSgtCommentRun(cmd));
  } else if (cmd.cmd === "fb_share_latest") {
    enqueueWork(cmd, () => handleFbShareLatest(cmd));
  } else if (cmd.cmd === "wa_send_text") {
    enqueueWork(cmd, () => handleWaSendText(cmd));
  } else if (cmd.cmd === "show_window") {
    if (activeContext && activePage && !activePage.isClosed()) {
      await moveWindowToFront(activeContext, activePage);
      emit({ type: "window_shown", id: cmd.id || null, ok: true });
    } else {
      emit({ type: "window_shown", id: cmd.id || null, ok: false });
    }
  } else if (cmd.cmd === "resume") {
    log("INFO", "Received resume signal from Tauri");
    resolvePause("resume");
  } else if (cmd.cmd === "stop") {
    log("INFO", "Received stop signal from Tauri (keeping Chrome alive)");
    stopRequested = true;
    resolvePause("stop");
    if (activePage && !activePage.isClosed()) {
      await clearCommentDraft(activePage).catch(() => undefined);
    }
  } else if (cmd.cmd === "close_browser") {
    log("INFO", "Closing Chrome and shutting down sidecar");
    stopRequested = true;
    resolvePause("stop");
    await closeActiveBrowser();
    emit({ type: "browser_closed", id: cmd.id || null, reason: "closed_by_app" });
    process.exit(0);
  } else {
    emit({
      type: "error",
      message: `Unknown command: ${(cmd as { cmd?: string }).cmd}`,
    });
  }
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  void processCommand(trimmed);
});

rl.on("close", async () => {
  stopRequested = true;
  resolvePause("stop");
  await closeActiveBrowser();
  process.exit(0);
});

emit({ type: "ready", pid: process.pid });
