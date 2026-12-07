import type { VoiceCapabilities } from "@/shared/data/api/dto/voice";
import type { VoiceChatState } from "./voiceState";
import { VoiceAudioCapture } from "./voiceAudioCapture";
import { VoiceAudioPlayer } from "./voiceAudioPlayer";

type SessionOptions = {
  capabilities: VoiceCapabilities;
  agentKey: string;
  chatId: string;
  newChat?: boolean;
  voice: string;
  patch: (patch: Partial<VoiceChatState>) => void;
  onRun: (chatId: string, runId: string) => void;
};

// One connection owns only its microphone, playback and current media controls.
export class VoiceSession {
  private socket: WebSocket | null = null;
  private readonly capture = new VoiceAudioCapture(pcm => this.sendPCM(pcm), message => this.fail(message));
  private readonly player = new VoiceAudioPlayer(() => this.playbackDrained(), message => {
    this.playbackFailed = true;
    this.lastError = message;
    this.options.patch({ status: "error", error: message });
  });
  private closed = false;
  private ready = false;
  private listening = false;
  private recognizing = false;
  private aborting = false;
  private controlTimer: ReturnType<typeof setTimeout> | null = null;
  private sessionId = "";
  private turn = 0;
  private listenRequestId = "";
  private pendingListen: { pcm: Uint8Array[]; bytes: number; stop: boolean } | null = null;
  private sampleRate = 24000;
  private runId = "";
  private awaitingId = "";
  private runComplete = false;
  private speech: { id: string; purpose: "final" | "question" | "notice"; done: boolean } | null = null;
  private preparingCapture: object | null = null;
  private receivingAudio = false;
  private playbackFailed = false;
  private lastError = "";

  constructor(private readonly options: SessionOptions) {}

  async prepare(): Promise<void> {
    try {
      await Promise.all([this.player.prepare(), this.capture.prepare()]);
    } catch (error) {
      this.close();
      throw error;
    }
  }

  connect(token: string): void {
    if (this.closed) return;
    const { capabilities, agentKey, chatId, newChat, voice } = this.options;
    if (capabilities.version !== 2) throw new Error("Unsupported voice protocol version");
    const url = new URL(capabilities.websocketPath, window.location.href);
    if (url.origin !== window.location.origin || url.pathname !== "/api/voice/ws" || url.search || url.hash) {
      throw new Error("Invalid voice WebSocket path");
    }
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(url.href, token ? [`bearer.${token}`] : []);
    this.socket = socket;
    socket.binaryType = "arraybuffer";
    this.controlTimer = setTimeout(() => this.fail("Voice handshake timed out"), 10000);
    socket.onopen = () => this.send({ type: "hello", version: 2, agentKey,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      ...(chatId ? { chatId } : {}), voice,
      ...(newChat ? { newChat: true } : {}),
      audio: {
        input: { codec: "pcm_s16le", sampleRate: 16000, channels: 1, frameMs: 20 },
        output: { codec: "pcm_s16le", sampleRate: this.sampleRate },
      },
    });
    socket.onmessage = event => {
      if (this.closed) return;
      try {
        if (event.data instanceof ArrayBuffer) {
          if (!this.aborting && this.receivingAudio && !this.playbackFailed) this.player.append(event.data);
          return;
        }
        if (typeof event.data !== "string") throw new Error("Invalid voice message");
        this.receive(JSON.parse(event.data) as Record<string, unknown>);
      } catch (error) { this.fail(error instanceof Error ? error.message : String(error)); }
    };
    socket.onerror = () => this.fail("Voice connection failed");
    socket.onclose = () => {
      // A server error just before close explains the disconnect better.
      if (!this.closed) this.fail(this.lastError || "Voice disconnected. Reconnect to start a new session.");
    };
  }

