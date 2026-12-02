import type { EventDetailLevel } from "@/shared/data/eventDetailLevel";
import type { AgentEvent } from "@/shared/contracts/agentEvents";
import type {
  AgentPlatformErrorFrame,
  AgentPlatformPushFrame,
  AgentPlatformRequestFrame,
  AgentPlatformResponseFrame,
  AgentPlatformStreamFrame,
} from "@/shared/contracts/generated/agentWebclientBridge";
import type {
  PushFrame,
  RealtimeConnectionStatus,
} from "@/features/transport/contracts/realtimeTransport";
import {
  decodePlatformAgentEvent,
  decodePlatformApiError,
  decodePlatformApiResponse,
} from "@/features/transport/lib/platformFrameCodec";
import type { ApiResponse } from "@/shared/data/api/dto/common";
import { dataEndpoints } from "@/shared/data/api/endpoints";
import { createCompactId } from "@/shared/utils/compactId";

export type PlatformRequestOptions = {
  targetDeviceId?: string;
  reuseAgentDirectory?: boolean;
  type: string;
  payload?: unknown;
  signal?: AbortSignal;
  /** Frame-level delivery level; omitted follows the Agent default. */
  detail?: EventDetailLevel;
};

type ObservationReceipt = { chatId: string; runId: string; streamId: string };

export type PlatformStreamOptions = {
  onObserving?: (receipt: ObservationReceipt) => void;
  type: string;
  payload: unknown;
  signal?: AbortSignal;
  onEvent: (event: AgentEvent) => void;
  onFrame?: (raw: string) => void;
  onError?: (error: Error) => void;
  onDone?: (reason: string, lastSeq: number) => void;
  requestId?: string;
};

export type PlatformTransportErrorHandler = (
  error: Error,
  context: { id?: string; kind: "request" | "stream" },
) => void;

type PendingRequest = {
  resolve(value: ApiResponse): void;
  reject(error: unknown): void;
  timer: ReturnType<typeof setTimeout>;
  signal?: AbortSignal;
  abortHandler?: () => void;
};

type ActiveStream = {
  expectsReceipt: boolean;
  receipt?: ObservationReceipt;
  options: PlatformStreamOptions;
  abortHandler?: () => void;
};

type PlatformInboundFrame =
  | AgentPlatformResponseFrame
  | AgentPlatformStreamFrame
  | AgentPlatformPushFrame
  | AgentPlatformErrorFrame;

export function createPlatformFrameId(kind: "request" | "stream", nowMs = Date.now()): string {
	return createCompactId(kind === "request" ? "pfr" : "pfs", {
		nowMs,
		overflowMessage: "Platform frame id overflow in the same second",
	});
}

export class PlatformRequestTimeoutError extends Error {
  readonly code = "PLATFORM_REQUEST_TIMEOUT";

  constructor(message = "Platform request timeout") {
    super(message);
    this.name = "PlatformRequestTimeoutError";
  }
}

/**
 * Shared, network-agnostic Platform frame state machine. Concrete drivers own
 * connection liveness and only provide connect/status/send primitives.
 */
export abstract class PlatformFrameClient {
  private readonly pending = new Map<string, PendingRequest>();
  private readonly streams = new Map<string, ActiveStream>();
  private readonly pushListeners = new Set<(frame: PushFrame) => void>();
  private pushHandler?: (frame: PushFrame) => void;
  private transportErrorHandler?: PlatformTransportErrorHandler;

  protected constructor(
    private readonly requestTimeoutMs = 30_000,
    transportErrorHandler?: PlatformTransportErrorHandler,
  ) {
    this.transportErrorHandler = transportErrorHandler;
  }

	abstract connect(signal?: AbortSignal): Promise<void>;
  abstract getStatus(): RealtimeConnectionStatus;
  protected abstract sendRequestFrame(frame: AgentPlatformRequestFrame): void;

  setPushHandler(handler?: (frame: PushFrame) => void): void {
    this.pushHandler = handler;
  }

  setTransportErrorHandler(handler?: PlatformTransportErrorHandler): void {
    this.transportErrorHandler = handler;
  }

  subscribePush(listener: (frame: PushFrame) => void): () => void {
    this.pushListeners.add(listener);
    return () => this.pushListeners.delete(listener);
  }

