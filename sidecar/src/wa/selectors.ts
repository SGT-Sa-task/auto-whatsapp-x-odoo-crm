export const WA_SELECTORS = {
  // QR / Login screen markers
  qrCanvas: 'canvas[aria-label*="Scan" i], canvas[aria-label*="QR" i], canvas[aria-label*="quét" i], div[data-ref] canvas',
  qrLandingText: /scan this qr code|link with phone number|quét mã qr|liên kết bằng số điện thoại/i,

  // Invalid phone popup dialog text (EN & VI)
  invalidPhoneDialog: 'div[role="dialog"], div[data-animate-modal-popup="true"]',
  invalidPhoneText:
    /phone number shared via url is invalid|isn't on whatsapp|not on whatsapp|số điện thoại được chia sẻ qua url không hợp lệ|không có trên whatsapp/i,

  // Active chat compose box & send button
  composeBox:
    'footer div[contenteditable="true"][role="textbox"], div[contenteditable="true"][data-tab="10"], footer div[contenteditable="true"]',
  sendButton:
    'button[data-testid="compose-btn-send"], span[data-icon="send"], span[data-icon="wds-ic-send-filled"], button[aria-label="Send"], button[aria-label="Gửi"]',
} as const;