  private send(message: Record<string, unknown>): void {
    if (!this.closed && this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private sendPCM(pcm: Uint8Array): void {
    if (!this.listening || this.aborting || this.closed || this.socket?.readyState !== WebSocket.OPEN) return;
    if (this.pendingListen) {
      // Keep up to 500 ms of PCM until the server confirms this turn.
      if (this.pendingListen.bytes + pcm.byteLength > 16000) {
        this.fail("Voice listen confirmation buffer exceeded");
        return;
      }
      this.pendingListen.pcm.push(pcm.slice());
      this.pendingListen.bytes += pcm.byteLength;
      return;
    }
    this.writePCM(pcm);
  }

  private writePCM(pcm: Uint8Array): void {
    if (this.socket?.readyState !== WebSocket.OPEN) return;
    if (this.socket.bufferedAmount > 64000) { this.fail("Microphone send buffer exceeded"); return; }
    this.socket.send(pcm);
  }

  listen(): void {
    if (!this.ready || this.closed || this.aborting || this.recognizing || this.awaitingId || this.receivingAudio || this.player.playing) return;
    if (this.preparingCapture) return;
    if (!this.capture.ready) {
      const preparation = {};
      this.preparingCapture = preparation;
      this.controlTimer = setTimeout(() => this.fail("Microphone recovery timed out"), 10000);
      this.options.patch({ status: "connecting" });
      void this.capture.prepare().then(() => {
        if (this.preparingCapture !== preparation) return;
        this.preparingCapture = null;
        this.clearTimer();
        this.listen();
      }).catch(error => {
        if (this.preparingCapture === preparation) this.fail(error instanceof Error ? error.message : String(error));
      });
      return;
    }
    this.turn++;
    this.runComplete = false;
    this.speech = null;
    this.lastError = "";
    this.listenRequestId = `voice:${this.sessionId}:${this.turn}`;
    this.pendingListen = { pcm: [], bytes: 0, stop: false };
    this.controlTimer = setTimeout(() => this.fail("Voice listen confirmation timed out"), 5000);
    this.send({ type: "listen", state: "start", requestId: this.listenRequestId, turn: this.turn, intent: "conversation" });
    this.listening = true;
    this.recognizing = true;
    this.capture.start();
    this.options.patch({ status: "listening", error: "", awaiting: false });
  }

  stopListening(): void {
    if (!this.listening) return;
    this.capture.stop(true); // Keep the even short tail ahead of listen(stop).
    if (this.closed) return;
    this.listening = false;
    if (this.pendingListen) this.pendingListen.stop = true;
    else this.sendListenStop();
    this.options.patch({ status: "thinking" });
  }

  private sendListenStop(): void {
    this.send({ type: "listen", state: "stop", requestId: this.listenRequestId, turn: this.turn });
  }

  abort(): void {
    if (!this.ready || this.closed || this.aborting) return;
    this.aborting = true;
    this.clearTimer();
    this.pendingListen = null;
    this.preparingCapture = null;
    this.listening = false;
    this.recognizing = false;
    this.receivingAudio = false;
    this.capture.stop();
    this.player.stop();
    this.options.patch({ status: "thinking", awaiting: false });
    this.send({ type: "abort", reason: "user_stop" });
    this.controlTimer = setTimeout(() => this.fail("Voice abort timed out"), 5000);
  }

  setMuted(muted: boolean): void { this.player.setMuted(muted); }

  private receive(message: Record<string, unknown>): void {
    const type = message.type;
    if (type === "hello") {
      if (this.ready || message.version !== 2 || message.agentKey !== this.options.agentKey || typeof message.chatId !== "string") throw new Error("Invalid voice hello");
      if (typeof message.sessionId !== "string" || !message.sessionId) throw new Error("Invalid voice session identity");
      const audio = message.audio as { output?: { codec?: string; sampleRate?: number; channels?: number } } | undefined;
      if (audio?.output?.codec !== "pcm_s16le" || audio.output.channels !== 1 || ![16000, 24000].includes(audio.output.sampleRate || 0)) throw new Error("Unsupported voice output");
      this.sessionId = message.sessionId;
      this.sampleRate = audio.output.sampleRate!;
      this.ready = true;
      this.clearTimer();
      this.options.patch({ sessionActive: true, error: "" });
      this.listen();
      return;
    }
    if (type === "listen.ready") {
      if (this.aborting) return;
      const pending = this.pendingListen;
      if (!pending || message.turn !== this.turn || message.requestId !== this.listenRequestId) throw new Error("Invalid listen confirmation");
      this.pendingListen = null;
      this.clearTimer();
      for (const pcm of pending.pcm) {
        this.writePCM(pcm);
        if (this.closed) return;
      }
      if (pending.stop) this.sendListenStop();
      return;
    }
    if (type === "error") {
      const error = String(message.msg || message.code || "Voice failed");
      if (!this.ready || message.code === "invalid_request") { this.fail(error); return; }
      if (this.aborting) return;
      if (message.turn !== this.turn) return;
      if (this.pendingListen) { this.fail(error); return; }
      // Recognition can finish after capture stopped, but never owns playback.
      if (["asr_failed", "recording_limit", "transcript_limit", "invalid_audio", "audio_overflow"].includes(String(message.code)) && !this.recognizing) return;
      this.endTurn(error, message.code === "tts_failed");
      return;
    }
    if (type === "abort") {
      if (!this.aborting) return;
      if (!Number.isSafeInteger(message.turn) || (message.turn as number) < 0) throw new Error("Invalid abort turn");
      this.turn = message.turn as number;
      this.clearTimer();
      this.aborting = false;
      this.runId = "";
      this.awaitingId = "";
      this.runComplete = false;
      this.speech = null;
      this.listen();
      return;
    }
    if (!this.ready || this.aborting) return;
    // Run and awaiting messages use Runtime IDs, independent of media turns.
    if (type === "run") {
      if (typeof message.runId !== "string" || !message.runId) throw new Error("Invalid voice Run");
      if (message.state === "start" && typeof message.chatId === "string") {
        this.runId = message.runId;
        this.options.onRun(message.chatId, message.runId);
      } else if (message.state === "end" && message.runId === this.runId) {
        this.runId = "";
        this.runComplete = message.finishReason === "complete";
        if (this.runComplete) {
          this.awaitingId = "";
          this.options.patch({ awaiting: false });
        }
      }
      return;
    }
    if (type === "awaiting") {
      if (!this.runId || message.runId !== this.runId || typeof message.awaitingId !== "string") return;
      if (message.state === "resolved" && message.awaitingId === this.awaitingId) {
        this.awaitingId = "";
        this.options.patch({ awaiting: false, status: "thinking" });
      } else if (message.state === "ask" || message.state === "updated") {
        this.awaitingId = message.awaitingId;
        this.options.patch({ awaiting: true, status: "thinking" });
      }
      return;
    }
    if (this.pendingListen || message.turn !== this.turn) return;
    if (type === "stt") {
      if (!this.recognizing) return;
      const text = String(message.text || "");
      if (text) this.options.patch({ partialUserText: text, partialAssistantText: "" });
      if (message.final === true) {
        this.capture.stop();
        this.listening = false;
        this.recognizing = false;
        if (text) this.options.patch({ status: "thinking" });
        else if (message.pendingResult !== true) this.listen();
      }
    } else if (type === "tts") {
      if (message.state === "start") {
        if (typeof message.speechId !== "string" || !message.speechId ||
            (message.purpose !== "final" && message.purpose !== "question" && message.purpose !== "notice")) throw new Error("Invalid voice speech");
        this.capture.stop();
        this.listening = false;
        this.recognizing = false;
        this.speech = { id: message.speechId, purpose: message.purpose, done: false };
        this.receivingAudio = true;
        this.playbackFailed = false;
        this.player.start(this.sampleRate);
        this.options.patch({ status: "speaking", partialAssistantText: String(message.text || "") });
      } else if (message.state === "stop") {
        if (!this.speech || message.speechId !== this.speech.id || message.purpose !== this.speech.purpose) return;
        this.receivingAudio = false;
        this.speech.done = message.reason === "done";
        if (!this.playbackFailed) this.player.finish();
      }
    }
  }

  // Keeps the connection so the user can speak again without a new hello.
  private endTurn(error: string, keepAudio = false): void {
    this.lastError = error;
    this.preparingCapture = null;
    this.pendingListen = null;
    this.clearTimer();
    this.capture.stop();
    if (!keepAudio) this.player.stop();
    this.listening = false;
    this.recognizing = false;
    this.receivingAudio = false;
    this.awaitingId = "";
    this.runComplete = false;
    this.speech = null;
    this.options.patch({ status: "error", error, awaiting: false });
  }

  private playbackDrained(): void {
    if (this.closed || this.aborting || this.playbackFailed) return;
    if (this.runComplete && this.speech?.purpose === "final" && this.speech.done && !this.awaitingId) this.listen();
    else if (this.awaitingId) this.options.patch({ status: "thinking" });
  }

  private clearTimer(): void {
    if (this.controlTimer) clearTimeout(this.controlTimer);
    this.controlTimer = null;
  }

  private fail(message: string): void {
    if (this.closed) return;
    this.close();
    this.options.patch({ status: "error", error: message, sessionActive: false });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.preparingCapture = null;
    this.pendingListen = null;
    this.clearTimer();
    this.capture.close();
    this.player.close();
    if (this.socket) {
      this.socket.onopen = this.socket.onmessage = this.socket.onerror = this.socket.onclose = null;
      this.socket.close();
      this.socket = null;
    }
  }
}
