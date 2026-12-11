import { dataEndpoints } from "@/shared/data/api/endpoints";
import { ApiError, requestWithAuth } from "@/shared/data/api/http";
import { readRuntimeConfigValue } from "@/shared/config/runtimeConfig";
import { isDesktopAppMode } from "@/shared/utils/routing";

export function usesDictationHostAuth(): boolean {
  return isDesktopAppMode() || readRuntimeConfigValue("DESKTOP_BROWSER_SESSION") === "true";
}

export const dictationWebSocketPath = "/api/dictation/ws";

export async function getDictationAvailability(signal: AbortSignal): Promise<boolean> {
  const response = await requestWithAuth(dataEndpoints.dictationCapabilities.path, {
    signal,
    cache: "no-store",
    includePlatformAuth: !usesDictationHostAuth(),
    redirect: "error",
  });
  if (!response.ok) throw new ApiError("Dictation capability request failed", { status: response.status });
  const { code, data } = await response.json();
  return code === 0 && data?.enabled === true && data.version === 1 &&
    data.websocketPath === dictationWebSocketPath && data.codec === "pcm_s16le" &&
    data.channels === 1 && data.sampleRate === 16000 && data.frameMs === 20;
}
