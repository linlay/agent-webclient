/** @jest-environment jsdom */
import { DictationSession } from "./dictationSession";
import { ensureAccessToken } from "@/shared/data/api/http";

let mockSendAudio: (pcm: Uint8Array) => void;
const mockFrame = new Uint8Array(640);
const mockTail = new Uint8Array(2);
const mockCapture = {
  prepare: jest.fn(async () => undefined),
  start: jest.fn(),
  stop: jest.fn((flush: boolean) => { if (flush) mockSendAudio(mockTail); }),
  close: jest.fn(),
  readBands: jest.fn(() => [0.1, 0.2, 0.3, 0.4]),
};

jest.mock("@/features/voice/lib/voiceAudioCapture", () => ({
  VoiceAudioCapture: jest.fn((send: typeof mockSendAudio) => {
    mockSendAudio = send;
    return mockCapture;
  }),
}));
jest.mock("@/shared/data/api/http", () => ({
  ensureAccessToken: jest.fn(async () => "existing-access-token"),
}));

class TestSocket {
  static OPEN = 1;
  static current: TestSocket | undefined;
  readonly send = jest.fn();
  readonly close = jest.fn();
  protocol = "dictation.v1";
  readonly bufferedAmount = 0;
  readonly readyState = TestSocket.OPEN;
  onopen?: () => void;
  onmessage?: (event: { data: string }) => void;

  constructor(readonly url: URL, readonly protocols: string[]) {
    TestSocket.current = this;
  }

  receive(message: Record<string, unknown>) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

describe("DictationSession", () => {
  const originalSocket = globalThis.WebSocket;

  beforeEach(() => {
    globalThis.WebSocket = TestSocket as unknown as typeof WebSocket;
    TestSocket.current = undefined;
    jest.clearAllMocks();
  });
  afterEach(() => { globalThis.WebSocket = originalSocket; });

  it("sends buffered PCM and its tail before stop, then waits for final", async () => {
    const status = jest.fn();
    const transcript = jest.fn();
    const session = new DictationSession(status, transcript);
    await session.start();
    const socket = TestSocket.current!;
    socket.onopen?.();
    expect(socket.url.pathname).toBe("/api/dictation/ws");
    expect(socket.url.search).toBe("");
    expect(socket.protocols).toEqual(["dictation.v1", "bearer.existing-access-token"]);
    mockSendAudio(mockFrame);
    session.stop();
    expect(socket.send.mock.calls).toEqual([[JSON.stringify({ type: "start", version: 1 })]]);
    socket.receive({ type: "ready" });
    expect(socket.send.mock.calls.slice(1)).toEqual([[mockFrame], [mockTail], [JSON.stringify({ type: "stop" })]]);
    socket.receive({ type: "partial", revision: 2, text: "partial" });
    socket.receive({ type: "partial", revision: 1, text: "stale" });
    expect(socket.close).not.toHaveBeenCalled();
    socket.receive({ type: "final", revision: 3, text: "" });
    expect(transcript.mock.calls).toEqual([["partial"], [""]]);
    expect(status).toHaveBeenLastCalledWith("complete");
    expect(socket.close).toHaveBeenCalledTimes(1);
  });

  it("passes microphone band levels through to the capture", () => {
    const session = new DictationSession(jest.fn(), jest.fn());
    expect(session.readBands()).toEqual([0.1, 0.2, 0.3, 0.4]);
    expect(mockCapture.readBands).toHaveBeenCalledTimes(1);
  });

  it("preserves nine seconds of PCM while waiting for a slow upgrade", async () => {
    const status = jest.fn();
    const session = new DictationSession(status, jest.fn());
    await session.start();
    const socket = TestSocket.current!;
    for (let i = 0; i < 450; i++) mockSendAudio(mockFrame);
    socket.onopen?.();
    socket.receive({ type: "ready" });
    expect(status).toHaveBeenLastCalledWith("listening");
    expect(socket.send).toHaveBeenCalledTimes(451);
    session.cancel();
  });

  it("bounds pending PCM to the startup window", async () => {
    const status = jest.fn();
    const session = new DictationSession(status, jest.fn());
    await session.start();
    for (let i = 0; i < 751; i++) mockSendAudio(mockFrame);
    expect(status).toHaveBeenLastCalledWith("error", undefined);
    expect(mockCapture.close).toHaveBeenCalled();
  });

  it.each(["DESKTOP_APP", "DESKTOP_BROWSER_SESSION"])("leaves authentication to %s", async flag => {
    globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { [flag]: "true" };
    try {
      const status = jest.fn();
      const session = new DictationSession(status, jest.fn());
      await session.start();
      const socket = TestSocket.current!;
      expect(ensureAccessToken).not.toHaveBeenCalled();
      expect(socket.protocols).toEqual(["dictation.v1"]);
      socket.protocol = "";
      socket.onopen?.();
      expect(status).toHaveBeenLastCalledWith("error", undefined);
      expect(mockCapture.close).toHaveBeenCalled();
      expect(socket.send).not.toHaveBeenCalled();
    } finally {
      delete globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__;
    }
  });

  it("releases a pending microphone and does not read the access token when cancelled early", async () => {
    const session = new DictationSession(jest.fn(), jest.fn());
    const started = session.start();
    session.cancel();
    await started;
    expect(mockCapture.close).toHaveBeenCalled();
    expect(ensureAccessToken).not.toHaveBeenCalled();
    expect(TestSocket.current).toBeUndefined();
  });
});
