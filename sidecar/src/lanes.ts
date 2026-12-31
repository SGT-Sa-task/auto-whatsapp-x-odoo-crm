export type TaskLane = "facebook" | "crm_lead";

const FACEBOOK_HOSTS = ["facebook.com", "fb.com", "messenger.com"];

/**
 * Resolves the execution lane for `open_manual`.
 * Explicit `lane` always wins; otherwise non-Facebook URLs (e.g. web.whatsapp.com)
 * route to `crm_lead` so they never block Facebook tasks.
 */
export function resolveOpenManualLane(
  lane?: TaskLane,
  url?: string,
): TaskLane {
  if (lane === "facebook" || lane === "crm_lead") {
    return lane;
  }
  const raw = (url ?? "").trim();
  if (!raw) {
    return "facebook";
  }
  try {
    const host = new URL(raw).hostname.toLowerCase();
    const isFb = FACEBOOK_HOSTS.some(
      (h) => host === h || host.endsWith(`.${h}`),
    );
    return isFb ? "facebook" : "crm_lead";
  } catch {
    return "facebook";
  }
}

/**
 * Returns true if an unassigned tab is blank and safe to claim for a lane
 * without hijacking a user-opened tab.
 */
export function isClaimableBlankUrl(url: string): boolean {
  const normalized = (url ?? "").trim().toLowerCase();
  return (
    normalized === "" ||
    normalized === "about:blank" ||
    normalized.startsWith("chrome://newtab")
  );
}
