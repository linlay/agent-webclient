import { dataEndpoints } from "@/shared/data/api/endpoints";
import { requestJson } from "@/shared/data/api/http";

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

export async function requestDictationTicket(signal: AbortSignal): Promise<string> {
  const endpoint = dataEndpoints.dictationTicket;
  const { data } = await requestJson<{ ticket: string }>(endpoint.path, {
    method: endpoint.method,
    signal,
  });
  if (typeof data?.ticket !== "string" || !data.ticket) throw new Error("Missing dictation ticket");
  return data.ticket;
}
