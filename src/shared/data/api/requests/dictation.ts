import { dataEndpoints } from "@/shared/data/api/endpoints";

export const dictationWebSocketPath = "/api/dictation/ws";

export async function getDictationAvailability(signal: AbortSignal): Promise<boolean> {
  const response = await fetch(dataEndpoints.dictationCapabilities.path, {
    signal,
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
  });
  if (!response.ok) return false;
  const { code, data } = await response.json();
  return code === 0 && data?.enabled === true && data.version === 1 &&
    data.websocketPath === dictationWebSocketPath && data.codec === "pcm_s16le" &&
    data.channels === 1 && data.sampleRate === 16000 && data.frameMs === 20;
}
