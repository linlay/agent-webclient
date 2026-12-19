import {
  hasDesktopHostBridge,
  isDesktopHostMessageEvent,
  postDesktopHostMessage,
} from "@/shared/data/desktop/desktopHostBridge";

export const DESKTOP_LOCAL_PATH_REVEAL_REQUEST_TYPE =
  "desktop:agent-webclient:local-path:reveal";
export const DESKTOP_LOCAL_PATH_REVEAL_RESPONSE_TYPE =
  "desktop:agent-webclient:local-path:reveal:response";

const DESKTOP_LOCAL_PATH_REVEAL_TIMEOUT_MS = 10_000;

export type DesktopLocalPathRevealResult = {
  ok: boolean;
  code?: string;
  message?: string;
};

type DesktopLocalPathRevealResponse = DesktopLocalPathRevealResult & {
  type: typeof DESKTOP_LOCAL_PATH_REVEAL_RESPONSE_TYPE;
  requestId?: string;
};

function createRequestId(): string {
  return `desktop_local_path_reveal_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function canRevealDesktopLocalPath(): boolean {
  return typeof window !== "undefined" && hasDesktopHostBridge();
}

export function requestDesktopLocalPathReveal(
  targetPath: string,
): Promise<DesktopLocalPathRevealResult> {
  const normalized = String(targetPath || "").trim();
  if (
    !normalized ||
    normalized.length > 4_096 ||
    normalized.includes("\0") ||
    !(normalized.startsWith("/") || /^[a-zA-Z]:[\\/]/.test(normalized))
  ) {
    return Promise.resolve({ ok: false, code: "invalid_path" });
  }
  if (!canRevealDesktopLocalPath()) {
    return Promise.reject(new Error("Desktop local path reveal is unavailable"));
  }

  return new Promise<DesktopLocalPathRevealResult>((resolve, reject) => {
    const requestId = createRequestId();
    const cleanup = (timeoutId: number) => {
      window.clearTimeout(timeoutId);
      window.removeEventListener("message", handleMessage as EventListener);
    };
    const handleMessage = (event: MessageEvent) => {
      if (!isDesktopHostMessageEvent(event)) {
        return;
      }
      const payload = event.data as DesktopLocalPathRevealResponse | null;
      if (
        !payload ||
        payload.type !== DESKTOP_LOCAL_PATH_REVEAL_RESPONSE_TYPE ||
        payload.requestId !== requestId
      ) {
        return;
      }
      cleanup(timeoutId);
      resolve({
        ok: payload.ok === true,
        ...(typeof payload.code === "string" && payload.code.trim()
          ? { code: payload.code.trim() }
          : {}),
        ...(typeof payload.message === "string" && payload.message.trim()
          ? { message: payload.message.trim() }
          : {}),
      });
    };
    const timeoutId = window.setTimeout(() => {
      cleanup(timeoutId);
      reject(new Error("Desktop local path reveal timed out"));
    }, DESKTOP_LOCAL_PATH_REVEAL_TIMEOUT_MS);

    window.addEventListener("message", handleMessage as EventListener);
    if (
      !postDesktopHostMessage({
        type: DESKTOP_LOCAL_PATH_REVEAL_REQUEST_TYPE,
        requestId,
        path: normalized,
      })
    ) {
      cleanup(timeoutId);
      reject(new Error("Desktop local path reveal request failed"));
    }
  });
}
