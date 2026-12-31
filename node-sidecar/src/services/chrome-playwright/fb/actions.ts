import type { Page } from "playwright-core";
import { humanDelay, humanScroll, humanType } from "../humanize.js";
import { fbLocators } from "./selectors.js";

export interface FbActionInput {
  action?: string;
  targetUrl?: string;
  content?: string;
  minDelayMs?: number;
  maxDelayMs?: number;
}

export type ActionLogger = (level: "INFO" | "WARN" | "ERROR", message: string) => void;

async function navigateIfNeeded(page: Page, targetUrl: string | undefined, minMs: number, maxMs: number) {
  if (targetUrl && targetUrl !== page.url()) {
    await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 45000 });
    await humanDelay(minMs, maxMs);
  }
}

async function runCheckSession(page: Page, log: ActionLogger, minMs: number, maxMs: number): Promise<number> {
  log("INFO", `Session verified at ${page.url()}`);
  await humanScroll(page, 2);
  await humanDelay(minMs, maxMs);
  return 1;
}

async function runLikePost(
  page: Page,
  task: FbActionInput,
  log: ActionLogger,
  minMs: number,
  maxMs: number,
): Promise<number> {
  await navigateIfNeeded(page, task.targetUrl, minMs, maxMs);
  await humanScroll(page, 1);

  const likeBtn = fbLocators.likeButton(page);
  await likeBtn.waitFor({ state: "visible", timeout: 15000 });
  const pressed = await likeBtn.getAttribute("aria-pressed");
  if (pressed === "true") {
    log("INFO", "Post is already liked; skipping click.");
    return 0;
  }

  await likeBtn.click();
  log("INFO", `Liked post at ${page.url()}`);
  await humanDelay(minMs, maxMs);
  return 1;
}

async function runCommentPost(
  page: Page,
  task: FbActionInput,
  log: ActionLogger,
  minMs: number,
  maxMs: number,
): Promise<number> {
  const text = task.content?.trim();
  if (!text) {
    throw new Error("Comment content is required for comment_post");
  }

  await navigateIfNeeded(page, task.targetUrl, minMs, maxMs);
  await humanScroll(page, 1);

  const commentBox = fbLocators.commentBox(page);
  await commentBox.waitFor({ state: "visible", timeout: 15000 });
  await humanType(commentBox, text);
  await humanDelay(400, 900);
  await commentBox.press("Enter");
  log("INFO", `Submitted comment on ${page.url()}`);
  await humanDelay(minMs, maxMs);
  return 1;
}

async function runCreatePost(
  page: Page,
  task: FbActionInput,
  log: ActionLogger,
  minMs: number,
  maxMs: number,
): Promise<number> {
  const text = task.content?.trim();
  if (!text) {
    throw new Error("Post content is required for create_post");
  }

  await navigateIfNeeded(page, task.targetUrl, minMs, maxMs);

  log("INFO", "Looking for post composer button...");
  const trigger = fbLocators.composerTrigger(page);
  await trigger.waitFor({ state: "visible", timeout: 15000 });
  await trigger.click();
  await humanDelay(900, 1800);

  log("INFO", "Typing post content...");
  const textbox = fbLocators.dialogTextbox(page);
  await textbox.waitFor({ state: "visible", timeout: 15000 });
  await humanType(textbox, text);
  await humanDelay(800, 1600);

  log("INFO", "Submitting post...");
  const submitBtn = fbLocators.dialogSubmitPost(page);
  await submitBtn.waitFor({ state: "visible", timeout: 15000 });
  await submitBtn.click();
  log("INFO", `Published post at ${page.url()}`);
  await humanDelay(minMs, maxMs);
  return 1;
}

async function runGroupAction(
  page: Page,
  task: FbActionInput,
  log: ActionLogger,
  minMs: number,
  maxMs: number,
): Promise<number> {
  await navigateIfNeeded(page, task.targetUrl, minMs, maxMs);

  if (task.content?.trim()) {
    return runCreatePost(page, { ...task, targetUrl: undefined }, log, minMs, maxMs);
  }

  const joinBtn = fbLocators.joinGroupButton(page);
  const visible = await joinBtn.isVisible().catch(() => false);
  if (!visible) {
    log("INFO", "Join Group button not visible (already a member or pending).");
    return 0;
  }

  await joinBtn.click();
  log("INFO", `Clicked Join Group at ${page.url()}`);
  await humanDelay(minMs, maxMs);
  return 1;
}

/**
 * Dispatches a basic Facebook automation task on an already-authenticated page.
 */
export async function executeFacebookAction(
  page: Page,
  task: FbActionInput,
  log: ActionLogger,
): Promise<number> {
  const action = task.action || "check_session";
  const minMs = Math.max(300, task.minDelayMs ?? 1200);
  const maxMs = Math.max(minMs, task.maxDelayMs ?? 2800);

  switch (action) {
    case "check_session":
      return runCheckSession(page, log, minMs, maxMs);
    case "like_post":
      return runLikePost(page, task, log, minMs, maxMs);
    case "comment_post":
      return runCommentPost(page, task, log, minMs, maxMs);
    case "create_post":
      return runCreatePost(page, task, log, minMs, maxMs);
    case "group_action":
      return runGroupAction(page, task, log, minMs, maxMs);
    default:
      throw new Error(`Unsupported Facebook action: ${action}`);
  }
}
