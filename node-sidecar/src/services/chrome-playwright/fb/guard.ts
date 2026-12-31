import type { Page } from "playwright-core";
import { fbLocators } from "./selectors.js";

/**
 * Checks whether Facebook is currently showing Login, 2FA, Checkpoint, or CAPTCHA.
 * Returns a human-readable reason if manual intervention is required, otherwise null.
 */
export async function detectHumanIntervention(page: Page): Promise<string | null> {
  const url = page.url().toLowerCase();

  if (url.includes("checkpoint")) {
    return "Facebook checkpoint detected. Please verify manually in Chrome.";
  }
  if (url.includes("two_factor") || url.includes("two-factor")) {
    return "Facebook 2FA verification required. Please complete it in Chrome.";
  }
  if (url.includes("/login") || url.includes("login.php")) {
    return "Facebook login required. Please sign in manually in Chrome.";
  }

  const loginInputs = await fbLocators.loginInputs(page).count();
  if (loginInputs > 0) {
    return "Facebook login form detected. Please sign in manually in Chrome.";
  }

  return null;
}

export interface GuardHooks {
  isStopped: () => boolean;
  onPause: (reason: string, url: string) => void;
  waitForResumeOrStop: () => Promise<"resume" | "stop">;
  onLog: (level: "INFO" | "WARN" | "ERROR", message: string) => void;
}

/**
 * Ensures the Facebook session is active, pausing for human action if Login/2FA/Checkpoint appears.
 * Returns true if session is ready to proceed, false if stopped/aborted.
 */
export async function ensureActiveSession(page: Page, hooks: GuardHooks): Promise<boolean> {
  while (!hooks.isStopped()) {
    const reason = await detectHumanIntervention(page);
    if (!reason) {
      return true;
    }

    hooks.onLog("WARN", `Pausing for human intervention: ${reason}`);
    hooks.onPause(reason, page.url());

    const decision = await hooks.waitForResumeOrStop();
    if (decision !== "resume" || hooks.isStopped()) {
      return false;
    }

    await page.waitForLoadState("domcontentloaded").catch(() => undefined);
  }

  return false;
}
