import type { ImportConnectorMCPRequest } from "@/shared/data/api/dto/connectors";
// Mirrors connector.MaxArchiveUploadBytes; the backend validates package contents.
export const CONNECTOR_ARCHIVE_MAX_BYTES = 64 * 1024 * 1024;

export type ConnectorArchiveValidation = "" | "type" | "empty" | "size" | "multiple";

export function validateConnectorArchive(file: Pick<File, "name" | "size"> | null): ConnectorArchiveValidation {
  if (!file || !file.name.toLowerCase().endsWith(".zip")) return "type";
  if (file.size <= 0) return "empty";
  return file.size > CONNECTOR_ARCHIVE_MAX_BYTES ? "size" : "";
}

export function formatConnectorArchiveSize(size: number): string {
  return size < 1024 * 1024 ? `${(size / 1024).toFixed(1)} KiB` : `${(size / (1024 * 1024)).toFixed(1)} MiB`;
}

export function isConnectorImportConflict(error: unknown): boolean {
  const value = error as { status?: number; code?: string } | null;
  return value?.status === 409 && value.code === "connector_exists";
}

export function validateConnectorMCPURL(raw: string): boolean {
  if (!/^https?:\/\//i.test(raw.trim()) || raw.includes("#")) return false;
  try {
    const url = new URL(raw.trim());
    return !!url.hostname && !url.username && !url.password;
  } catch { return false; }
}

export function connectorImportErrorKey(error: unknown): string {
  const value = error as { status?: number; code?: string } | null;
  if (value?.status === 413) return "connectors.import.error.serverSize";
  if (value?.status === 403 && value.code === "builtin_connector_readonly") return "connectors.import.error.builtin";
  return "";
}

export const CONNECTOR_MCP_ICON_MAX_BYTES = 32 * 1024;

const GENERIC_MCP_PATH_SEGMENTS = new Set([
  "mcp", "sse", "api", "apis", "rpc", "jsonrpc", "ws", "wss", "http", "https",
  "stream", "streamable", "streamable-http", "messages", "message", "endpoint", "endpoints",
  "connect", "server", "servers", "service", "services",
]);
const MCP_PREFIX_SEGMENTS = new Set(["mcp", "sse"]);

function isGenericPathSegment(segment: string): boolean {
  const lower = segment.toLowerCase();
  return GENERIC_MCP_PATH_SEGMENTS.has(lower) || /^v\d+(?:\.\d+)?$/.test(lower);
}

function isOpaqueTokenSegment(segment: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segment)
    || /^[0-9a-f]{24,}$/i.test(segment)
    || /^\d+$/.test(segment);
}

function extractConnectorPathName(url: URL): string {
  const segments = url.pathname.split("/").map(part => {
    if (!part) return "";
    try { return decodeURIComponent(part).trim(); } catch { return part.trim(); }
  }).filter(Boolean);
  if (segments.length === 0) return "";
  const meaningful = (items: string[]) => items.filter(item => !isGenericPathSegment(item) && !isOpaqueTokenSegment(item));
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    if (MCP_PREFIX_SEGMENTS.has(segments[i].toLowerCase())) {
      const after = meaningful(segments.slice(i + 1));
      if (after.length > 0) return after[after.length - 1];
    }
  }
  const candidates = meaningful(segments);
  return candidates.length > 0 ? candidates[candidates.length - 1] : "";
}

function connectorUrlHostFallback(url: URL): { name: string; id: string } {
  const rawHost = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const local = rawHost === "localhost" || rawHost === "::1" || /^127(?:\.\d{1,3}){3}$/.test(rawHost);
  const site = local ? "local" : rawHost.replace(/^www\./, "");
  const name = local ? `${site}${url.port ? `-${url.port}` : ""}` : `${site}${url.port ? `:${url.port}` : ""}`;
  const id = `${site}${url.port ? `-${url.port}` : ""}`
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64).replace(/-+$/g, "");
  return { name: name.slice(0, 128), id };
}

export function deriveConnectorFromMCPURL(raw: string): { name: string; id: string } {
  if (!validateConnectorMCPURL(raw)) return { name: "", id: "" };
  const url = new URL(raw.trim());
  const fallback = connectorUrlHostFallback(url);
  const pathName = extractConnectorPathName(url);
  if (!pathName) return fallback;
  return {
    name: pathName.slice(0, 128),
    id: normalizeConnectorImportId(pathName) || fallback.id,
  };
}

export function connectorUrlToId(raw: string): string {
  return deriveConnectorFromMCPURL(raw).id;
}

export function validConnectorImportId(id: string): boolean {
  return /^[a-z0-9][a-z0-9._-]{0,63}$/.test(id) && !id.startsWith("builtin.");
}

export function connectorImportIdErrorKey(id: string): string {
  if (!id || validConnectorImportId(id)) return "";
  if (id.toLowerCase().startsWith("builtin.")) return "connectors.import.mcp.invalidIdBuiltin";
  if (id.length > 64 && /^[a-z0-9][a-z0-9._-]+$/.test(id)) return "connectors.import.mcp.invalidIdLength";
  if (/[A-Z]/.test(id) && validConnectorImportId(id.toLowerCase())) return "connectors.import.mcp.invalidIdCase";
  if (/^[._-]/.test(id) && /^[a-z0-9._-]+$/.test(id)) return "connectors.import.mcp.invalidIdStart";
  return "connectors.import.mcp.invalidId";
}

export function normalizeConnectorImportId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  let normalized = trimmed
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .replace(/-+$/, "");
  if (normalized.startsWith("builtin.")) {
    normalized = normalized.replace(/^builtin\.+/, "builtin-").replace(/-+$/, "");
  }
  normalized = normalized.slice(0, 64).replace(/-+$/, "");
  return validConnectorImportId(normalized) ? normalized : "";
}

export function readConnectorImportIcon(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("connectors.import.mcp.iconReadFailed"));
    reader.onload = () => {
      const data = String(reader.result || "").split(",")[1] || "";
      try {
        if (!atob(data).startsWith("\x89PNG\r\n\x1a\n")) throw new Error();
        resolve(data);
      } catch { reject(new Error("connectors.import.mcp.invalidIcon")); }
    };
    reader.readAsDataURL(file);
  });
}

export const CONNECTOR_IMPORT_ICON_PRESETS: NonNullable<ImportConnectorMCPRequest["iconPreset"]>[] = ["hub", "database", "terminal", "code", "folder", "search", "bolt", "build"];
