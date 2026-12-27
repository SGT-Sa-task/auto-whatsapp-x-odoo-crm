import type { Locator, Page } from "playwright-core";
import { humanDelay, sleep } from "../humanize.js";
import { checkCommentLink, postIds } from "./comment_links.js";

export interface SgtCommentInput {
  postUrl: string;
  postId?: string;
  content: string;
  mediaPaths?: string[];
  minDelayMs?: number;
  maxDelayMs?: number;
}

export interface SgtCommentOutcome {
  status: "posted" | "not_posted" | "uncertain" | "paused_for_human" | "error";
  commentUrl?: string;
  error?: string;
  errorCode?: string;
  rerollable: boolean;
}

type LogFn = (level: "INFO" | "WARN" | "ERROR", message: string) => void;

const AUTH_PATH_RE = /^\/(login|checkpoint|recover)(\/|$)/i;
const COMMENTS_DISABLED_RE =
  /(?:đã tắt tính năng bình luận|tính năng bình luận đã bị tắt|bình luận đã bị tắt|comments (?:are|have been) turned off|commenting has been turned off)/i;
const UNAVAILABLE_PHRASES = [
  "ban hien khong xem duoc noi dung nay",
  "noi dung nay hien khong kha dung",
  "bai viet nay hien khong kha dung",
  "bai viet nay khong con kha dung",
  "bai viet da bi xoa",
  "bai viet da bi go",
  "lien ket ban da theo doi co the da hong",
  "trang nay khong hien thi",
  "khong tim thay trang",
  "noi dung khong ton tai",
  "bai viet khong ton tai",
  "you currently cannot view this content",
  "you can't see this content",
  "this content isn't available",
  "this content is not available",
  "this post isn't available",
  "this post is not available",
  "this post has been removed",
  "this post may have been removed",
  "the link you followed may be broken",
  "this page isn't available",
];

