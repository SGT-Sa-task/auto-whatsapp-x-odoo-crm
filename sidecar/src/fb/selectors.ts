import type { Locator, Page } from "playwright-core";

export type LocatorScope = Page | Locator;

/**
 * Centralized Playwright locator factories for Facebook (supports English and Vietnamese UI).
 *
 * Hybrid convention:
 * - Semantic Playwright APIs (`getByRole`, `.or()`) for interactive controls.
 * - CSS `locator(...)` only for structural/custom attributes (`div[role="feed"]`,
 *   `[aria-posinset]`, `[data-ad-rendering-role]`, `input[name=...]`).
 * - Unverified selectors return `null` with an explicit `// TODO:` comment (never guess).
 */
export const fbLocators = {
  dialog: (scope: LocatorScope): Locator => scope.getByRole("dialog").first(),

  // --- Guard / Auth ---
  loginInputs: (scope: LocatorScope): Locator =>
    scope.locator('input[name="email"], input[name="pass"]'),

  // --- Basic Actions (`actions.ts`) ---
  likeButton: (scope: LocatorScope): Locator =>
    scope.getByRole("button", { name: /^(like|thích)$/i }).first(),

  commentBox: (scope: LocatorScope): Locator =>
    scope
      .getByRole("textbox", { name: /comment|bình luận/i })
      .or(scope.locator('[contenteditable="true"][aria-label*="comment" i]'))
      .or(scope.locator('[contenteditable="true"][aria-label*="bình luận" i]'))
      .first(),

  composerTrigger: (scope: LocatorScope): Locator =>
    scope
      .getByRole("button", {
        name: /what's on your mind|bạn đang nghĩ gì|write something|viết gì đó/i,
      })
      .first(),

  dialogTextbox: (scope: LocatorScope): Locator =>
    scope
      .getByRole("dialog")
      .locator('[role="textbox"][contenteditable="true"]')
      .first(),

  dialogSubmitPost: (scope: LocatorScope): Locator =>
    scope
      .getByRole("dialog")
      .getByRole("button", { name: /^(post|đăng)$/i })
      .first(),

  joinGroupButton: (scope: LocatorScope): Locator =>
    scope.getByRole("button", { name: /join group|tham gia nhóm/i }).first(),

  // --- FB Auto Share (`share_latest.ts`, confirmed from me/CONTEXT.md) ---
  feedContainers: (scope: LocatorScope): Locator =>
    scope.locator('div[role="feed"]'),

  posinsetPosts: (scope: LocatorScope): Locator =>
    scope.locator("[aria-posinset]"),

  shareLikeButton: (scope: LocatorScope): Locator =>
    scope
      .locator('[role="button"]:has([data-ad-rendering-role="like_button"])')
      .or(scope.locator('[data-ad-rendering-role="like_button"]'))
      .first(),

  shareButton: (scope: LocatorScope): Locator =>
    scope
      .getByRole("button", { name: /(share|chia sẻ)(\s|$)/i })
      .or(
        scope.locator(
          '[role="button"]:has([data-ad-rendering-role="share_button"])',
        ),
      )
      .first(),

  shareNowButton: (scope: LocatorScope): Locator =>
    scope.getByRole("button", { name: /^(share now|chia sẻ ngay)/i }).first(),

  audiencePickerButton: (scope: LocatorScope): Locator =>
    scope
      .getByRole("button", {
        name: /(edit privacy|chỉnh sửa quyền riêng tư)/i,
      })
      .first(),

  publicAudienceOption: (scope: LocatorScope): Locator =>
    scope
      .locator('label:has(input[type="radio"])')
      .filter({ hasText: /public|công khai/i })
      .first(),

  audienceDoneButton: (scope: LocatorScope): Locator =>
    scope.getByRole("button", { name: /(done|xong)/i }).first(),

  dialogPublicIndicator: (scope: LocatorScope): Locator =>
    scope.getByRole("button", { name: /(public|công khai)/i }).first(),
} as const;
