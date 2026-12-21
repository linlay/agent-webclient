import { VoiceAudioCapture } from "@/features/voice/lib/voiceAudioCapture";
import { dictationWebSocketPath, usesDictationHostAuth } from "@/shared/data/api/requests/dictation";
import { ensureAccessToken } from "@/shared/data/api/http";

type DictationStatus = "listening" | "finishing" | "fallback" | "complete" | "error";

const startupSeconds = 15;
// Mono PCM16 at 16 kHz. The initial flush can queue the entire startup window.
const maxBufferedBytes = startupSeconds * 16_000 * 2;

export class DictationSession {
  private readonly capture = new VoiceAudioCapture(
    pcm => this.sendAudio(pcm),
    () => this.fail(),
  );
  private socket: WebSocket | null = null;
  private pending: Uint8Array[] = [];
  private pendingBytes = 0;
  private timer: number | undefined;
  private recording = false;
  private ready = false;
  private finishing = false;
  private closed = false;
  private revision = 0;

  constructor(
    private readonly status: (status: DictationStatus, detail?: string) => void,
    private readonly transcript: (text: string) => void,
  ) {}

  async start(): Promise<void> {
    try {
      await this.capture.prepare();
      if (this.closed) return;
      this.capture.start();
      this.recording = true;
      this.scheduleTimeout(startupSeconds * 1000);
      const hosted = usesDictationHostAuth();
      const token = hosted ? "" : await ensureAccessToken();
      if (this.closed) return;
      if (!hosted && !token) {
        this.fail("invalid_access_token");
        return;
      }

      const url = new URL(dictationWebSocketPath, window.location.href);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      const socket = this.socket = new WebSocket(url, token ? ["dictation.v1", `bearer.${token}`] : ["dictation.v1"]);
      socket.onopen = () => {
        if (socket.protocol !== "dictation.v1") { this.fail(); return; }
        this.sendControl({ type: "start", version: 1 });
      };
      socket.onmessage = event => this.receive(event.data);
      socket.onerror = () => this.fail();
      socket.onclose = () => this.fail();
    } catch {
      this.fail();
    }
  }

  stop(): void {
    if (this.closed || this.finishing) return;
    if (!this.recording) {
      this.complete();
      return;
    }
    this.beginFinishing();
    this.capture.stop(true);
    this.capture.close();
    if (this.ready) this.sendControl({ type: "stop" });
  }

  /** 麦克风分频段电平，供输入框声纹使用；空闲时恒为 0。 */
  readBands(): readonly number[] {
    return this.capture.readBands();
  }

  cancel(): void {
    if (!this.closed && this.socket?.readyState === WebSocket.OPEN) {
      this.sendControl({ type: "cancel" });
    }
    this.close();
  }

  private sendControl(message: Record<string, string | number>): void {
    if (this.closed) return;
    try {
      this.socket?.send(JSON.stringify(message));
    } catch {
      this.fail();
    }
  }

  private sendAudio(pcm: Uint8Array): void {
    if (this.closed) return;
    if (!this.ready) {
      this.pendingBytes += pcm.byteLength;
      if (this.pendingBytes > maxBufferedBytes) {
        this.fail();
        return;
      }
      this.pending.push(pcm);
      return;
    }
    if (!this.socket || this.socket.bufferedAmount + pcm.byteLength > maxBufferedBytes) {
      this.fail();
      return;
    }
    try {
      this.socket.send(pcm);
    } catch {
      this.fail();
    }
  }

  private receive(data: unknown): void {
    if (this.closed) return;
    try {
      if (typeof data !== "string") throw new Error("Expected a dictation control message");
      const message = JSON.parse(data);
      switch (message.type) {
        case "ready":
          if (this.ready) return;
          this.ready = true;
          if (!this.finishing) {
            window.clearTimeout(this.timer);
            this.status(message.vocabulary === "fallback" ? "fallback" : "listening");
          }
          for (const pcm of this.pending) this.sendAudio(pcm);
          this.pending = [];
          this.pendingBytes = 0;
          if (this.finishing) this.sendControl({ type: "stop" });
          break;
        case "partial":
        case "final":
          if (!this.ready || !Number.isSafeInteger(message.revision) || typeof message.text !== "string") {
            throw new Error("Invalid dictation transcript");
          }
          if (message.revision <= this.revision) return;
          this.revision = message.revision;
          this.transcript(message.text);
          if (message.type === "final") this.complete();
          break;
        case "stopping":
          this.beginFinishing();
          this.capture.close();
          break;
        case "cancelled":
          this.complete();
          break;
        case "error":
          this.fail(typeof message.code === "string" ? message.code : undefined);
          break;
        default:
          this.fail();
      }
    } catch {
      this.fail();
    }
  }

  private beginFinishing(): void {
    this.finishing = true;
    this.status("finishing");
    this.scheduleTimeout(15_000);
  }

  private scheduleTimeout(delay: number): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.fail(), delay);
  }

  private complete(): void {
    if (this.closed) return;
    this.close();
    this.status("complete");
  }

  private fail(detail?: string): void {
    if (this.closed) return;
    this.close();
    this.status("error", detail);
  }

  private close(): void {
    if (this.closed) return;
    this.closed = true;
    window.clearTimeout(this.timer);
    this.capture.close();
    this.socket?.close();
    this.pending = [];
  }
}
