/**
 * Normalizes a phone number to WhatsApp Web international digits-only format.
 * Examples:
 * - "0896915391" -> "84896915391"
 * - "+84 896 915 391" -> "84896915391"
 * - "0084896915391" -> "84896915391"
 */
export function normalizeWaPhone(raw: string): string {
  const digits = raw.replace(/\D+/g, "");
  if (!digits) {
    return "";
  }
  if (digits.startsWith("00") && digits.length > 4) {
    return digits.slice(2);
  }
  if (digits.startsWith("0") && digits.length >= 9 && digits.length <= 11) {
    return `84${digits.slice(1)}`;
  }
  return digits;
}

export function isValidWaPhone(normalized: string): boolean {
  return /^\d{8,15}$/.test(normalized);
}

export function buildWaSendUrl(normalizedPhone: string, text: string): string {
  const params = new URLSearchParams({
    phone: normalizedPhone,
    text,
  });
  return `https://web.whatsapp.com/send?${params.toString()}`;
}
