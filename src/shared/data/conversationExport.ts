import { readRuntimeConfigValue } from "@/shared/config/runtimeConfig";
import { isConversationExportBrandId } from "@/shared/utils/conversationExportBrand";

export const MAX_CONVERSATION_TEMPLATE_BYTES = 256 * 1024;
export const CONVERSATION_EXPORT_TEMPLATE_PATH =
  "/assets/conversation-export/conversation.template.html";
export const CONVERSATION_EXPORT_SNAPSHOT_MARKER =
  "__CONVERSATION_EXPORT_SNAPSHOT_JSON_V1__";
export const CONVERSATION_EXPORT_ASSET_ORIGIN_MARKER =
  "__CONVERSATION_EXPORT_ASSET_ORIGIN__";
export const CONVERSATION_EXPORT_LOCAL_BRAND_ID_MARKER =
  "__CONVERSATION_EXPORT_LOCAL_BRAND_ID__";

function localBrandId(value: unknown): string {
  if (value == null) return "";
  const brandId = typeof value === "string" ? value.trim() : value;
  if (brandId === "") return "";
  if (!isConversationExportBrandId(brandId)) {
    throw new Error("conversation_export_brand_id_invalid");
  }
  return brandId;
}

export function resolveConversationExportBrandId(): string {
  return localBrandId(readRuntimeConfigValue("BRAND_ID"));
}

export function resolveConversationExportAssetOrigin(): string {
  const configured = String(
    readRuntimeConfigValue("CONVERSATION_EXPORT_ASSET_ORIGIN") || "",
  ).trim();
  let parsed: URL;
  try {
    parsed = new URL(configured);
  } catch {
    throw new Error("conversation_export_asset_origin_invalid");
  }
  const hostname = parsed.hostname.toLowerCase();
  const loopback =
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]";
  const forbiddenHostname =
    (!loopback && hostname.endsWith(".localhost")) ||
    (!loopback && /^127(?:\.\d{1,3}){3}$/u.test(hostname)) ||
    hostname === "0.0.0.0";
  if (
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    forbiddenHostname ||
    (parsed.pathname !== "" && parsed.pathname !== "/") ||
    (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && loopback))
  ) {
    throw new Error("conversation_export_asset_origin_invalid");
  }
  return parsed.origin;
}

export function buildConversationHtmlBlob(input: {
  template: string;
  snapshot: Blob;
  assetOrigin: string;
  brandId: string;
}): Blob {
  const brandId = localBrandId(input.brandId);
  const parts: BlobPart[] = [];
  let cursor = 0;
  let snapshotMarkers = 0;
  let assetOriginMarkers = 0;
  let brandIdMarkers = 0;
  while (cursor < input.template.length) {
    const snapshotIndex = input.template.indexOf(
      CONVERSATION_EXPORT_SNAPSHOT_MARKER,
      cursor,
    );
    const assetOriginIndex = input.template.indexOf(
      CONVERSATION_EXPORT_ASSET_ORIGIN_MARKER,
      cursor,
    );
    const brandIdIndex = input.template.indexOf(
      CONVERSATION_EXPORT_LOCAL_BRAND_ID_MARKER,
      cursor,
    );
    const nextMarkers = [
      { kind: "snapshot" as const, index: snapshotIndex },
      { kind: "assetOrigin" as const, index: assetOriginIndex },
      { kind: "brandId" as const, index: brandIdIndex },
    ]
      .filter((marker) => marker.index >= 0)
      .sort((left, right) => left.index - right.index);
    const nextMarker = nextMarkers[0];
    if (!nextMarker) break;

    const markerIndex = nextMarker.index;
    parts.push(input.template.slice(cursor, markerIndex));
    if (nextMarker.kind === "snapshot") {
      snapshotMarkers += 1;
      parts.push(input.snapshot);
      cursor = markerIndex + CONVERSATION_EXPORT_SNAPSHOT_MARKER.length;
    } else if (nextMarker.kind === "assetOrigin") {
      assetOriginMarkers += 1;
      parts.push(input.assetOrigin);
      cursor = markerIndex + CONVERSATION_EXPORT_ASSET_ORIGIN_MARKER.length;
    } else {
      brandIdMarkers += 1;
      parts.push(brandId);
      cursor = markerIndex + CONVERSATION_EXPORT_LOCAL_BRAND_ID_MARKER.length;
    }
  }
  parts.push(input.template.slice(cursor));

  if (snapshotMarkers !== 1 || assetOriginMarkers < 1 || brandIdMarkers !== 1) {
    throw new Error("conversation_export_template_invalid");
  }
  // Platform owns JSON serialization (including script-safe escaping); keep it as Blob parts.
  return new Blob(parts, { type: "text/html;charset=utf-8" });
}

export function conversationHtmlFilename(
  snapshotFilename: string,
  chatId: string,
): string {
  const normalized = snapshotFilename.trim();
  if (/\.snapshot\.json$/iu.test(normalized)) {
    return normalized.replace(/\.snapshot\.json$/iu, ".html");
  }
  return `${chatId.trim() || "conversation"}.html`;
}
