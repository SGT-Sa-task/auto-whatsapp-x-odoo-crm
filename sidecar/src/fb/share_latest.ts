import crypto from "node:crypto";
import type { Locator, Page } from "playwright-core";
import { humanDelay, humanScroll } from "../humanize.js";
import type { ActionLogger } from "./actions.js";
import { fbLocators } from "./selectors.js";

export interface FbShareLatestInput {
  fanpageUrl: string;
  minDelayMs?: number;
  maxDelayMs?: number;
}

export interface FbShareLatestOutcome {
  status: "success" | "error" | "stopped";
  postUrl: string | null;
  sharedPostUrl: string | null;
  postKey: string | null;
  liked: boolean;
  shared: boolean;
  audiencePublicVerified: boolean;
  error: string | null;
  errorCode: string | null;
}

const POST_LINK_PATTERNS = [
  /\/posts\//i,
  /\/permalink\//i,
  /\/reel\//i,
  /\/videos\//i,
  /\/photos?\//i,
  /story_fbid=/i,
  /photo\.php/i,
  /permalink\.php/i,
  /watch\/?\?v=/i,
];

const KEEP_QUERY_PARAMS = new Set(["story_fbid", "id", "fbid", "v", "set"]);

const ALREADY_LIKED_LABEL_PATTERNS = [/^remove\s+like\b/i, /^bỏ\s+thích\b/i];

const GRAPHQL_PERMALINK_URL_RE =
  /"url"\s*:\s*"(https:(?:\\\/|\/){2}(?:www\.)?facebook\.com(?:\\\/|\/)permalink\.php\?[^"]+)"/i;

const GRAPHQL_FB_URL_RE =
  /"url"\s*:\s*"(https:(?:\\\/|\/){2}(?:www\.)?facebook\.com(?:\\\/|\/)[^"]+)"/i;

const returnFalse = () => false;

/**
 * Checks whether a Facebook Like button indicates the post is already liked.
 * Handles both `aria-pressed="true"` and `aria-label="Remove Like..."` / `"Bỏ thích..."`.
 */
export function isAlreadyLikedButton(
  ariaPressed: string | null | undefined,
  ariaLabel: string | null | undefined,
): boolean {
  if (ariaPressed === "true") {
    return true;
  }
  const label = (ariaLabel ?? "").trim();
  if (!label) {
    return false;
  }
  return ALREADY_LIKED_LABEL_PATTERNS.some((pattern) => pattern.test(label));
}

/**
 * Matches the Facebook GraphQL response created when a post is shared.
 */
export function isComposerStoryCreateResponse(
  url: string,
  method: string,
  status: number,
  postData: string | null | undefined,
): boolean {
  return (
    url.includes("/api/graphql/") &&
    method.toUpperCase() === "POST" &&
    status === 200 &&
    (postData ?? "").includes("ComposerStoryCreateMutation")
  );
}

/**
 * Extracts and unescapes the newly created shared post URL from a GraphQL response body.
 */
export function extractSharedPostUrlFromGraphql(
  responseText: string,
): string | null {
  const match =
    responseText.match(GRAPHQL_PERMALINK_URL_RE) ??
    responseText.match(GRAPHQL_FB_URL_RE);
  if (!match?.[1]) {
    return null;
  }

  const raw = match[1];
  try {
    return JSON.parse(`"${raw}"`) as string;
  } catch {
    return raw.replace(/\\\//g, "/");
  }
}

/**
 * Normalizes a Facebook post URL by removing tracking query params.
 */
export function normalizeSharePostUrl(
  rawHref: string,
  baseUrl = "https://www.facebook.com",
): string | null {
  const trimmed = rawHref.trim();
  if (
    !trimmed ||
    trimmed.startsWith("#") ||
    trimmed.startsWith("javascript:")
  ) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed, baseUrl);
  } catch {
    return null;
  }

  if (!parsed.hostname.includes("facebook.com")) {
    return null;
  }

  const kept = new URLSearchParams();
  for (const [key, value] of parsed.searchParams.entries()) {
    if (KEEP_QUERY_PARAMS.has(key.toLowerCase())) {
      kept.set(key, value);
    }
  }

  parsed.hash = "";
  parsed.search = kept.toString();
  return parsed.toString();
}

