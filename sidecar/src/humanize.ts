import type { Locator, Page } from "playwright-core";

/**
 * Human-like timing and interaction helpers for Chrome automation.
 */

export function randomInt(min: number, max: number): number {
  const low = Math.ceil(Math.min(min, max));
  const high = Math.floor(Math.max(min, max));
  return Math.floor(Math.random() * (high - low + 1)) + low;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

export async function humanDelay(minMs = 800, maxMs = 2200): Promise<number> {
  const duration = randomInt(minMs, maxMs);
  await sleep(duration);
  return duration;
}

/**
 * Types text character-by-character with randomized keystroke delays.
 * Uses Shift+Enter for newlines so rich editors (e.g. Facebook comments)
 * insert a line break instead of submitting the form.
 */
export async function humanType(
  locator: Locator,
  text: string,
  minKeyMs = 45,
  maxKeyMs = 135,
): Promise<void> {
  await locator.click();
  await humanDelay(250, 600);
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.length > 0) {
      await locator.pressSequentially(line, {
        delay: randomInt(minKeyMs, maxKeyMs),
      });
    }
    if (i < lines.length - 1) {
      await locator.press("Shift+Enter");
      await humanDelay(80, 180);
    }
  }
}

/**
 * Scrolls the page smoothly in human-like increments.
 */
export async function humanScroll(page: Page, steps = 3): Promise<void> {
  for (let i = 0; i < steps; i++) {
    const deltaY = randomInt(260, 620);
    await page.mouse.wheel(0, deltaY);
    await humanDelay(700, 1600);
  }
}
