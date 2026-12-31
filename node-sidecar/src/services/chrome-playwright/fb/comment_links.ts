// Ported from sgt_gb_task_extension_dual/comment_links.js
const URL_RE = /https?:\/\/[^\s<>"']+/i;
const DIGITS = /^\d+$/;

export interface FbPostIds {
  groupId: string;
  postId: string;
}

export function firstUrl(text: string | null | undefined): string {
  const match = URL_RE.exec(String(text || ""));
  return (match?.[0] || "").replace(/[.,;:!?)\]}>]+$/, "");
}

function parseFbUrl(url: string): URL | null {
  try {
    const parsed = new URL(firstUrl(url));
    return /(^|\.)facebook\.com$/i.test(parsed.hostname) ? parsed : null;
  } catch {
    return null;
  }
}

function firstNumber(params: URLSearchParams, ...keys: string[]): string {
  for (const key of keys) {
    for (const value of params.getAll(key)) {
      const trimmed = String(value || "").trim();
      if (DIGITS.test(trimmed)) return trimmed;
    }
  }
  return "";
}

export function postIds(url: string): FbPostIds {
  const parsed = parseFbUrl(url);
  if (!parsed) return { groupId: "", postId: "" };
  const group = /\/groups\/([^/?#]+)/i.exec(parsed.pathname);
  const post = /\/(?:posts|permalink)\/(\d+)/i.exec(parsed.pathname);
  return {
    groupId: group ? decodeURIComponent(group[1]) : "",
    postId: post
      ? post[1]
      : firstNumber(
          parsed.searchParams,
          "multi_permalinks",
          "story_fbid",
          "fbid",
          "post_id",
        ),
  };
}

export function commentId(url: string): string {
  const parsed = parseFbUrl(url);
  return parsed
    ? firstNumber(parsed.searchParams, "comment_id", "reply_comment_id")
    : "";
}

/**
 * Returns "" when the comment link belongs to the GB post, otherwise the Vietnamese error reason.
 */
export function checkCommentLink(commentUrl: string, gbPostUrl: string): string {
  const url = firstUrl(commentUrl);
  if (!url) return "Chưa có link comment (phải bắt đầu bằng http:// hoặc https://).";
  if (!parseFbUrl(url)) return "Link comment phải là link Facebook.";
  if (!commentId(url)) {
    return "Link này không có comment_id: đây là link bài, không phải link comment. Bấm vào thời gian của comment rồi copy link.";
  }
  const comment = postIds(url);
  const gb = postIds(gbPostUrl);
  if (!gb.postId) return "Link bài GB của task không đọc được ID bài.";
  if (!comment.postId) {
    return "Link comment không có ID bài (posts/<ID> hoặc multi_permalinks=<ID>).";
  }
  if (comment.postId !== gb.postId) {
    return `Comment này nằm ở bài khác (ID bài ${comment.postId}), không phải bài GB của task (ID bài ${gb.postId}).`;
  }
  if (
    DIGITS.test(comment.groupId) &&
    DIGITS.test(gb.groupId) &&
    comment.groupId !== gb.groupId
  ) {
    return `Comment này nằm ở group khác (${comment.groupId}), không phải group của bài GB (${gb.groupId}).`;
  }
  return "";
}
