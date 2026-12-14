import { isEpochMillis } from "@/shared/utils/platformTime";
import type { ConnectorAuthActionResult, ConnectorAuthMode, ConnectorAuthSession, ConnectorAuthStatus } from "@/shared/data";

export type ConnectorAuthViewStatus = ConnectorAuthStatus | "unknown" | "expired";

export function supportsConnectorLogin(mode: ConnectorAuthMode): boolean {
  // self delegates authentication to the connector. Its status distinguishes
  // managed CLI login from authentication handled entirely by its skill/CLI.
  return mode === "self" || mode === "mcp";
}

export function supportsConnectorAuthCheck(mode: ConnectorAuthMode): boolean {
  return supportsConnectorLogin(mode) || mode === "oneid" || mode === "token";
}

export function isConnectorAuthActive(session: ConnectorAuthSession | null): boolean {
  return session?.status === "preparing" || session?.status === "pending";
}

export function connectorAuthDeadline(session: ConnectorAuthSession | null): number | null {
  return session?.expiresAt ?? null;
}

export function connectorAuthViewStatus(session: ConnectorAuthSession | null, now = Date.now()): ConnectorAuthViewStatus {
  if (!session) return "unknown";
  const deadline = connectorAuthDeadline(session);
  if (deadline !== null && deadline <= now && (isConnectorAuthActive(session) || session.status === "canceled" || session.status === "failed")) return "expired";
  return session.status;
}

export function safeConnectorAuthorizationUrl(value?: string): string | null {
  if (!value || !/^https?:\/\//i.test(value) || /[\s\u0000-\u001f\u007f]/.test(value)) return null;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

const statuses: ConnectorAuthStatus[] = ["no_auth", "configured", "pending_verification", "not_required", "delegated", "setup_required", "unauthorized", "preparing", "pending", "authorized", "failed", "canceled"];

export function readConnectorAuthSession(value: ConnectorAuthSession, id: string): ConnectorAuthSession {
  if (!value || value.connectorId !== id || !statuses.includes(value.status) || typeof value.sessionId !== "string"
    || (value.expiresAt === undefined ? isConnectorAuthActive(value) : !isEpochMillis(value.expiresAt))
    || (value.authBrowser !== undefined && value.authBrowser !== "system" && value.authBrowser !== "embedded")
    || (value.pendingVerification !== undefined && typeof value.pendingVerification !== "boolean")
    || (value.authorizationUrl !== undefined && typeof value.authorizationUrl !== "string") || (value.message !== undefined && typeof value.message !== "string")
    || (value.userCode !== undefined && typeof value.userCode !== "string") || (value.userCodeExpiresAt !== undefined && !isEpochMillis(value.userCodeExpiresAt))) {
    throw new Error("connectors.auth.error.response");
  }
  return value;
}

export function readConnectorAuthAction(value: ConnectorAuthActionResult, id: string, status: ConnectorAuthActionResult["status"]): ConnectorAuthSession {
  if (!value || value.id !== id || value.status !== status) throw new Error("connectors.auth.error.response");
  return { connectorId: id, sessionId: "", status };
}
