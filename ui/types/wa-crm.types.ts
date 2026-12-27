export type WaCrmMode = "outreach" | "group";

export type WaCrmNumberStatus =
  | "unverified"
  | "no_phone"
  | "valid"
  | "invalid"
  | "error";

export type WaVerifyFilterTab =
  | "all"
  | "valid"
  | "invalid"
  | "error"
  | "unverified";

export type WaCheckerProviderId = "apify" | "evolution";

export type WaAssignmentMode = "round_robin" | "manual";

export type WaVerifyRunState = "idle" | "running" | "paused";

export type WaOutreachRunState = "idle" | "running" | "paused";

export type WaOutreachRowStatus =
  | "pending"
  | "sending"
  | "sent"
  | "skipped"
  | "failed";

export interface WaMessageTemplateItem {
  templateName: string;
  value: string;
  variablesValue: Record<string, string>;
}

/**
 * Cấu trúc lưu trữ JSON chuẩn theo `message-template.md`:
 * `{ "TP00": { templateName, value, variablesValue }, ..., "selectedTemplate": "TP00" }`
 */
export type WaMessageTemplateStoreJson = {
  selectedTemplate: string;
  [templateId: string]: WaMessageTemplateItem | string;
};

export interface WaOutreachMedia {
  base64: string;
  fileName: string;
  mimeType: string;
  mediaType: "image" | "video" | "document" | "audio";
}

export interface WaSendOutreachRequest {
  instanceName: string;
  number: string;
  text: string;
  media: WaOutreachMedia | null;
}

export interface WaSendOutreachResult {
  number: string;
  instanceName: string;
  messageId: string | null;
  sentWithMedia: boolean;
}

export interface WaGuardDealResult {
  dealId: number;
  allowed: boolean;
  reason: string | null;
}

export type WaOdooSyncStatus = "pending" | "syncing" | "synced" | "failed";

export interface WaSyncOdooRequest {
  dealId: number;
  noteMessage: string;
  targetStageId: number | null;
}

export interface WaSyncOdooResult {
  dealId: number;
  mailMessageId: number | null;
  stageUpdated: boolean;
  targetStageId: number | null;
  formattedNote: string;
}

export type OdooMany2One = [number, string];

export interface WaCrmStageItem {
  id: number;
  name: string;
  sequence: number;
}

export interface WaCrmAreaOption {
  key: string;
  label: string;
}

export interface WaCrmCampaignNode {
  id: number;
  name: string;
}

export interface WaCrmMetadata {
  uid: number;
  stages: WaCrmStageItem[];
  areas: WaCrmAreaOption[];
  campaignNodes: WaCrmCampaignNode[];
}

export interface WaCrmDealFilter {
  stageIds: number[];
  onlyMyDeals: boolean;
  leadArea: string;
  campaignNodeId: number | null;
  limit: number;
  offset: number;
}

export interface WaCheckerConfig {
  primaryProvider: WaCheckerProviderId;
  apifyBaseUrl: string;
  apifyToken: string;
  evolutionInstance: string;
  onlyWhatsappUsers: boolean;
  testMode: boolean;
}

export interface WaVerifyItem {
  phone: string;
  normalizedPhone: string;
  status: "valid" | "invalid" | "error";
  jid: string | null;
  provider: string;
  source: string | null;
  message: string | null;
}

/**
 * Interface gốc khớp 1-1 với response `crm.lead` từ Odoo (`camelCase` tương ứng).
 */
export interface WaCrmLead {
  id: number;
  name: string;
  partnerName: string;
  contactName: string;
  emailFrom: string;
  phone: string;
  website: string;
  stageId: OdooMany2One | null;
  xUrlFbProfile: string;
  sgtAreaCampaignNodeId: OdooMany2One | null;
  priority: string;
  description: string;
}

/**
 * Interface mở rộng kế thừa `WaCrmLead` để giữ các trường trạng thái phía UI / Pipeline.
 */
export interface WaCrmDealRow extends WaCrmLead {
  selected: boolean;
  assignedInstance: string;
  waStatus: WaCrmNumberStatus;
  waProvider: string;
  waMessage: string | null;
  booth: string;
  outreachStatus: WaOutreachRowStatus;
  outreachMessage: string | null;
  outreachSentAt: string | null;
  odooSyncStatus: WaOdooSyncStatus;
  odooSyncMessage: string | null;
}
