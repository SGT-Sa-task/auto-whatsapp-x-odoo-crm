import type {
  WaCrmDealRow,
  WaMessageTemplateItem,
  WaMessageTemplateStoreJson,
} from "@/types/wa-crm.types";

const TEMPLATE_STORAGE_KEY = "wa_crm_message_templates_v1";

/**
 * Trích xuất mã Booth từ `crm.lead.description` (HTML hoặc plain text).
 * Ví dụ: `"<p>==== GIAN HÀNG TẠI TRIỂN LÃM (từ CSV) ====<br>- Booth: 2470</p>"` -> `"2470"`.
 */
export function extractBoothFromDescription(description: string): string {
  if (!description || !description.trim()) {
    return "";
  }
  const plainText = description
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ");

  const match = plainText.match(/(?:^|\n)\s*[-•*]?\s*booth\s*:\s*([^\n\r]+)/i);
  if (!match || !match[1]) {
    return "";
  }
  return match[1].trim();
}

export function createDefaultTemplateStore(): WaMessageTemplateStoreJson {
  return {
    TP00: {
      templateName: "SEMICON",
      value:
        "Hi! We came across your company at SEMICON Southeast Asia 2026, at Booth {{booth}}.\n\nWe are SaiGon Trade, based in Vietnam. We decided to reach out because some Vietnamese customers have shown interest in products like yours, and we would love to help connect your company with potential customers in the Vietnamese market.",
      variablesValue: {
        booth: "2344",
      },
    },
    selectedTemplate: "TP00",
  };
}

export function getTemplateEntries(
  store: WaMessageTemplateStoreJson,
): Array<[string, WaMessageTemplateItem]> {
  const entries: Array<[string, WaMessageTemplateItem]> = [];
  for (const [key, val] of Object.entries(store)) {
    if (key === "selectedTemplate") continue;
    if (
      val &&
      typeof val === "object" &&
      typeof val.templateName === "string" &&
      typeof val.value === "string"
    ) {
      entries.push([
        key,
        {
          templateName: val.templateName,
          value: val.value,
          variablesValue:
            val.variablesValue && typeof val.variablesValue === "object"
              ? val.variablesValue
              : {},
        },
      ]);
    }
  }
  return entries;
}

export function parseTemplateStoreJson(
  rawJson: string,
): WaMessageTemplateStoreJson {
  const parsed = JSON.parse(rawJson) as Record<string, unknown>;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("JSON template phải là một object hợp lệ.");
  }

  const nextStore: Record<string, WaMessageTemplateItem | string> = {};
  let firstTemplateId = "";

  for (const [key, rawVal] of Object.entries(parsed)) {
    if (key === "selectedTemplate") continue;
    if (!rawVal || typeof rawVal !== "object" || Array.isArray(rawVal)) {
      continue;
    }
    const item = rawVal as Record<string, unknown>;
    if (typeof item.value !== "string" && typeof item.templateName !== "string") {
      continue;
    }

    const vars: Record<string, string> = {};
    if (
      item.variablesValue &&
      typeof item.variablesValue === "object" &&
      !Array.isArray(item.variablesValue)
    ) {
      for (const [vKey, vVal] of Object.entries(
        item.variablesValue as Record<string, unknown>,
      )) {
        vars[vKey] = vVal == null ? "" : String(vVal);
      }
    }

    nextStore[key] = {
      templateName:
        typeof item.templateName === "string" && item.templateName.trim()
          ? item.templateName
          : key,
      value: typeof item.value === "string" ? item.value : "",
      variablesValue: vars,
    };

    if (!firstTemplateId) {
      firstTemplateId = key;
    }
  }

  if (!firstTemplateId) {
    throw new Error("Không tìm thấy mẫu tin nhắn hợp lệ nào trong JSON.");
  }

  const requestedSelected =
    typeof parsed.selectedTemplate === "string" ? parsed.selectedTemplate : "";
  nextStore.selectedTemplate = nextStore[requestedSelected]
    ? requestedSelected
    : firstTemplateId;

  return nextStore as WaMessageTemplateStoreJson;
}

export function loadTemplateStoreFromStorage(): WaMessageTemplateStoreJson {
  try {
    const raw = localStorage.getItem(TEMPLATE_STORAGE_KEY);
    if (!raw) {
      return createDefaultTemplateStore();
    }
    return parseTemplateStoreJson(raw);
  } catch {
    return createDefaultTemplateStore();
  }
}

export function saveTemplateStoreToStorage(
  store: WaMessageTemplateStoreJson,
): void {
  try {
    localStorage.setItem(TEMPLATE_STORAGE_KEY, JSON.stringify(store, null, 2));
  } catch {
    // Ignore storage quota errors in restricted webviews
  }
}

export function extractTemplateVariableKeys(templateValue: string): string[] {
  const keys = new Set<string>();
  const regex = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;
  let match: RegExpExecArray | null = regex.exec(templateValue);
  while (match !== null) {
    if (match[1]) {
      keys.add(match[1]);
    }
    match = regex.exec(templateValue);
  }
  return Array.from(keys);
}

export function renderTemplateMessage(
  template: WaMessageTemplateItem,
  deal?: Partial<WaCrmDealRow> | null,
): string {
  const resolvedVars: Record<string, string> = {
    ...(template.variablesValue || {}),
  };

  if (deal) {
    const booth =
      deal.booth?.trim() ||
      extractBoothFromDescription(deal.description || "");
    const partnerName = deal.partnerName?.trim() || deal.name?.trim() || "";
    const contactName = deal.contactName?.trim() || partnerName;

    if (booth) resolvedVars.booth = booth;
    if (partnerName) {
      resolvedVars.partner_name = partnerName;
      resolvedVars.company = partnerName;
    }
    if (contactName) resolvedVars.contact_name = contactName;
    if (deal.name?.trim()) resolvedVars.name = deal.name.trim();
    if (deal.emailFrom?.trim()) resolvedVars.email = deal.emailFrom.trim();
    if (deal.phone?.trim()) resolvedVars.phone = deal.phone.trim();
    if (deal.website?.trim()) resolvedVars.website = deal.website.trim();
  }

  return template.value.replace(
    /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g,
    (_full, key: string) => resolvedVars[key] ?? "",
  );
}
