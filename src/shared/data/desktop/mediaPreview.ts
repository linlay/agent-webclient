import {
  DESKTOP_MEDIA_PREVIEW_GLOBAL,
  type DesktopMediaPreviewBridge,
  type DesktopMediaPreviewRequest,
} from "@/shared/contracts/generated/agentWebclientBridge";
import { isDesktopAppMode } from "@/shared/utils/routing";

export async function openDesktopMediaPreview(
  payload: DesktopMediaPreviewRequest,
): Promise<boolean> {
  if (typeof window === "undefined" || !isDesktopAppMode()) {
    return false;
  }
  const host = (window as unknown as Record<string, unknown>)[
    DESKTOP_MEDIA_PREVIEW_GLOBAL
  ] as DesktopMediaPreviewBridge | undefined;
  if (!host || host.version !== 1 || typeof host.open !== "function") {
    return false;
  }
  try {
    const result = await host.open(payload);
    return Boolean(result?.ok);
  } catch {
    return false;
  }
}
