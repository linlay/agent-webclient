import {
  AGENT_WEBCLIENT_USER_INFO_CHANGED_MESSAGE_TYPE,
  AGENT_WEBCLIENT_USER_INFO_REQUEST_TYPE,
  AGENT_WEBCLIENT_USER_INFO_RESPONSE_TYPE,
  normalizeAgentWebclientUserInfo,
  type AgentWebclientUserInfo,
} from "@/shared/contracts/generated/agentWebclientBridge";
import {
  hasDesktopHostBridge,
  isDesktopHostMessageEvent,
  postDesktopHostMessage,
} from "./desktopHostBridge";

const DESKTOP_USER_INFO_TIMEOUT_MS = 5_000;

function parseUserInfoPayload(payload: unknown): AgentWebclientUserInfo | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }
  const record = payload as { ok?: unknown; userInfo?: unknown };
  if (record.ok !== true) {
    return null;
  }
  return normalizeAgentWebclientUserInfo(record.userInfo);
}

export function parseDesktopUserInfoMessage(
  payload: unknown,
): AgentWebclientUserInfo | null {
  return parseUserInfoPayload(payload);
}

export function requestDesktopUserInfo(): Promise<AgentWebclientUserInfo | null> {
  if (typeof window === "undefined" || !hasDesktopHostBridge()) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const requestId = `user_info_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const cleanup = () => {
      window.clearTimeout(timeoutId);
      window.removeEventListener("message", handleMessage as EventListener);
    };
    const handleMessage = (event: MessageEvent) => {
      if (!isDesktopHostMessageEvent(event)) return;
      const payload = event.data as
        | { type?: unknown; requestId?: unknown }
        | null;
      if (
        !payload ||
        payload.type !== AGENT_WEBCLIENT_USER_INFO_RESPONSE_TYPE ||
        payload.requestId !== requestId
      ) {
        return;
      }
      cleanup();
      resolve(parseUserInfoPayload(payload));
    };
    const timeoutId = window.setTimeout(() => {
      cleanup();
      resolve(null);
    }, DESKTOP_USER_INFO_TIMEOUT_MS);
    window.addEventListener("message", handleMessage as EventListener);
    if (
      !postDesktopHostMessage({
        type: AGENT_WEBCLIENT_USER_INFO_REQUEST_TYPE,
        requestId,
      })
    ) {
      cleanup();
      resolve(null);
    }
  });
}

export function subscribeDesktopUserInfo(
  listener: (userInfo: AgentWebclientUserInfo | null) => void,
): () => void {
  if (typeof window === "undefined" || !hasDesktopHostBridge()) {
    return () => undefined;
  }
  const handleMessage = (event: MessageEvent) => {
    if (!isDesktopHostMessageEvent(event)) return;
    const payload = event.data as { type?: unknown } | null;
    if (!payload || payload.type !== AGENT_WEBCLIENT_USER_INFO_CHANGED_MESSAGE_TYPE) {
      return;
    }
    listener(parseUserInfoPayload(payload));
  };
  window.addEventListener("message", handleMessage as EventListener);
  return () => window.removeEventListener("message", handleMessage as EventListener);
}