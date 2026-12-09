import type { CrmDeal, DealFilterTab } from "@/types/crm.types";

/**
 * Chuẩn hóa số điện thoại về dạng chỉ gồm chữ số.
 * Nếu có `countryPhoneCode` (từ `res.country.phone_code` trên Odoo) và số bắt đầu bằng `0`,
 * đổi `0` đầu thành mã vùng quốc gia; mặc định fallback `84` nếu không truyền mã vùng.
 */
export function normalizePhoneNumber(
  raw: string,
  countryPhoneCode?: number | null,
): string {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("0") && digits.length >= 9) {
    const code = countryPhoneCode && countryPhoneCode > 0 ? String(countryPhoneCode) : "84";
    return `${code}${digits.slice(1)}`;
  }
  return digits;
}

/**
 * Render nội dung tin nhắn từ template và dữ liệu của một Deal.
 * Hỗ trợ: {customer_name}, {partner_name}, {deal_name}, {phone}, {booth}, {expected_revenue}.
 */
export function renderDealTemplate(template: string, deal: CrmDeal): string {
  const formattedRevenue = new Intl.NumberFormat("vi-VN").format(
    deal.expectedRevenue || 0,
  );

  return template
    .replaceAll("{customer_name}", deal.customerName || "Anh/Chị")
    .replaceAll("{partner_name}", deal.partnerName || deal.customerName || "")
    .replaceAll("{deal_name}", deal.name || "")
    .replaceAll("{phone}", deal.phone || deal.normalizedPhone || "")
    .replaceAll("{booth}", deal.booth || "")
    .replaceAll("{expected_revenue}", formattedRevenue);
}

/**
 * Chọn instance theo vòng tròn (Round-Robin) từ danh sách instances đang được kích hoạt.
 */
export function pickRoundRobinInstance(
  instances: string[],
  dealIndex: number,
): string {
  if (instances.length === 0) return "";
  const safeInstancesIndex = Math.abs(dealIndex) % instances.length;
  return instances[safeInstancesIndex] ?? "";
}

/**
 * Tính thời gian trễ ngẫu nhiên (ms) trong khoảng [minSec, maxSec] để hạn chế khóa số WhatsApp.
 */
export function getRandomDelayMs(minSec: number, maxSec: number): number {
  const safeMin = Math.max(0, Math.min(minSec, maxSec));
  const safeMax = Math.max(safeMin, maxSec);
  const randomSec = safeMin + Math.random() * (safeMax - safeMin);
  return Math.round(randomSec * 1000);
}

/**
 * Lọc danh sách Deals theo tab trạng thái hiện tại trên giao diện.
 */
export function filterDealsByTab(
  deals: CrmDeal[],
  tab: DealFilterTab,
): CrmDeal[] {
  switch (tab) {
    case "valid":
      return deals.filter((d) => d.waStatus === "valid");
    case "invalid_or_error":
      return deals.filter(
        (d) =>
          d.waStatus === "invalid" ||
          d.waStatus === "no_phone" ||
          d.waStatus === "error",
      );
    case "sent_or_synced":
      return deals.filter(
        (d) => d.sendStatus === "sent" || d.sendStatus === "synced",
      );
    case "failed":
      return deals.filter((d) => d.sendStatus === "failed");
    case "all":
    default:
      return deals;
  }
}