  async request<T>(options: PlatformRequestOptions): Promise<ApiResponse<T>> {
		await this.connect(options.signal);
    const id = createPlatformFrameId("request");
    return new Promise<ApiResponse<T>>((resolve, reject) => {
      const cleanup = () => this.cleanupPendingRequest(id);
      const abortHandler = () => {
        cleanup();
        reject(new DOMException("The operation was aborted.", "AbortError"));
      };
      if (options.signal?.aborted) {
        abortHandler();
        return;
      }
      options.signal?.addEventListener("abort", abortHandler, { once: true });
      const timer = setTimeout(() => {
        cleanup();
        reject(new PlatformRequestTimeoutError(`Platform request timeout: ${options.type}`));
      }, this.requestTimeoutMs);
      this.pending.set(id, {
        resolve: (value) => {
          cleanup();
          resolve(value as ApiResponse<T>);
        },
        reject: (error) => {
          cleanup();
          reject(error);
        },
        timer,
        signal: options.signal,
        abortHandler,
      });
      try {
        this.sendRequestFrame({
          frame: "request",
          type: options.type,
          id,
          ...(options.targetDeviceId ? { targetDeviceId: options.targetDeviceId } : {}),
          ...(options.detail ? { detail: options.detail } : {}),
          ...(options.payload === undefined ? {} : { payload: options.payload }),
        });
      } catch (error) {
        cleanup();
        reject(error);
      }
    });
  }

  protected requestsObservationReceipt(_options: PlatformStreamOptions): boolean {
    return false;
  }

  stream(options: PlatformStreamOptions): { requestId: string; abort: () => void; observationRequested?: Promise<boolean> } {
    const id = options.requestId || createPlatformFrameId("stream");
    let aborted = false;
    const abort = () => {
      if (aborted) return;
      aborted = true;
      this.cleanupStream(id);
    };
    const abortHandler = () => {
      abort();
      options.onError?.(new DOMException("The operation was aborted.", "AbortError"));
    };
    if (options.signal?.aborted) {
      abortHandler();
      return { requestId: id, abort };
    }
    options.signal?.addEventListener("abort", abortHandler, { once: true });
    const stream: ActiveStream = { options, abortHandler, expectsReceipt: false };
    this.streams.set(id, stream);
    const observationRequested = this.connect(options.signal)
      .then(() => {
        if (aborted || this.streams.get(id) !== stream) return false;
        // Negotiate on this physical connection, including the first request after a reconnect.
        stream.expectsReceipt = this.requestsObservationReceipt(options);
        this.sendRequestFrame({
          frame: "request",
          type: options.type,
          id,
          ...(stream.expectsReceipt ? { observeReceipt: true } : {}),
          payload: options.payload,
        });
        return stream.expectsReceipt;
      })
      .catch((error) => {
        if (this.streams.get(id) === stream) {
          this.cleanupStream(id);
          options.onError?.(error instanceof Error ? error : new Error(String(error)));
        }
        return false;
      });
    return { requestId: id, abort, observationRequested };
  }

  attachRun(
    runId: string,
    agentKey: string,
    lastSeq: number,
    onEvent: (event: AgentEvent) => void,
    onDone?: (reason: string, lastSeq: number) => void,
    signal?: AbortSignal,
  ): { requestId: string; abort: () => void } {
    const requestId = createPlatformFrameId("stream");
    const stream = this.stream({
      type: dataEndpoints.attach.path,
      payload: { runId, agentKey, lastSeq },
      signal,
      onEvent,
      onDone,
      onError: (error) => onDone?.(error.name === "AbortError" ? "detached" : "error", 0),
      requestId,
    });
    return { requestId, abort: stream.abort };
  }

