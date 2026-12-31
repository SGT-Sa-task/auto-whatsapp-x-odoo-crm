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
import { humanDelay } from "./humanize.js";
import {
  isClaimableBlankUrl,
  resolveOpenManualLane,
  type TaskLane,
} from "./lanes.js";
import { executeWaSendText, type WaSendTextInput } from "./wa/send_text.js";

export type SidecarCommand =
  | {
      id?: string;
      cmd: "open_manual";
      lane?: TaskLane;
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
  | { id?: string; cmd: "show_window"; lane?: TaskLane }
  | { id?: string; cmd: "resume"; lane?: TaskLane }
  | { id?: string; cmd: "stop"; lane?: TaskLane }
  | { id?: string; cmd: "close_browser" };

interface LaneRuntime {
  lane: TaskLane;
  page: Page | null;
  workChain: Promise<void>;
  stopRequested: boolean;
  tabClosed: boolean;
  resumeResolver: ((action: "resume" | "stop") => void) | null;
}

function createLaneRuntime(lane: TaskLane): LaneRuntime {
  return {
    lane,
    page: null,
    workChain: Promise.resolve(),
    stopRequested: false,
    tabClosed: false,
    resumeResolver: null,
  };
}

const lanes: Record<TaskLane, LaneRuntime> = {
  facebook: createLaneRuntime("facebook"),
  crm_lead: createLaneRuntime("crm_lead"),
};

let activeContext: BrowserContext | null = null;
let activeUserDataDir: string | null = null;
let contextLaunchPromise: Promise<BrowserContext> | null = null;
let browserClosedFlag = false;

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

function makeJobLogger(id: string | undefined, lane: TaskLane) {
  return (level: "INFO" | "WARN" | "ERROR", message: string) => {
    log(level, message, { id: id || null, lane });
  };
}

function waitForLaneResumeOrStop(lane: TaskLane): Promise<"resume" | "stop"> {
  return new Promise((resolve) => {
    lanes[lane].resumeResolver = resolve;
  });
}

function resolveLanePause(lane: TaskLane, action: "resume" | "stop"): void {
  const rt = lanes[lane];
  if (rt.resumeResolver) {
    const fn = rt.resumeResolver;
    rt.resumeResolver = null;
    fn(action);
  }
}

async function closeActiveBrowser(): Promise<void> {
  if (activeContext) {
    const ctx = activeContext;
    activeContext = null;
    activeUserDataDir = null;
    lanes.facebook.page = null;
    lanes.crm_lead.page = null;
    try {
      await ctx.close();
    } catch {
      // Browser may already be closed by the user
    }
  }
}

async function ensureContext(
  userDataDir: string,
  options: { executablePath?: string; offscreen: boolean },
): Promise<BrowserContext> {
  if (activeContext && activeUserDataDir === userDataDir) {
    try {
      activeContext.pages();
      browserClosedFlag = false;
      return activeContext;
    } catch {
      activeContext = null;
      activeUserDataDir = null;
      lanes.facebook.page = null;
      lanes.crm_lead.page = null;
    }
  } else if (activeContext && activeUserDataDir !== userDataDir) {
    await closeActiveBrowser();
  }

  if (contextLaunchPromise) {
    return await contextLaunchPromise;
  }

  contextLaunchPromise = (async () => {
    browserClosedFlag = false;
    const { context } = await launchProfileBrowser(userDataDir, {
      executablePath: options.executablePath,
      offscreen: options.offscreen,
    });

    activeContext = context;
    activeUserDataDir = userDataDir;

    context.on("close", () => {
      if (activeContext === context) {
        activeContext = null;
        activeUserDataDir = null;
      }
      lanes.facebook.page = null;
      lanes.crm_lead.page = null;
      lanes.facebook.tabClosed = true;
      lanes.crm_lead.tabClosed = true;
      browserClosedFlag = true;
      resolveLanePause("facebook", "stop");
      resolveLanePause("crm_lead", "stop");
      emit({ type: "browser_closed" });
    });

    return context;
  })();

  try {
    return await contextLaunchPromise;
  } finally {
    contextLaunchPromise = null;
  }
}

async function ensureLanePage(
  lane: TaskLane,
  userDataDir: string,
  options: { executablePath?: string; offscreen: boolean },
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await ensureContext(userDataDir, options);
  const rt = lanes[lane];

  if (rt.page && !rt.page.isClosed()) {
    rt.tabClosed = false;
    return { context, page: rt.page };
  }

  const otherLane: TaskLane = lane === "facebook" ? "crm_lead" : "facebook";
  const otherPage = lanes[otherLane].page;
  const freeBlank = context
    .pages()
    .find(
      (p) => !p.isClosed() && p !== otherPage && isClaimableBlankUrl(p.url()),
    );

  const page = freeBlank ?? (await context.newPage());
  rt.page = page;
  rt.tabClosed = false;

  page.on("close", () => {
    if (rt.page === page) {
      rt.page = null;
      rt.tabClosed = true;
      resolveLanePause(lane, "stop");
    }
  });

  return { context, page };
}

function isLaneAborted(lane: TaskLane): boolean {
  const rt = lanes[lane];
  return rt.stopRequested || rt.tabClosed || browserClosedFlag;
}

async function handleOpenManual(
  cmd: Extract<SidecarCommand, { cmd: "open_manual" }>,
  lane: TaskLane,
): Promise<void> {
  const jobLog = makeJobLogger(cmd.id, lane);
  const targetUrl =
    cmd.url ||
    (lane === "crm_lead"
      ? "https://web.whatsapp.com/"
      : "https://www.facebook.com");
  jobLog("INFO", `Opening Chrome [${lane}] for manual session: ${targetUrl}`);

  const { context, page } = await ensureLanePage(lane, cmd.userDataDir, {
    executablePath: cmd.executablePath,
    offscreen: false,
  });

  await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.bringToFront().catch(() => undefined);
  await moveWindowToFront(context, page);

  emit({
    type: "browser_opened",
    id: cmd.id || null,
    lane,
    mode: "manual",
    url: page.url(),
  });
  emit({
    type: "completed",
    id: cmd.id || null,
    lane,
    mode: "manual",
    reason: "opened",
    actionsExecuted: 0,
    url: page.url(),
  });
}

async function handleRunTask(
  cmd: Extract<SidecarCommand, { cmd: "run_task" }>,
): Promise<void> {
  const lane: TaskLane = "facebook";
  const jobLog = makeJobLogger(cmd.id, lane);
  lanes[lane].stopRequested = false;

  const task = cmd.task || {};
  const initialUrl = task.targetUrl || "https://www.facebook.com";
  jobLog(
    "INFO",
    `Starting task '${task.action || "check_session"}' for ${cmd.userDataDir}`,
  );

  const { context, page } = await ensureLanePage(lane, cmd.userDataDir, {
    executablePath: cmd.executablePath,
    offscreen: true,
  });

  await page.goto(initialUrl, {
    waitUntil: "domcontentloaded",
    timeout: 45000,
  });
  await humanDelay(task.minDelayMs ?? 1200, task.maxDelayMs ?? 2500);

  const ready = await ensureActiveSession(page, {
    isStopped: () => isLaneAborted(lane),
    onPause: (reason, url) => {
      void page.bringToFront().catch(() => undefined);
      void moveWindowToFront(context, page);
      emit({
        type: "paused_for_human",
        id: cmd.id || null,
        lane,
        reason,
        url,
      });
    },
    waitForResumeOrStop: () => waitForLaneResumeOrStop(lane),
    onLog: jobLog,
  });

  if (!ready) {
    emit({
      type: "completed",
      id: cmd.id || null,
      lane,
      reason:
        browserClosedFlag || lanes[lane].tabClosed ? "closed_by_user" : "stopped",
      actionsExecuted: 0,
    });
    return;
  }

  const actionsExecuted = await executeFacebookAction(page, task, jobLog);

  emit({
    type: "completed",
    id: cmd.id || null,
    lane,
    reason: "done",
    actionsExecuted,
    url: page.url(),
  });
}

async function handleSgtCommentRun(
  cmd: Extract<SidecarCommand, { cmd: "sgt_comment_run" }>,
): Promise<void> {
  const lane: TaskLane = "facebook";
  const jobLog = makeJobLogger(cmd.id, lane);
  lanes[lane].stopRequested = false;

  const input = cmd.input;
  jobLog("INFO", `Starting sgt_comment_run for ${input.postUrl}`);

  const { context, page } = await ensureLanePage(lane, cmd.userDataDir, {
    executablePath: cmd.executablePath,
    offscreen: true,
  });

  await page.goto(input.postUrl, {
    waitUntil: "domcontentloaded",
    timeout: 45000,
  });
  await humanDelay(input.minDelayMs ?? 1200, input.maxDelayMs ?? 2500);

  const ready = await ensureActiveSession(page, {
    isStopped: () => isLaneAborted(lane),
    onPause: (reason, url) => {
      void page.bringToFront().catch(() => undefined);
      void moveWindowToFront(context, page);
      emit({
        type: "paused_for_human",
        id: cmd.id || null,
        lane,
        reason,
        url,
      });
    },
    waitForResumeOrStop: () => waitForLaneResumeOrStop(lane),
    onLog: jobLog,
  });

  if (!ready) {
    const abortedByClose = browserClosedFlag || lanes[lane].tabClosed;
    emit({
      type: "sgt_comment_result",
      id: cmd.id || null,
      lane,
      status: "not_posted",
      error: abortedByClose ? "tab_closed" : "stopped",
      errorCode: abortedByClose ? "tab_closed" : "stopped",
      rerollable: false,
    });
    return;
  }

  const outcome = await executeSgtComment(
    page,
    input,
    jobLog,
    () => isLaneAborted(lane),
  );

  if (outcome.status === "paused_for_human") {
    await page.bringToFront().catch(() => undefined);
    await moveWindowToFront(context, page);
    emit({
      type: "paused_for_human",
      id: cmd.id || null,
      lane,
      reason: outcome.errorCode || "fb_login",
      url: page.url(),
    });
    const action = await waitForLaneResumeOrStop(lane);
    if (action === "stop" || browserClosedFlag || lanes[lane].tabClosed) {
      await clearCommentDraft(page).catch(() => undefined);
    }
  }

  emit({
    type: "sgt_comment_result",
    id: cmd.id || null,
    lane,
    ...outcome,
  });
}

async function handleFbShareLatest(
  cmd: Extract<SidecarCommand, { cmd: "fb_share_latest" }>,
): Promise<void> {
  const lane: TaskLane = "facebook";
  const jobLog = makeJobLogger(cmd.id, lane);
  lanes[lane].stopRequested = false;

  const input = cmd.input;
  jobLog("INFO", `Starting fb_share_latest for ${input.fanpageUrl}`);

  const { context, page } = await ensureLanePage(lane, cmd.userDataDir, {
    executablePath: cmd.executablePath,
    offscreen: true,
  });

  await page.goto(input.fanpageUrl, {
    waitUntil: "domcontentloaded",
    timeout: 45000,
  });
  await humanDelay(input.minDelayMs ?? 1200, input.maxDelayMs ?? 2500);

  const ready = await ensureActiveSession(page, {
    isStopped: () => isLaneAborted(lane),
    onPause: (reason, url) => {
      void page.bringToFront().catch(() => undefined);
      void moveWindowToFront(context, page);
      emit({
        type: "paused_for_human",
        id: cmd.id || null,
        lane,
        reason,
        url,
      });
    },
    waitForResumeOrStop: () => waitForLaneResumeOrStop(lane),
    onLog: jobLog,
  });

  if (!ready) {
    const abortedByClose = browserClosedFlag || lanes[lane].tabClosed;
    emit({
      type: "fb_share_latest_result",
      id: cmd.id || null,
      lane,
      status: "stopped",
      postUrl: null,
      sharedPostUrl: null,
      postKey: null,
      liked: false,
      shared: false,
      audiencePublicVerified: false,
      error: abortedByClose ? "tab_closed" : "stopped",
      errorCode: abortedByClose ? "tab_closed" : "stopped",
    });
    return;
  }

  const outcome = await executeFbShareLatest(
    page,
    input,
    jobLog,
    () => isLaneAborted(lane),
  );

  emit({
    type: "fb_share_latest_result",
    id: cmd.id || null,
    lane,
    ...outcome,
  });
}

async function handleWaSendText(
  cmd: Extract<SidecarCommand, { cmd: "wa_send_text" }>,
): Promise<void> {
  const lane: TaskLane = "crm_lead";
  const jobLog = makeJobLogger(cmd.id, lane);
  lanes[lane].stopRequested = false;

  const { page } = await ensureLanePage(lane, cmd.userDataDir, {
    executablePath: cmd.executablePath,
    offscreen: false,
  });

  const outcome = await executeWaSendText(
    page,
    cmd.input,
    jobLog,
    () => isLaneAborted(lane),
  );

  emit({
    type: "wa_send_text_result",
    id: cmd.id || null,
    lane,
    ...outcome,
  });
}

function enqueueLaneWork(
  lane: TaskLane,
  cmd: SidecarCommand,
  fn: () => Promise<void>,
): void {
  const rt = lanes[lane];
  rt.workChain = rt.workChain.then(async () => {
    try {
      await fn();
    } catch (err) {
      emit({
        type: "error",
        id: cmd.id || null,
        lane,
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
    const lane = resolveOpenManualLane(cmd.lane, cmd.url);
    enqueueLaneWork(lane, cmd, () => handleOpenManual(cmd, lane));
  } else if (cmd.cmd === "run_task") {
    enqueueLaneWork("facebook", cmd, () => handleRunTask(cmd));
  } else if (cmd.cmd === "sgt_comment_run") {
    enqueueLaneWork("facebook", cmd, () => handleSgtCommentRun(cmd));
  } else if (cmd.cmd === "fb_share_latest") {
    enqueueLaneWork("facebook", cmd, () => handleFbShareLatest(cmd));
  } else if (cmd.cmd === "wa_send_text") {
    enqueueLaneWork("crm_lead", cmd, () => handleWaSendText(cmd));
  } else if (cmd.cmd === "show_window") {
    const preferred = cmd.lane ? lanes[cmd.lane].page : null;
    const targetPage =
      (preferred && !preferred.isClosed() ? preferred : null) ??
      (lanes.facebook.page && !lanes.facebook.page.isClosed()
        ? lanes.facebook.page
        : null) ??
      (lanes.crm_lead.page && !lanes.crm_lead.page.isClosed()
        ? lanes.crm_lead.page
        : null);
    if (activeContext && targetPage) {
      await targetPage.bringToFront().catch(() => undefined);
      await moveWindowToFront(activeContext, targetPage);
      emit({ type: "window_shown", id: cmd.id || null, ok: true });
    } else {
      emit({ type: "window_shown", id: cmd.id || null, ok: false });
    }
  } else if (cmd.cmd === "resume") {
    const lane: TaskLane = cmd.lane ?? "facebook";
    log("INFO", `Received resume signal from Tauri [${lane}]`, { lane });
    resolveLanePause(lane, "resume");
  } else if (cmd.cmd === "stop") {
    const targetLanes: TaskLane[] = cmd.lane ? [cmd.lane] : ["facebook"];
    for (const lane of targetLanes) {
      log("INFO", `Received stop signal from Tauri [${lane}] (keeping Chrome alive)`, {
        lane,
      });
      lanes[lane].stopRequested = true;
      resolveLanePause(lane, "stop");
      if (
        lane === "facebook" &&
        lanes.facebook.page &&
        !lanes.facebook.page.isClosed()
      ) {
        await clearCommentDraft(lanes.facebook.page).catch(() => undefined);
      }
    }
  } else if (cmd.cmd === "close_browser") {
    log("INFO", "Closing Chrome and shutting down sidecar");
    lanes.facebook.stopRequested = true;
    lanes.crm_lead.stopRequested = true;
    resolveLanePause("facebook", "stop");
    resolveLanePause("crm_lead", "stop");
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
  lanes.facebook.stopRequested = true;
  lanes.crm_lead.stopRequested = true;
  resolveLanePause("facebook", "stop");
  resolveLanePause("crm_lead", "stop");
  await closeActiveBrowser();
  process.exit(0);
});

emit({ type: "ready", pid: process.pid });
