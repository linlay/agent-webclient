import { createRequestId, ensureAccessToken } from "@/shared/data";
import type { ReadAloudCapabilities } from "@/shared/data/api/dto/voice";
import { isDesktopAppMode } from "@/shared/utils/routing";
import { VoiceAudioPlayer } from "./voiceAudioPlayer";

export const READ_ALOUD_PATH = "/api/voice/read-aloud/ws";

export type ReadTarget = { chatId: string; runId: string; contentId: string };
type Playback = {
  playing: () => void;
  cache: (frames: ArrayBuffer[]) => void;
  done: (failed: boolean) => void;
};

// One click owns a player and, on a cache miss, one short-lived socket.
// End of transmission and end of audible playback are separate events.
export function readAloud(
  target: ReadTarget, options: ReadAloudCapabilities, cached: ArrayBuffer[] | undefined, events: Playback,
): () => void {
  const { sampleRate, cacheBytes, timeoutMs } = options;
  let socket: WebSocket | null = null;
  let closed = false;
  let ready = false;
  let bytes = 0;
  let frames: ArrayBuffer[] | undefined = [];
  const requestId = createRequestId("read");
  const player = new VoiceAudioPlayer(() => finish(false), () => finish(true));
  let timer = setTimeout(() => finish(true), timeoutMs);

  function disconnect(cancel: boolean) {
    clearTimeout(timer);
    const ws = socket;
    socket = null;
    if (!ws) return;
    ws.onmessage = ws.onopen = ws.onclose = ws.onerror = null;
    if (cancel && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "read.cancel", requestId }));
    }
    ws.close();
  }

  function finish(failed: boolean) {
    if (closed) return;
    closed = true;
    player.close();
    disconnect(true);
    events.done(failed);
  }

  function receive(data: unknown) {
    if (!socket || closed) return;
    clearTimeout(timer);
    timer = setTimeout(() => finish(true), timeoutMs);
    try {
      if (data instanceof ArrayBuffer && ready) {
        player.append(data);
        if (closed) return;
        if (!bytes) events.playing();
        bytes += data.byteLength;
        if (bytes > cacheBytes) frames = undefined;
        frames?.push(data);
        return;
      }
      const msg = typeof data === "string" && JSON.parse(data);
      if (msg.requestId !== requestId) return finish(true);
      if (msg.type === "read.ready" && !ready && msg.codec === "pcm_s16le" && msg.sampleRate === sampleRate) {
        ready = true;
      } else if (msg.type === "read.end" && bytes > 0) {
        disconnect(false);
        if (frames) events.cache(frames);
        player.finish();
      } else {
        finish(true);
      }
    } catch {
      finish(true);
    }
  }

  // Resume Web Audio inside the click, before awaiting authentication.
  void player.prepare().then(async () => {
    if (closed) return;
    player.start(sampleRate);
    if (cached) {
      clearTimeout(timer);
      events.playing();
      player.replay(cached);
      return;
    }
    const token = isDesktopAppMode() ? "" : await ensureAccessToken();
    if (closed) return;
    const url = new URL(READ_ALOUD_PATH, window.location.href);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(url.href, token ? [`bearer.${token}`] : []);
    socket = ws;
    ws.binaryType = "arraybuffer";
    ws.onopen = () => ws.send(JSON.stringify({
      type: "read.start", version: 1, requestId,
      chatId: target.chatId, runId: target.runId, contentId: target.contentId,
    }));
    ws.onmessage = event => receive(event.data);
    ws.onclose = ws.onerror = () => finish(true);
  }).catch(() => finish(true));
  return () => finish(false);
}
