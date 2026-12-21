import { t } from "@/shared/i18n/runtime";
import { Pcm16Encoder, VOICE_CHAT_FRAME_BYTES } from "./voiceChatAudio";

// 声纹四段频带（Hz）：从人声基频到主要共振峰，起点避开直流分量。
const BAND_EDGES = [60, 250, 700, 2000, 6000] as const;
const BAND_GAIN = 1.8;
const METER_FFT_SIZE = 512;

export class VoiceAudioCapture {
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private encoder: Pcm16Encoder | null = null;
  private remain = new Uint8Array(0);
  private listening = false;
  private disposed = false;
  private preparing: Promise<void> | null = null;
  // 电平只是界面增强：拿不到分析节点时采集照常工作。
  private analyser: AnalyserNode | null = null;
  private spectrum: Uint8Array<ArrayBuffer> | null = null;
  private sampleRate = 16000;
  private readonly bands: number[] = BAND_EDGES.slice(0, -1).map(() => 0);

  constructor(private readonly send: (pcm: Uint8Array) => void, private readonly failed: (message: string) => void) {}

  get ready(): boolean {
    return !this.disposed && this.context?.state === "running" && this.liveTrack;
  }

  private get liveTrack(): boolean {
    return this.stream?.getAudioTracks().some(track => track.readyState === "live") === true;
  }

  prepare(): Promise<void> {
    if (this.disposed) return Promise.reject(new Error(t("voice.error.microphoneClosed")));
    if (!this.preparing) this.preparing = this.prepareMedia().finally(() => { this.preparing = null; });
    return this.preparing;
  }

  private async prepareMedia(): Promise<void> {
    if (this.ready) return;
    if (this.context && this.context.state !== "closed" && this.liveTrack) {
      await this.context.resume();
      if (!this.disposed && !this.ready) throw new Error(t("voice.error.microphoneResume"));
      return;
    }
    this.releaseMedia();
    // Called from the user's gesture, before the permission await.
    this.context = new AudioContext({ sampleRate: 16000 });
    const resumed = this.context.resume().then(() => null, (error: unknown) => error);
    const permission = navigator.mediaDevices.getUserMedia({ audio: {
      channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true,
    } });
    const stream = await permission;
    if (this.disposed) {
      stream.getTracks().forEach(track => track.stop());
      await resumed;
      return;
    }
    this.stream = stream;
    const resumeError = await resumed;
    if (resumeError) throw resumeError;
    let context = this.context;
    if (!context || this.disposed) return;
    let source: MediaStreamAudioSourceNode;
    try {
      source = context.createMediaStreamSource(stream);
    } catch (error) {
      // Firefox cannot connect a microphone to a context at another sample
      // rate; the encoder resamples from the default context's rate instead.
      if (!(error instanceof DOMException) || error.name !== "NotSupportedError") throw error;
      void context.close().catch(() => undefined);
      context = new AudioContext();
      this.context = context;
      await context.resume();
      if (this.disposed) return;
      source = context.createMediaStreamSource(stream);
    }
    this.source = source;
    this.attachMeter(context, source);
    this.processor = context.createScriptProcessor(1024, 1, 1);
    this.processor.onaudioprocess = event => {
      if (!this.listening || !this.encoder) return;
      const bytes = this.encoder.encode(event.inputBuffer.getChannelData(0));
      const merged = new Uint8Array(this.remain.length + bytes.length);
      merged.set(this.remain);
      merged.set(bytes, this.remain.length);
      let offset = 0;
      while (offset + VOICE_CHAT_FRAME_BYTES <= merged.length) {
        this.send(merged.slice(offset, offset + VOICE_CHAT_FRAME_BYTES));
        offset += VOICE_CHAT_FRAME_BYTES;
      }
      this.remain = merged.slice(offset);
    };
    this.source.connect(this.processor);
    this.processor.connect(context.destination);
    const unavailable = () => {
      if (this.listening && !this.ready) this.failed(t("voice.error.microphoneUnavailable"));
    };
    context.onstatechange = unavailable;
    stream.getAudioTracks().forEach(track => { track.onended = unavailable; });
    if (!this.ready) throw new Error(t("voice.error.microphoneStart"));
  }

  start(): void {
    if (!this.ready || !this.context) throw new Error(t("voice.error.microphoneNotReady"));
    this.encoder = new Pcm16Encoder(this.context.sampleRate);
    this.remain = new Uint8Array(0);
    this.listening = true;
  }

  stop(flush = false): void {
    this.listening = false;
    if (flush && this.remain.length) this.send(this.remain);
    this.remain = new Uint8Array(0);
  }

  close(): void {
    this.disposed = true;
    this.releaseMedia();
  }

  /**
   * 分频段电平（0..1，低频到高频），供界面声纹使用。
   * 返回的数组在多次调用间复用；没有在采集时恒为 0。
   */
  readBands(): readonly number[] {
    const analyser = this.analyser;
    if (!analyser || !this.listening) {
      this.bands.fill(0);
      return this.bands;
    }
    const spectrum = this.spectrum ?? (this.spectrum = new Uint8Array(analyser.frequencyBinCount));
    analyser.getByteFrequencyData(spectrum);
    const hzPerBin = this.sampleRate / analyser.fftSize;
    for (let band = 0; band < this.bands.length; band += 1) {
      const from = Math.max(1, Math.floor(BAND_EDGES[band] / hzPerBin));
      const to = Math.min(spectrum.length, Math.ceil(BAND_EDGES[band + 1] / hzPerBin));
      let sum = 0;
      for (let index = from; index < to; index += 1) sum += spectrum[index];
      const average = to > from ? sum / (to - from) / 255 : 0;
      this.bands[band] = Math.min(1, average * BAND_GAIN);
    }
    return this.bands;
  }

  /** AnalyserNode 是自动拉取节点，不必再接 destination；接不上就放弃电平。 */
  private attachMeter(context: AudioContext, source: MediaStreamAudioSourceNode): void {
    this.analyser = null;
    this.spectrum = null;
    try {
      const analyser = context.createAnalyser();
      analyser.fftSize = METER_FFT_SIZE;
      analyser.smoothingTimeConstant = 0.6;
      source.connect(analyser);
      this.analyser = analyser;
      this.sampleRate = context.sampleRate;
    } catch {
      this.analyser = null;
    }
  }

  private releaseMedia(): void {
    this.stop();
    if (this.context) this.context.onstatechange = null;
    this.stream?.getAudioTracks().forEach(track => { track.onended = null; });
    if (this.processor) this.processor.onaudioprocess = null;
    this.processor?.disconnect();
    this.analyser?.disconnect();
    this.source?.disconnect();
    this.stream?.getTracks().forEach(track => track.stop());
    void this.context?.close().catch(() => undefined);
    this.processor = null;
    this.source = null;
    this.stream = null;
    this.context = null;
    this.analyser = null;
    this.spectrum = null;
    this.bands.fill(0);
  }
}