function normalizeText(value: string): string {
  return String(value || "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function isAuthUrl(rawUrl: string): string | null {
  try {
    const pathname = new URL(rawUrl).pathname;
    const m = AUTH_PATH_RE.exec(pathname);
    if (!m) return null;
    if (m[1].toLowerCase() === "checkpoint") return "checkpoint";
    return "fb_login";
  } catch {
    return null;
  }
}

function isMultiPermalinkUrl(rawUrl: string): boolean {
  try {
    return new URL(rawUrl).searchParams.has("multi_permalinks");
  } catch {
    return false;
  }
}

async function inspectMultiPermalinkDialog(
  page: Page,
): Promise<"ready" | "loading" | "removed" | "none"> {
  return page.evaluate(
    ({ unavailablePhrases }) => {
      const normalize = (value: string): string =>
        String(value || "")
          .replace(/đ/g, "d")
          .replace(/Đ/g, "D")
          .normalize("NFD")
          .replace(/\p{Diacritic}/gu, "")
          .replace(/\s+/g, " ")
          .trim()
          .toLowerCase();

      const textOf = (el: Element | null): string =>
        ((el as HTMLElement | null)?.innerText || el?.textContent || "")
          .replace(/\s+/g, " ")
          .trim();

      const visible = (el: Element | null): boolean =>
        Boolean((el as HTMLElement | null)?.getClientRects?.().length);

      const closeBtnRe = /^(?:đóng|close)$/i;
      const ignoredDialogRe =
        /^(?:thông báo|notifications?|đoạn chat|chats?|tin nhắn|messages?)$/i;
      const removeMediaRe =
        /remove photo|remove video|xóa ảnh|xóa video|gỡ ảnh|gỡ video/i;
      const postHeadingRe =
        /(?:bài viết của|post by|'s post|bài viết trong|bài viết ẩn danh|anonymous participant)/i;
      const editorRe =
        /bình luận dưới tên|viết bình luận|comment as|write a comment|comment|bình luận/i;

      const hasUnavailable = (node: Element): boolean => {
        const norm = normalize(textOf(node));
        return (
          Boolean(norm) &&
          unavailablePhrases.some((phrase: string) => norm.includes(phrase))
        );
      };

      const findDialog = (btn: Element): Element | null => {
        if (btn.closest('[role="alert"], [data-pagelet*="MWChat" i]')) {
          return null;
        }
        const ariaDialog = btn.closest('[role="dialog"]');
        if (ariaDialog) return ariaDialog;
        const overlay =
          btn.closest('[id^="mount_0_0_"] div.x1n2onr6.x1vjfegm') ||
          btn.closest(
            ".__fb-light-mode.x1n2onr6.x1vjfegm, .__fb-dark-mode.x1n2onr6.x1vjfegm",
          );
        if (!overlay || overlay.querySelector('[role="main"], [role="banner"]')) {
          return null;
        }
        return overlay.querySelector("div.x78zum5.xdt5ytf.x1iyjqo2") || overlay;
      };

      const buttons = Array.from(
        document.querySelectorAll('[role="button"], button'),
      ).filter((node) => {
        if (!visible(node)) return false;
        const aria = (node.getAttribute("aria-label") || "").trim();
        if (closeBtnRe.test(aria)) return true;
        if (aria && (/chat|đoạn chat/i.test(aria) || removeMediaRe.test(aria))) {
          return false;
        }
        return Boolean(
          node.querySelector(
            'svg[viewBox="0 0 24 24"] path[d^="M19.884 5.884"]',
          ),
        );
      });

      const seen = new Set<Element>();
      let sawLoading = false;
      let sawRemoved = false;

      for (const btn of buttons) {
        const dialog = findDialog(btn);
        if (!dialog || seen.has(dialog) || !visible(dialog)) continue;
        seen.add(dialog);

        const dialogLabel = (dialog.getAttribute("aria-label") || "").trim();
        if (ignoredDialogRe.test(dialogLabel)) continue;

        if (hasUnavailable(dialog)) {
          sawRemoved = true;
          continue;
        }

        const hasEditor = Array.from(
          dialog.querySelectorAll('[role="textbox"][contenteditable="true"]'),
        ).some((el) => {
          if (!visible(el)) return false;
          const label = [
            el.getAttribute("aria-label"),
            el.getAttribute("aria-placeholder"),
            el.getAttribute("data-placeholder"),
            el.getAttribute("placeholder"),
          ]
            .filter(Boolean)
            .join(" ");
          return editorRe.test(label);
        });
        const hasHeading =
          postHeadingRe.test(dialogLabel) ||
          Array.from(
            dialog.querySelectorAll('h1, h2, h3, [role="heading"]'),
          ).some((h) => visible(h) && postHeadingRe.test(textOf(h)));
        const hasForm = Boolean(dialog.querySelector("form"));

        if (hasEditor || hasHeading || hasForm) {
          return "ready";
        }
        if (
          dialog.querySelector(
            '[role="progressbar"], [data-visualcompletion="loading-state"]',
          ) ||
          textOf(dialog).length < 40
        ) {
          sawLoading = true;
        }
      }

      if (sawLoading) return "loading";
      if (sawRemoved) return "removed";
      return "none";
    },
    { unavailablePhrases: UNAVAILABLE_PHRASES },
  );
}

async function checkPostAvailability(
  page: Page,
  expectedPostId: string,
  isStopped: () => boolean,
): Promise<{ ok: true } | { ok: false; outcome: SgtCommentOutcome }> {
  const currentUrl = page.url();
  const authCode = isAuthUrl(currentUrl);
  if (authCode) {
    return {
      ok: false,
      outcome: {
        status: "paused_for_human",
        error: "Facebook yêu cầu đăng nhập hoặc xác minh Checkpoint/2FA.",
        errorCode: authCode,
        rerollable: false,
      },
    };
  }

  if (expectedPostId) {
    const actualPostId = postIds(currentUrl).postId;
    if (actualPostId !== expectedPostId) {
      return {
        ok: false,
        outcome: {
          status: "not_posted",
          error: `Facebook đã chuyển hướng khỏi bài viết cần bình luận (${currentUrl}).`,
          errorCode: "wrong_post",
          rerollable: true,
        },
      };
    }
  }

  if (isMultiPermalinkUrl(currentUrl)) {
    let stableNoDialogTicks = 0;
    for (let tick = 0; tick < 60; tick += 1) {
      if (isStopped()) {
        return {
          ok: false,
          outcome: {
            status: "not_posted",
            error: "Đã dừng khi đang kiểm tra bài viết.",
            errorCode: "stopped",
            rerollable: false,
          },
        };
      }
      const dialogState = await inspectMultiPermalinkDialog(page);
      if (dialogState === "ready") {
        break;
      }
      if (dialogState === "removed") {
        return {
          ok: false,
          outcome: {
            status: "not_posted",
            error: "Bài viết không còn khả dụng hoặc đã bị gỡ.",
            errorCode: "post_unavailable",
            rerollable: true,
          },
        };
      }
      if (dialogState === "loading") {
        stableNoDialogTicks = 0;
      } else {
        const rendered = await page
          .evaluate(() => {
            const main = document.querySelector('[role="main"]');
            return (
              document.readyState === "complete" &&
              Boolean(
                main &&
                  ((main as HTMLElement).innerText || "").trim().length >= 40,
              )
            );
          })
          .catch(() => false);
        if (rendered) {
          stableNoDialogTicks += 1;
          if (stableNoDialogTicks >= 20) {
            return {
              ok: false,
              outcome: {
                status: "not_posted",
                error:
                  "Không tìm thấy hộp thoại bài viết cho link multi_permalinks (bài có thể đã bị xóa hoặc gỡ).",
                errorCode: "post_removed",
                rerollable: true,
              },
            };
          }
        }
      }
      await sleep(250);
    }
  }

  const bodyText = await page
    .evaluate(() => {
      if (new URL(location.href).searchParams.has("multi_permalinks")) {
        const dialogs = Array.from(document.querySelectorAll('[role="dialog"]'))
          .filter((el) => {
            const label = (el.getAttribute("aria-label") || "").trim();
            return !/^(?:thông báo|notifications?|đoạn chat|chats?|tin nhắn|messages?)$/i.test(
              label,
            );
          });
        if (dialogs.length > 0) {
          return dialogs.map((d) => (d as HTMLElement).innerText || "").join("\n");
        }
      }
      return document.body?.innerText || "";
    })
    .catch(() => "");
  const normalized = normalizeText(bodyText);

  if (UNAVAILABLE_PHRASES.some((phrase) => normalized.includes(phrase))) {
    return {
      ok: false,
      outcome: {
        status: "not_posted",
        error: "Bài viết không còn khả dụng hoặc đã bị xóa.",
        errorCode: "post_unavailable",
        rerollable: true,
      },
    };
  }

  if (COMMENTS_DISABLED_RE.test(bodyText)) {
    return {
      ok: false,
      outcome: {
        status: "not_posted",
        error: "Bài viết đã tắt tính năng bình luận.",
        errorCode: "comments_disabled",
        rerollable: true,
      },
    };
  }

  return { ok: true };
}

async function snapshotCommentLinks(
  page: Page,
  expectedPostId: string,
): Promise<string[]> {
  return page.evaluate((postId) => {
    const getPostId = (rawUrl: string): string => {
      try {
        const parsed = new URL(rawUrl, location.href);
        return (
          /\/(?:posts|permalink)\/(\d+)/i.exec(parsed.pathname)?.[1] ||
          parsed.searchParams.get("multi_permalinks") ||
          parsed.searchParams.get("story_fbid") ||
          parsed.searchParams.get("fbid") ||
          parsed.searchParams.get("post_id") ||
          ""
        );
      } catch {
        return "";
      }
    };
    const anchors = Array.from(
      document.querySelectorAll<HTMLAnchorElement>(
        'a[href*="comment_id"], a[href*="reply_comment_id"]',
      ),
    );
    const urls: string[] = [];
    for (const a of anchors) {
      const href = a.href;
      try {
        const parsed = new URL(href, location.href);
        if (!/(^|\.)facebook\.com$/i.test(parsed.hostname)) continue;
        const cid =
          parsed.searchParams.get("comment_id") ||
          parsed.searchParams.get("reply_comment_id") ||
          "";
        if (!/^\d+$/.test(cid)) continue;
        if (postId && getPostId(parsed.href) !== postId) continue;

        const keep: [string, string][] = [];
        if (!/\/(?:posts|permalink)\/\d+/i.test(parsed.pathname)) {
          for (const p of [
            "multi_permalinks",
            "story_fbid",
            "fbid",
            "post_id",
          ]) {
            const val = parsed.searchParams.get(p);
            if (val) {
              keep.push([p, val]);
              break;
            }
          }
        }
        keep.push(["comment_id", cid]);
        parsed.search = new URLSearchParams(keep).toString();
        parsed.hash = "";
        urls.push(parsed.href);
      } catch {
        continue;
      }
    }
    return urls;
  }, expectedPostId);
}

async function findCommentEditor(page: Page) {
  const requireDialog = isMultiPermalinkUrl(page.url());
  let scope: Page | Locator = page;
  if (requireDialog) {
    const dialogScope = page.locator(
      '[role="dialog"]:not([aria-label="Thông báo" i]):not([aria-label="Notifications" i]):not([aria-label="Đoạn chat" i]):not([aria-label="Chats" i]):not([aria-label="Tin nhắn" i]):not([aria-label="Messages" i])',
    );
    if ((await dialogScope.count()) === 0) {
      return null;
    }
    scope = dialogScope;
  }

  const candidates = scope.locator('[role="textbox"][contenteditable="true"]');
  const count = await candidates.count();
  for (let i = 0; i < count; i += 1) {
    const loc = candidates.nth(i);
    if (!(await loc.isVisible().catch(() => false))) continue;
    const label = await loc
      .evaluate((el) =>
        [
          el.getAttribute("aria-label"),
          el.getAttribute("aria-placeholder"),
          el.getAttribute("data-placeholder"),
          el.getAttribute("placeholder"),
        ]
          .filter(Boolean)
          .join(" "),
      )
      .catch(() => "");
    if (/bình luận dưới tên|viết bình luận|comment as|write a comment/i.test(label)) {
      return loc;
    }
  }
  for (let i = 0; i < count; i += 1) {
    const loc = candidates.nth(i);
    if (!(await loc.isVisible().catch(() => false))) continue;
    const label = await loc
      .evaluate((el) =>
        [
          el.getAttribute("aria-label"),
          el.getAttribute("aria-placeholder"),
          el.getAttribute("data-placeholder"),
        ]
          .filter(Boolean)
          .join(" "),
      )
      .catch(() => "");
    if (/comment|bình luận/i.test(label)) {
      return loc;
    }
  }
  return null;
}

const REMOVE_MEDIA_RE = /remove photo|remove video|xóa ảnh|xóa video|gỡ ảnh|gỡ video/i;
const SUBMIT_LABEL_RE = /^(?:đăng bình luận|post comment|send comment|gửi bình luận|comment|bình luận)$/i;

async function fillCommentText(
  page: Page,
  editor: Locator,
  rawText: string,
): Promise<boolean> {
  const content = rawText.replace(/\r\n/g, "\n").trim();
  if (!content) return true;
  const probe = content.replace(/\s+/g, " ").trim().slice(0, 32);

  await editor.click();
  await humanDelay(250, 550);

  // Strategy 1: Dispatch a paste ClipboardEvent with text/plain.
  // Facebook's Lexical editor preserves newlines and emojis in a single comment.
  await editor.evaluate((el, text) => {
    const node = el as HTMLElement;
    node.focus();
    const selection = window.getSelection();
    if (selection) {
      const range = document.createRange();
      range.selectNodeContents(node);
      range.collapse(false);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    const data = new DataTransfer();
    data.setData("text/plain", text);
    node.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
    node.dispatchEvent(new Event("input", { bubbles: true }));
  }, content);

  await humanDelay(300, 550);

  let currentText = await editor
    .evaluate((el) => ((el as HTMLElement).innerText || el.textContent || "").replace(/\s+/g, " ").trim())
    .catch(() => "");

  if (currentText.includes(probe)) {
    return true;
  }

  // Strategy 2: Line-by-line insertText + Shift+Enter (never sends plain Enter).
  await editor.click();
  await page.keyboard.press("Control+A").catch(() => undefined);
  await page.keyboard.press("Backspace").catch(() => undefined);
  await humanDelay(150, 300);

  const lines = content.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.length > 0) {
      await page.keyboard.insertText(line);
    }
    if (i < lines.length - 1) {
      await page.keyboard.press("Shift+Enter");
      await sleep(90);
    }
  }
  await humanDelay(300, 550);

  currentText = await editor
    .evaluate((el) => ((el as HTMLElement).innerText || el.textContent || "").replace(/\s+/g, " ").trim())
    .catch(() => "");
  return currentText.includes(probe);
}

async function attachMediaToEditorForm(
  page: Page,
  editor: Locator,
  mediaPaths: string[],
  onLog: LogFn,
): Promise<{ ok: true } | { ok: false; error: string; errorCode: string }> {
  const form = editor.locator("xpath=ancestor::form[1]");
  if ((await form.count()) === 0) {
    return {
      ok: false,
      error: "Không tìm thấy <form> của ô bình luận để đính kèm media.",
      errorCode: "media_form_missing",
    };
  }

  let fileInput = form.locator('input[type="file"]').first();
  if ((await fileInput.count()) === 0) {
    const cameraBtn = form
      .locator('button, [role="button"]')
      .filter({ hasText: /photo|ảnh|image|camera|video/i })
      .first();
    const cameraByAria = form
      .locator(
        '[role="button"][aria-label*="ảnh" i], [role="button"][aria-label*="photo" i], [role="button"][aria-label*="video" i], [role="button"][aria-label*="đính kèm" i], [role="button"][aria-label*="attach" i]',
      )
      .first();
    if ((await cameraByAria.count()) > 0 && (await cameraByAria.isVisible().catch(() => false))) {
      await cameraByAria.click().catch(() => undefined);
      await humanDelay(400, 700);
    } else if ((await cameraBtn.count()) > 0 && (await cameraBtn.isVisible().catch(() => false))) {
      await cameraBtn.click().catch(() => undefined);
      await humanDelay(400, 700);
    }
    fileInput = form.locator('input[type="file"]').first();
  }

  if ((await fileInput.count()) === 0) {
    return {
      ok: false,
      error: "Không tìm thấy input đính kèm media trong form bình luận.",
      errorCode: "media_input_not_found",
    };
  }

  // Snapshot existing preview media/remove buttons in the dialog/container before upload
  const before = await editor.evaluate((el, removeSource) => {
    const removeRe = new RegExp(removeSource, "i");
    const root = el.closest('[role="dialog"]') || el.closest("form")?.parentElement || document.body;
    return {
      mediaCount: root.querySelectorAll("img, video").length,
      removeCount: Array.from(root.querySelectorAll('[role="button"], button')).filter((node) => {
        const label = [
          node.getAttribute("aria-label"),
          (node as HTMLElement).innerText,
          node.textContent,
        ]
          .filter(Boolean)
          .join(" ");
        return removeRe.test(label);
      }).length,
    };
  }, REMOVE_MEDIA_RE.source);

  onLog("INFO", `[prepare] Đính kèm ${mediaPaths.length} file media vào form bình luận...`);
  await fileInput.setInputFiles(mediaPaths);

  // Wait up to 20s for preview to appear and upload progressbar to disappear
  for (let tick = 0; tick < 80; tick += 1) {
    await sleep(250);
    const status = await editor.evaluate(
      (el, { beforeMedia, beforeRemove, removeSource }) => {
        const removeRe = new RegExp(removeSource, "i");
        const formEl = el.closest("form");
        const root = el.closest('[role="dialog"]') || formEl?.parentElement || document.body;
        const visible = (node: Element) => (node as HTMLElement).getClientRects?.().length > 0;
        const mediaCount = Array.from(root.querySelectorAll("img, video")).filter(visible).length;
        const removeCount = Array.from(root.querySelectorAll('[role="button"], button')).filter((node) => {
          if (!visible(node)) return false;
          const label = [
            node.getAttribute("aria-label"),
            (node as HTMLElement).innerText,
            node.textContent,
          ]
            .filter(Boolean)
            .join(" ");
          return removeRe.test(label);
        }).length;
        const uploading = Boolean(
          formEl?.querySelector('[role="progressbar"], [aria-valuenow]'),
        );
        return {
          hasPreview: mediaCount > beforeMedia || removeCount > beforeRemove,
          uploading,
        };
      },
      {
        beforeMedia: before.mediaCount,
        beforeRemove: before.removeCount,
        removeSource: REMOVE_MEDIA_RE.source,
      },
    );
    if (status.hasPreview && !status.uploading) {
      await humanDelay(400, 800);
      return { ok: true };
    }
  }

  return {
    ok: false,
    error: "Facebook chưa hiển thị preview ảnh/video đính kèm sau 20 giây.",
    errorCode: "media_timeout",
  };
}

async function findSubmitButton(editor: Locator): Promise<Locator | null> {
  const form = editor.locator("xpath=ancestor::form[1]");
  const scope = (await form.count()) > 0 ? form : editor.locator("xpath=ancestor::*[@role='dialog'][1]");

  const focused = scope.locator('#focused-state-composer-submit [role="button"]');
  if ((await focused.count()) > 0 && (await focused.first().isVisible().catch(() => false))) {
    return focused.first();
  }

  const buttons = scope.locator('[role="button"], button');
  const count = await buttons.count();
  for (let i = count - 1; i >= 0; i -= 1) {
    const btn = buttons.nth(i);
    if (!(await btn.isVisible().catch(() => false))) continue;
    const aria = (await btn.getAttribute("aria-label").catch(() => "")) || "";
    if (SUBMIT_LABEL_RE.test(aria.trim())) {
      return btn;
    }
  }
  return null;
}

export async function clearCommentDraft(page: Page): Promise<void> {
  try {
    const editor = await findCommentEditor(page);
    if (editor) {
      await editor.click({ timeout: 2000 }).catch(() => undefined);
      await page.keyboard.press("Control+A").catch(() => undefined);
      await page.keyboard.press("Backspace").catch(() => undefined);
    }
    const removeButtons = page.locator(
      '[aria-label*="Remove photo" i], [aria-label*="Remove video" i], [aria-label*="Xóa ảnh" i], [aria-label*="Gỡ ảnh" i]',
    );
    const n = await removeButtons.count();
    for (let i = n - 1; i >= 0; i -= 1) {
      await removeButtons.nth(i).click({ timeout: 1500 }).catch(() => undefined);
    }
  } catch {
    // Best-effort draft cleanup
  }
}

export async function executeSgtComment(
  page: Page,
  input: SgtCommentInput,
  onLog: LogFn,
  isStopped: () => boolean,
): Promise<SgtCommentOutcome> {
  const expectedPostId = input.postId || postIds(input.postUrl).postId;
  const minDelay = input.minDelayMs ?? 1200;
  const maxDelay = input.maxDelayMs ?? 2500;

  // Phase 1: check
  onLog("INFO", `[check] Kiểm tra bài viết ${input.postUrl}`);
  await humanDelay(minDelay, maxDelay);
  if (isStopped()) {
    return { status: "not_posted", error: "Đã dừng trước khi bình luận", rerollable: false };
  }

  const avail = await checkPostAvailability(page, expectedPostId, isStopped);
  if (!avail.ok) {
    return avail.outcome;
  }

  const editor = await findCommentEditor(page);
  if (!editor) {
    return {
      status: "not_posted",
      error: "Không tìm thấy ô nhập bình luận trên bài viết.",
      errorCode: "editor_not_found",
      rerollable: true,
    };
  }

  // Phase 2: prepare
  onLog("INFO", "[prepare] Điền nội dung bình luận" + (input.mediaPaths?.length ? " + media" : ""));
  const existingLinks = new Set(await snapshotCommentLinks(page, expectedPostId));

  const trimmedContent = input.content.replace(/\r\n/g, "\n").trim();
  const probe = trimmedContent.replace(/\s+/g, " ").trim().slice(0, 32);
  if (trimmedContent) {
    const filled = await fillCommentText(page, editor, trimmedContent);
    if (!filled) {
      await clearCommentDraft(page);
      return {
        status: "not_posted",
        error: "Không điền được đầy đủ nội dung vào ô bình luận.",
        errorCode: "paste_failed",
        rerollable: false,
      };
    }
  }

  if (input.mediaPaths && input.mediaPaths.length > 0) {
    const attached = await attachMediaToEditorForm(page, editor, input.mediaPaths, onLog);
    if (!attached.ok) {
      await clearCommentDraft(page);
      return {
        status: "not_posted",
        error: attached.error,
        errorCode: attached.errorCode,
        rerollable: false,
      };
    }
    // Verify text wasn't dropped when Facebook updated the composer after media attach
    if (probe) {
      const stillHasText = await editor
        .evaluate((el) => ((el as HTMLElement).innerText || el.textContent || "").replace(/\s+/g, " ").trim())
        .then((t) => t.includes(probe))
        .catch(() => false);
      if (!stillHasText) {
        await clearCommentDraft(page);
        return {
          status: "not_posted",
          error: "Nội dung bình luận bị mất sau khi đính kèm media.",
          errorCode: "paste_lost",
          rerollable: false,
        };
      }
    }
  }

  if (isStopped()) {
    await clearCommentDraft(page);
    return { status: "not_posted", error: "Đã dừng giữa chừng, đã xóa nháp.", rerollable: false };
  }

  // Phase 3: submit
  onLog("INFO", "[submit] Gửi bình luận và theo dõi link comment_id...");
  const submitBtn = await findSubmitButton(editor);
  if (!submitBtn) {
    return {
      status: "not_posted",
      error: "Không tìm thấy nút Đăng bình luận trong form comment.",
      errorCode: "no_send_button",
      rerollable: false,
    };
  }
  const disabled = await submitBtn.getAttribute("aria-disabled").catch(() => null);
  if (disabled === "true") {
    return {
      status: "not_posted",
      error: "Nút Đăng bình luận đang bị khóa (aria-disabled=true).",
      errorCode: "send_disabled",
      rerollable: false,
    };
  }
  await submitBtn.click();

  // Poll DOM up to ~20s for the newly created comment link
  let foundUrl = "";
  for (let tick = 0; tick < 20; tick += 1) {
    if (isStopped()) {
      return {
        status: "uncertain",
        error: "Đã dừng ngay sau khi gửi bình luận; cần kiểm tra lại trên Facebook.",
        errorCode: "stopped_after_submit",
        rerollable: false,
      };
    }
    await humanDelay(900, 1200);
    const current = await snapshotCommentLinks(page, expectedPostId);
    const added = current.find((url) => !existingLinks.has(url));
    if (added) {
      foundUrl = added;
      break;
    }
  }

  if (!foundUrl) {
    return {
      status: "uncertain",
      error: "Đã bấm gửi nhưng chưa bắt được link comment_id mới. Vui lòng kiểm tra trên Facebook.",
      errorCode: "comment_link_not_found",
      rerollable: false,
    };
  }

  const invalidReason = checkCommentLink(foundUrl, input.postUrl);
  if (invalidReason) {
    return {
      status: "uncertain",
      commentUrl: foundUrl,
      error: invalidReason,
      errorCode: "invalid_comment_link",
      rerollable: false,
    };
  }

  onLog("INFO", `[posted] Bắt được link comment hợp lệ: ${foundUrl}`);
  return {
    status: "posted",
    commentUrl: foundUrl,
    rerollable: false,
  };
}
