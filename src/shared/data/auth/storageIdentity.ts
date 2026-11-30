import { getBackendMode } from "@/shared/config/backendMode";
import { getClientStorage } from "@/shared/utils/clientStorage";
import { getGatewaySession } from "./gatewaySession";

// An opaque credential identifies standalone sessions without persisting the credential.
function credentialFingerprint(value: string): string {
  let a = 2166136261;
  let b = 5381;
  for (let i = 0; i < value.length; i += 1) {
    a = Math.imul(a ^ value.charCodeAt(i), 16777619);
    b = Math.imul(b, 33) ^ value.charCodeAt(i);
  }
  return `${a >>> 0}:${b >>> 0}`;
}

let verifiedCredential = "";
let workspaceKey = "";

// Adopt the first verified credential's partition, preserving its existing drafts
// and preferences. Browser storage is already scoped to the WebClient origin.
export function recordWorkspaceHandshake(token: string, personal: boolean): void {
  verifiedCredential = personal ? token : "";
  if (!verifiedCredential || getBackendMode() !== "platform") return;
  const store = getClientStorage("local");
  const key = "agent-webclient.personal-workspace.v1";
  try {
    workspaceKey = store.getItem(key) || `credential:${credentialFingerprint(token)}`;
    store.setItem(key, workspaceKey);
  } catch {
    workspaceKey ||= `credential:${credentialFingerprint(token)}`;
  }
}

export function resolveStorageIdentity(accessToken: string): string {
  const mode = getBackendMode();
  const context = typeof window === "undefined" ? "" : window.__AGENT_APP_AUTH_CONTEXT || "";
  const identity = mode === "gateway"
    ? `user:${getGatewaySession()?.user?.subject || "anonymous"}`
    : context ? `desktop:${context}`
    : accessToken && accessToken === verifiedCredential ? workspaceKey : `credential:${credentialFingerprint(accessToken || "")}`;
  return JSON.stringify([mode, identity]);
}

