import type {
  ConnectInstanceResponse,
  CreateInstanceResponse,
  EvolutionInstanceItem,
  ListInstancesResponse,
  QrCodePayload,
} from "@/types/models";

export function normalizeInstances(
  raw: ListInstancesResponse | null | undefined,
): EvolutionInstanceItem[] {
  if (Array.isArray(raw)) {
    return raw;
  }
  if (raw && "data" in raw && Array.isArray(raw.data)) {
    return raw.data as EvolutionInstanceItem[];
  }
  if (raw && Array.isArray(raw.instances)) {
    return raw.instances;
  }
  return [];
}

export function getInstanceName(item: EvolutionInstanceItem): string {
  return (
    item.name || item.instanceName || item.instance?.instanceName || "unknown"
  );
}

export function getInstanceState(item: EvolutionInstanceItem): string {
  if (typeof item.connected === "boolean") {
    return item.connected ? "open" : "close";
  }
  return (
    item.connectionStatus || item.state || item.instance?.status || "unknown"
  );
}

export function toQrDataUrl(base64: string): string {
  return base64.startsWith("data:")
    ? base64
    : `data:image/png;base64,${base64}`;
}
/**
 * @description Trích xuất hình ảnh qr code từ response
 */
export function extractQrBase64(
  res: ConnectInstanceResponse | CreateInstanceResponse | null | undefined,
): string | null {
  if (!res) return null;
  if ("base64" in res && typeof res.base64 === "string" && res.base64) {
    return res.base64;
  }
  if ("qrcode" in res && typeof res.qrcode === "string" && res.qrcode) {
    return res.qrcode;
  }
  if (
    res.qrcode &&
    typeof res.qrcode === "object" &&
    typeof res.qrcode.base64 === "string" &&
    res.qrcode.base64
  ) {
    return res.qrcode.base64;
  }
  if ("data" in res && res.data && typeof res.data === "object") {
    const data = res.data as Record<string, unknown>;
    if (typeof data.qrcode === "string" && data.qrcode) {
      return data.qrcode;
    }
    if (typeof data.base64 === "string" && data.base64) {
      return data.base64;
    }
  }
  return null;
}

/**
 * @description xin chào
 */
export function extractQrBase64New(
  response: ConnectInstanceResponse | CreateInstanceResponse,
): string | null {
  const _getBase64 = (qrCode: QrCodePayload) => qrCode.base64 || null;

  // xử lý khi response là ConnectInstanceResponse dạng 2
  if ("instance" in response && response.instance) {
    return null;
  }

  // xử lý khi response là CreateInstanceResponse và ConnectInstanceResponse dạng 1
  return _getBase64(response.qrcode || (response as QrCodePayload));
}