/**
 * Extracts a stable deduplication key from a normalized Facebook post URL.
 */
export function extractPostKeyFromUrl(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }

  const storyFbid = parsed.searchParams.get("story_fbid");
  if (storyFbid) return `fb:story:${storyFbid}`;

  const fbid = parsed.searchParams.get("fbid");
  if (fbid) return `fb:fbid:${fbid}`;

  const videoId = parsed.searchParams.get("v");
  if (videoId) return `fb:video:${videoId}`;

  const pathMatch = parsed.pathname.match(
    /\/(posts|permalink|reel|videos|photos)\/([^/?#]+)/i,
  );
  if (pathMatch) {
    return `fb:${pathMatch[1].toLowerCase()}:${pathMatch[2]}`;
  }

  const cleanedPath = parsed.pathname.replace(/\/+$/, "");
  if (cleanedPath && cleanedPath !== "/") {
    return `fb:path:${cleanedPath}`;
  }

  return null;
}

/**
 * Fallback deterministic post key when Facebook does not expose a permalink.
 */
export function fallbackPostKeyFromText(
  fanpageUrl: string,
  snippet: string,
): string {
  const normalized = `${fanpageUrl.trim().toLowerCase()}|${snippet
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200)}`;
  const hash = crypto
    .createHash("sha256")
    .update(normalized)
    .digest("hex")
    .slice(0, 16);
  return `fb:hash:${hash}`;
}

async function extractPostSnippet(post: Locator): Promise<string> {
  try {
    return await post.evaluate((el) => {
      const text = (el as HTMLElement).innerText || "";
      return text.slice(0, 400);
    });
  } catch {
    return "";
  }
}

async function extractBestPostUrl(
  post: Locator,
  fanpageUrl: string,
): Promise<string | null> {
  try {
    const hrefs = await post.evaluate((el) => {
      const anchors = Array.from(el.querySelectorAll("a[href]"));
      return anchors
        .map((a) => a.getAttribute("href") || "")
        .filter(Boolean)
        .slice(0, 40);
    });

    for (const href of hrefs) {
      if (POST_LINK_PATTERNS.some((pattern) => pattern.test(href))) {
        const normalized = normalizeSharePostUrl(href, fanpageUrl);
        if (normalized) return normalized;
      }
    }
  } catch {
    // Ignore link extraction failures and fall back to snippet hash.
  }
  return null;
}

/**
 * Finds the latest non-pinned post based on the surveyed FB feed layout:
 * - Type 1 (no pinned post): `div[role="feed"]` count === 0 -> first `[aria-posinset]` on page.
 * - Type 2 (has pinned post): `div[role="feed"]` count >= 2 -> first `[aria-posinset]` in 2nd `div[role="feed"]`.
 */
async function findLatestPostByFeedLayout(
  page: Page,
  log: ActionLogger,
): Promise<{
  post: Locator | null;
  errorCode: string | null;
  error: string | null;
}> {
  const feeds = fbLocators.feedContainers(page);
  const feedCount = await feeds.count().catch(() => 0);

  log("INFO", `Detected div[role="feed"] count = ${feedCount}`);

  let targetPost: Locator;

  if (feedCount === 0) {
    // Type 1: no pinned posts
    targetPost = fbLocators.posinsetPosts(page).first();
  } else if (feedCount >= 2) {
    // Type 2: pinned posts exist in the first feed; newest regular post is first item of 2nd feed
    targetPost = fbLocators.posinsetPosts(feeds.nth(1)).first();
  } else {
    // feedCount === 1 is not documented in CONTEXT.md; stop instead of guessing.
    return {
      post: null,
      errorCode: "unexpected_feed_layout",
      error:
        'Phát hiện 1 thẻ div[role="feed"] (chưa khớp khảo sát 0 = không ghim hoặc >= 2 = có ghim). TODO: kiểm tra DOM thực tế của Fanpage này.',
    };
  }

  try {
    await targetPost.waitFor({ state: "visible", timeout: 15000 });
    return { post: targetPost, errorCode: null, error: null };
  } catch {
    return {
      post: null,
      errorCode: "post_not_found",
      error: `Không tìm thấy phần tử [aria-posinset] hiển thị (feedCount=${feedCount}).`,
    };
  }
}

async function resolveLikeButton(post: Locator): Promise<Locator | null> {
  const likeBtn = fbLocators.shareLikeButton(post);
  if ((await likeBtn.count().catch(() => 0)) > 0) {
    return likeBtn;
  }
  return null;
}

/**
 * Ensures the Share dialog audience is set to Public / Công khai.
 * Throws if it cannot switch to or verify Public so the caller never shares with the wrong privacy.
 */
async function ensurePublicAudience(
  page: Page,
  log: ActionLogger,
): Promise<void> {
  const publicBadge = fbLocators.dialogPublicIndicator(page);
  if (await publicBadge.isVisible().catch(() => false)) {
    log("INFO", "Share audience is already set to Public.");
    return;
  }

  const picker = fbLocators.audiencePickerButton(page);
  log("INFO", "Opening share audience picker to select Public...");
  await picker.click({ timeout: 10000 });
  await humanDelay(1000, 1800);

  const publicOption = fbLocators.publicAudienceOption(page);
  await publicOption.click({ timeout: 10000 });
  await humanDelay(400, 800);

  const doneBtn = fbLocators.audienceDoneButton(page);
  await doneBtn.click({ timeout: 10000 });
  await humanDelay(400, 800);

  await publicBadge.waitFor({ state: "visible", timeout: 10000 });
  log("INFO", "Verified share audience is now set to Public.");
}

/**
 * Finds the latest non-pinned post using the surveyed feed layout, likes it if not already liked,
 * clicks Share, ensures Public audience (once TODO selectors are provided), clicks Share now,
 * and captures the newly created shared post URL from `ComposerStoryCreateMutation`.
 */
export async function executeFbShareLatest(
  page: Page,
  input: FbShareLatestInput,
  log: ActionLogger,
  isStopped: () => boolean,
): Promise<FbShareLatestOutcome> {
  const minMs = Math.max(300, input.minDelayMs ?? 1200);
  const maxMs = Math.max(minMs, input.maxDelayMs ?? 2500);

  const emptyOutcome = (
    status: FbShareLatestOutcome["status"],
    errorCode: string | null,
    error: string | null,
  ): FbShareLatestOutcome => ({
    status,
    postUrl: null,
    sharedPostUrl: null,
    postKey: null,
    liked: false,
    shared: false,
    audiencePublicVerified: false,
    error,
    errorCode,
  });

  await humanScroll(page, 1);
  await humanDelay(minMs, maxMs);

  if (isStopped()) {
    return emptyOutcome("stopped", "stopped", "Stopped by user");
  }

  log("INFO", "Locating latest non-pinned post via div[role='feed'] layout...");
  const { post, errorCode, error } = await findLatestPostByFeedLayout(
    page,
    log,
  );
  if (!post) {
    return emptyOutcome("error", errorCode ?? "post_not_found", error);
  }

  await post.scrollIntoViewIfNeeded().catch(() => undefined);
  await humanDelay(400, 800);

  const postUrl = await extractBestPostUrl(post, input.fanpageUrl);
  const snippet = await extractPostSnippet(post);
  const postKey =
    (postUrl && extractPostKeyFromUrl(postUrl)) ||
    fallbackPostKeyFromText(input.fanpageUrl, snippet);

  log(
    "INFO",
    `Selected latest post (key=${postKey}, url=${postUrl ?? "unknown"})`,
  );

  // Step 2: Like post if not already liked.
  let liked = false;
  const likeBtn = await resolveLikeButton(post);
  if (likeBtn && (await likeBtn.isVisible().catch(returnFalse))) {
    const likeLabel = (await likeBtn.getAttribute("aria-label")) ?? "";
    const isLiked = /(^remove like|bỏ thích)/i.test(likeLabel);

    if (isLiked) {
      log(
        "INFO",
        `Post is already liked (aria-label=${likeLabel ?? "null"}); skipping Like click.`,
      );
    } else {
      await likeBtn.click();
      liked = true;
      log("INFO", "Liked the latest post.");
      await humanDelay(minMs, maxMs);
    }
  } else {
    log("WARN", "Like button not found on selected post; continuing to Share.");
  }

  if (isStopped()) {
    return {
      status: "stopped",
      postUrl,
      sharedPostUrl: null,
      postKey,
      liked,
      shared: false,
      audiencePublicVerified: false,
      error: "Stopped by user",
      errorCode: "stopped",
    };
  }

  // Step 3: Click Share button to open Share dialog.
  const shareBtn = fbLocators.shareButton(post);
  if (!(await shareBtn.isVisible().catch(returnFalse))) {
    return {
      status: "error",
      postUrl,
      sharedPostUrl: null,
      postKey,
      liked,
      shared: false,
      audiencePublicVerified: false,
      error: "Share button is not visible on the selected post.",
      errorCode: "share_button_not_found",
    };
  }

  log("INFO", "Clicking Share button...");
  await shareBtn.click();
  await humanDelay(900, 1600);

  // Step 3b: Ensure audience is Public before sharing.
  let audiencePublicVerified = false;
  try {
    await ensurePublicAudience(page, log);
    audiencePublicVerified = true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log("ERROR", `Failed to ensure Public audience: ${message}`);
    return {
      status: "error",
      postUrl,
      sharedPostUrl: null,
      postKey,
      liked,
      shared: false,
      audiencePublicVerified: false,
      error: `Không thể chuyển quyền riêng tư sang Công khai: ${message}`,
      errorCode: "audience_error",
    };
  }

  if (isStopped()) {
    return {
      status: "stopped",
      postUrl,
      sharedPostUrl: null,
      postKey,
      liked,
      shared: false,
      audiencePublicVerified,
      error: "Stopped by user",
      errorCode: "stopped",
    };
  }

  // Step 4: Click "Share now / Chia sẻ ngay" and capture sharedPostUrl from GraphQL.
  const shareNowBtn = fbLocators.shareNowButton(page);

  if (!(await shareNowBtn.isVisible().catch(returnFalse))) {
    return {
      status: "error",
      postUrl,
      sharedPostUrl: null,
      postKey,
      liked,
      shared: false,
      audiencePublicVerified,
      error: "Share confirm button not visible with configured selector.",
      errorCode: "share_confirm_not_found",
    };
  }

  log(
    "INFO",
    "Clicking Share confirm and waiting for ComposerStoryCreateMutation...",
  );
  const graphqlResponsePromise = page
    .waitForResponse(
      (res) =>
        isComposerStoryCreateResponse(
          res.url(),
          res.request().method(),
          res.status(),
          res.request().postData(),
        ),
      { timeout: 20000 },
    )
    .catch(() => null);

  const [graphqlRes] = await Promise.all([
    graphqlResponsePromise,
    shareNowBtn.click(),
  ]);

  let sharedPostUrl: string | null = null;
  if (graphqlRes) {
    try {
      const body = await graphqlRes.text();
      sharedPostUrl = extractSharedPostUrlFromGraphql(body);
      if (sharedPostUrl) {
        log("INFO", `Captured shared post URL: ${sharedPostUrl}`);
      } else {
        log(
          "WARN",
          "Received ComposerStoryCreateMutation response, but could not extract a post URL via regex.",
        );
      }
    } catch {
      log("WARN", "Failed to read ComposerStoryCreateMutation response body.");
    }
  } else {
    log(
      "WARN",
      "Did not capture ComposerStoryCreateMutation GraphQL response within 20s.",
    );
  }

  log("INFO", "Confirmed share action.");
  await humanDelay(minMs, maxMs);

  return {
    status: "success",
    postUrl,
    sharedPostUrl,
    postKey,
    liked,
    shared: true,
    audiencePublicVerified,
    error: null,
    errorCode: null,
  };
}
