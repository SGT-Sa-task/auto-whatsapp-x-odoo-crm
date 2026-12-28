import type { Page } from "playwright-core";
import { humanDelay } from "../humanize.js";
import { buildWaSendUrl, isValidWaPhone, normalizeWaPhone } from "./phone.js";
import { WA_SELECTORS } from "./selectors.js";

export interface WaSendTextInput {
  phone: string;
  text: string;
}

export interface WaSendTextResult {
  status: "sent" | "error";
  normalizedPhone?: string;
  error?: string;
  errorCode?:
    | "invalid_phone"
    | "empty_text"
    | "not_logged_in"
    | "invalid_number"
    | "timeout"
    | "send_failed";
}

type LogFn = (level: "INFO" | "WARN" | "ERROR", message: string) => void;

const LOAD_TIMEOUT_MS = 45_000;
const SEND_CONFIRM_MS = 10_000;
const POLL_INTERVAL_MS = 700;

async function isVisible(page: Page, selector: string): Promise<boolean> {
  try {
    return await page.locator(selector).first().isVisible();
  } catch {
    return false;
  }
}

async function detectInvalidPhonePopup(page: Page): Promise<boolean> {
  try {
    const dialog = page.locator(WA_SELECTORS.invalidPhoneDialog).first();
    if (!(await dialog.isVisible())) return false;
    const text = (await dialog.innerText().catch(() => "")) || "";
    return WA_SELECTORS.invalidPhoneText.test(text);
  } catch {
    return false;
  }
}

async function detectQrScreen(page: Page): Promise<boolean> {
  if (await isVisible(page, WA_SELECTORS.qrCanvas)) {
    return true;
  }
  try {
    const bodyText = await page.locator("body").innerText().catch(() => "");
    return WA_SELECTORS.qrLandingText.test(bodyText);
  } catch {
    return false;
  }
}

async function clickSendOrPressEnter(page: Page): Promise<boolean> {
  const sendLoc = page.locator(WA_SELECTORS.sendButton).first();
  if (await sendLoc.isVisible().catch(() => false)) {
    await sendLoc.click({ timeout: 5_000 });
    return true;
  }
  const compose = page.locator(WA_SELECTORS.composeBox).first();
  if (await compose.isVisible().catch(() => false)) {
    await compose.focus();
    await page.keyboard.press("Enter");
    return true;
  }
  return false;
}

export async function executeWaSendText(
  page: Page,
  input: WaSendTextInput,
  log: LogFn,
  isStopped: () => boolean,
): Promise<WaSendTextResult> {
  const normalizedPhone = normalizeWaPhone(input.phone ?? "");
  if (!isValidWaPhone(normalizedPhone)) {
    return {
      status: "error",
      normalizedPhone,
      error: `Số điện thoại không hợp lệ: ${input.phone}`,
      errorCode: "invalid_phone",
    };
  }

  const text = (input.text ?? "").trim();
  if (!text) {
    return {
      status: "error",
      normalizedPhone,
      error: "Nội dung tin nhắn không được để trống.",
      errorCode: "empty_text",
    };
  }

  const url = buildWaSendUrl(normalizedPhone, text);
  log("INFO", `Đang mở WhatsApp Web cho số ${normalizedPhone}...`);
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });

  const deadline = Date.now() + LOAD_TIMEOUT_MS;
  let chatReady = false;

  while (Date.now() < deadline) {
    if (isStopped()) {
      return {
        status: "error",
        normalizedPhone,
        error: "Đã dừng tác vụ bởi người dùng.",
        errorCode: "send_failed",
      };
    }

    if (await detectInvalidPhonePopup(page)) {
      log("WARN", `Số ${normalizedPhone} không tồn tại trên WhatsApp.`);
      return {
        status: "error",
        normalizedPhone,
        error: `Số ${normalizedPhone} không tồn tại trên WhatsApp hoặc không hợp lệ.`,
        errorCode: "invalid_number",
      };
    }

    if (await detectQrScreen(page)) {
      log("WARN", "Phát hiện màn hình đăng nhập QR của WhatsApp Web.");
      return {
        status: "error",
        normalizedPhone,
        error:
          "WhatsApp Web chưa đăng nhập. Hãy bấm 'Mở WhatsApp Web (QR)' để quét mã trước.",
        errorCode: "not_logged_in",
      };
    }

    if (
      (await isVisible(page, WA_SELECTORS.composeBox)) ||
      (await isVisible(page, WA_SELECTORS.sendButton))
    ) {
      chatReady = true;
      break;
    }

    await page.waitForTimeout(POLL_INTERVAL_MS);
  }

  if (!chatReady) {
    return {
      status: "error",
      normalizedPhone,
      error: "Quá thời gian chờ khung chat WhatsApp Web tải xong.",
      errorCode: "timeout",
    };
  }

  await humanDelay(600, 1200);
  const triggered = await clickSendOrPressEnter(page);
  if (!triggered) {
    return {
      status: "error",
      normalizedPhone,
      error: "Không tìm thấy nút Gửi hoặc ô nhập tin nhắn WhatsApp.",
      errorCode: "send_failed",
    };
  }

  // Wait briefly to confirm compose box clears (message dispatched into thread)
  const confirmDeadline = Date.now() + SEND_CONFIRM_MS;
  let cleared = false;
  while (Date.now() < confirmDeadline) {
    const compose = page.locator(WA_SELECTORS.composeBox).first();
    const currentText = (await compose.innerText().catch(() => "")).trim();
    if (currentText.length === 0) {
      cleared = true;
      break;
    }
    await page.waitForTimeout(400);
  }

  if (!cleared) {
    log("WARN", "Đã bấm gửi nhưng nội dung trong ô nhập chưa xóa sau 10s.");
  }

  await humanDelay(800, 1400);
  log("INFO", `Đã gửi tin nhắn WhatsApp tới ${normalizedPhone}.`);
  return {
    status: "sent",
    normalizedPhone,
  };
}
