/**
 * Trạng thái kiểm tra số WhatsApp của một Odoo Deal.
 */
export type DealWaStatus =
  | "unchecked"
  | "checking"
  | "valid"
  | "invalid"
  | "no_phone"
  | "error";

/**
 * Trạng thái gửi tin nhắn & đồng bộ ngược kết quả về Odoo.
 */
export type DealSendStatus =
  | "idle"
  | "sending"
  | "sent"
  | "synced"
  | "failed";

/**
 * Trạng thái tổng thể của pipeline đang chạy.
 */
export type CrmRunState =
  | "idle"
  | "running_check"
  | "running_send"
  | "paused";

/**
 * Tab lọc nhanh trên bảng Deals.
 */
export type DealFilterTab =
  | "all"
  | "valid"
  | "invalid_or_error"
  | "sent_or_synced"
  | "failed";

/**
 * Cách phân bổ Deal cho các WhatsApp Instances.
 */
export type InstanceAssignmentMode = "round_robin" | "manual";

/**
 * Stage từ `crm.stage` trên Odoo.
 */
export interface OdooStageItem {
  id: number;
  name: string;
  sequence: number;
}

/**
 * Giá trị Selection của `sgt_lead_area` (Phễu chính).
 */
export interface OdooAreaOption {
  key: string;
  label: string;
}

/**
 * Phễu nhỏ / Campaign Node (`sgt_area_campaign_node_id`).
 */
export interface OdooCampaignNode {
  id: number;
  name: string;
}

/**
 * Bộ lọc kéo Deal từ Odoo (Luồng 2.1).
 */
export interface OdooDealFilter {
  stageId: number | null;
  leadArea: string;
  campaignNodeId: number | null;
}

/**
 * Cấu hình kết nối tới Odoo CRM (`/json/2` hoặc `/jsonrpc` fallback).
 * `url` bắt buộc dùng `https://`; `database` chỉ gửi qua header `X-Odoo-Database` khi có nhập.
 */
export interface OdooConnectionConfig {
  url: string;
  database: string;
  username: string;
  apiKey: string;
}

/**
 * Kết quả kiểm tra đăng nhập & tải metadata Odoo (Luồng 1).
 */
export interface OdooTestResult {
  ok: boolean;
  message: string;
  uid?: number;
  userDisplayName?: string;
  stages?: OdooStageItem[];
  areas?: OdooAreaOption[];
  campaignNodes?: OdooCampaignNode[];
}

/**
 * Kết quả kiểm tra 1 số điện thoại trên WhatsApp.
 */
export interface WaCheckResult {
  exists: boolean;
  jid?: string;
  message?: string;
}

/**
 * Một dòng CRM Deal (`crm.lead`) được tải từ Odoo và theo dõi xuyên suốt pipeline.
 */
export interface CrmDeal {
  id: number;
  name: string;
  partnerName: string;
  customerName: string;
  email: string;
  phone: string;
  countryPhoneCode: number | null;
  normalizedPhone: string;
  stageId: number;
  stageName: string;
  booth: string;
  expectedRevenue: number;
  selected: boolean;
  assignedInstance: string;
  waStatus: DealWaStatus;
  sendStatus: DealSendStatus;
  lastError: string | null;
  updatedAt: string | null;
}

/**
 * Cấu hình thực thi Pipeline (chia tải, delay chống khóa số, template, sync Odoo).
 */
export interface CrmPipelineConfig {
  selectedInstances: string[];
  assignmentMode: InstanceAssignmentMode;
  delayMinSec: number;
  delayMaxSec: number;
  messageTemplate: string;
  syncNoteToOdoo: boolean;
  targetStageIdOnSuccess: number | null;
}

/**
 * Tiến độ thực thi batch hiện tại.
 */
export interface CrmProgress {
  total: number;
  processed: number;
  succeeded: number;
  failed: number;
}