  protected dispatchPlatformFrame(frame: PlatformInboundFrame, raw = JSON.stringify(frame)): void {
    if (frame.frame === "response") {
      if (!frame.id) return;
      const pending = this.pending.get(frame.id);
      if (!pending) {
        const stream = this.streams.get(frame.id);
        if (!stream || !stream.expectsReceipt) return;
        try {
          const { data } = decodePlatformApiResponse<Partial<ObservationReceipt> & { status?: string }>(frame);
          const { chatId, runId, streamId } = data ?? {};
          const requested = stream.options.payload as Partial<ObservationReceipt> | undefined;
          if (frame.type !== stream.options.type || data?.status !== "observing" ||
              typeof chatId !== "string" || !chatId.trim() || typeof runId !== "string" || !runId.trim() ||
              typeof streamId !== "string" || !streamId.trim() ||
              (requested?.chatId && requested.chatId !== chatId) || (requested?.runId && requested.runId !== runId)) {
            throw new Error("Invalid observation receipt");
          }
          if (stream.receipt) {
            if (stream.receipt.chatId !== chatId || stream.receipt.runId !== runId || stream.receipt.streamId !== streamId) {
              throw new Error("Conflicting observation receipt");
            }
            return;
          }
          stream.receipt = { chatId, runId, streamId };
          stream.options.onFrame?.(raw);
          stream.options.onObserving?.(stream.receipt);
        } catch (error) {
          this.cleanupStream(frame.id);
          stream.options.onError?.(error instanceof Error ? error : new Error(String(error)));
        }
        return;
      }
      try {
        pending.resolve(decodePlatformApiResponse(frame));
      } catch (error) {
        const normalized = error instanceof Error ? error : new Error(String(error));
        this.transportErrorHandler?.(normalized, { id: frame.id, kind: "request" });
        pending.reject(normalized);
      }
      return;
    }
    if (frame.frame === "stream") {
      const stream = frame.id ? this.streams.get(frame.id) : null;
      if (!stream || !frame.id) return;
      if (stream.receipt && frame.streamId !== stream.receipt.streamId) {
        this.cleanupStream(frame.id);
        stream.options.onError?.(new Error("Stream ID does not match observation receipt"));
        return;
      }
      stream.options.onFrame?.(raw);
      if (frame.event) {
        const event = decodePlatformAgentEvent(frame.event);
        if (!event) {
          stream.options.onError?.(new Error(
            "time_contract_violation: stream event requires epoch_ms_int64 timestamp",
          ));
          this.cleanupStream(frame.id);
          return;
        }
        stream.options.onEvent(event);
      }
      if (frame.reason) {
        stream.options.onDone?.(frame.reason, typeof frame.lastSeq === "number" ? frame.lastSeq : 0);
        this.cleanupStream(frame.id);
      }
      return;
    }
    if (frame.frame === "push") {
      const type = String(frame.type || "").trim();
      if (type === "connected" || type === "heartbeat" || type === "live.connected") return;
      this.pushHandler?.(frame as PushFrame);
      for (const listener of this.pushListeners) listener(frame as PushFrame);
      return;
    }
    const error = decodePlatformApiError(frame);
    if (!frame.id) return;
    const pending = this.pending.get(frame.id);
    if (pending) {
      this.transportErrorHandler?.(error, { id: frame.id, kind: "request" });
      pending.reject(error);
      return;
    }
    const stream = this.streams.get(frame.id);
    if (stream) {
      this.transportErrorHandler?.(error, { id: frame.id, kind: "stream" });
      stream.options.onError?.(error);
      this.cleanupStream(frame.id);
      return;
    }
    // 请求/流已超时或中止，错误帧失去归属。对 connection_unavailable 这类
    // 连接级错误做窄化兜底，避免静默丢弃；其余迟到/冗余应答帧仍保持忽略。
    if (frame.type === "connection_unavailable") {
      this.handleConnectionError(error);
    }
  }

  protected handleConnectionError(_error: Error): void {
    // 默认忽略；子类按自身连接语义处理（例如置为 error 状态）。
  }

  protected failPlatformFrames(error: Error): void {
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
    for (const [id, stream] of this.streams) {
      stream.options.onError?.(error);
      this.cleanupStream(id);
    }
  }

  protected disposePlatformFrames(error: Error): void {
    this.failPlatformFrames(error);
    this.pushListeners.clear();
    this.pushHandler = undefined;
  }

  private cleanupPendingRequest(id: string): void {
    const pending = this.pending.get(id);
    if (!pending) return;
    clearTimeout(pending.timer);
    if (pending.signal && pending.abortHandler) {
      pending.signal.removeEventListener("abort", pending.abortHandler);
    }
    this.pending.delete(id);
  }

  private cleanupStream(id: string): void {
    const stream = this.streams.get(id);
    if (!stream) return;
    if (stream.options.signal && stream.abortHandler) {
      stream.options.signal.removeEventListener("abort", stream.abortHandler);
    }
    this.streams.delete(id);
  }
}
