import fs from "node:fs";
import path from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright-core";

export interface LaunchBrowserOptions {
  executablePath?: string;
  offscreen?: boolean;
}

export interface LaunchedBrowser {
  context: BrowserContext;
  page: Page;
  userDataDir: string;
}

/**
 * Launches a real Google Chrome instance using a persistent user-data-dir.
 */
export async function launchProfileBrowser(
  userDataDir: string,
  options: LaunchBrowserOptions = {},
): Promise<LaunchedBrowser> {
  if (!userDataDir || typeof userDataDir !== "string") {
    throw new Error("userDataDir is required");
  }

  const resolvedDir = path.resolve(userDataDir);
  fs.mkdirSync(resolvedDir, { recursive: true });

  // const windowPosition = options.offscreen ? "-32000,-32000" : "80,60";
  const windowPosition = "80,60";
  const args = [
    "--disable-blink-features=AutomationControlled",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
    "--disable-background-timer-throttling",
    "--disable-ipc-flooding-protection",
    "--window-size=960,720",
    `--window-position=${windowPosition}`,
  ];

  const launchOptions: Parameters<typeof chromium.launchPersistentContext>[1] =
    {
      headless: false,
      viewport: null,
      ignoreDefaultArgs: ["--enable-automation"],
      args,
    };

  if (options.executablePath) {
    launchOptions.executablePath = options.executablePath;
  } else {
    launchOptions.channel = "chrome";
  }

  const context = await chromium.launchPersistentContext(
    resolvedDir,
    launchOptions,
  );
  const pages = context.pages();
  const page = pages.length > 0 ? pages[0] : await context.newPage();

  return { context, page, userDataDir: resolvedDir };
}

export async function moveWindowToFront(
  context: BrowserContext,
  page: Page,
): Promise<void> {
  try {
    const cdp = await context.newCDPSession(page);
    const { windowId } = (await cdp.send("Browser.getWindowForTarget")) as {
      windowId: number;
    };
    await cdp.send("Browser.setWindowBounds", {
      windowId,
      bounds: {
        left: 80,
        top: 60,
        width: 960,
        height: 720,
        windowState: "normal",
      },
    });
    await cdp.detach().catch(() => undefined);
    await page.bringToFront();
  } catch {
    // Ignore if target/window is already closed or unsupported
  }
}
