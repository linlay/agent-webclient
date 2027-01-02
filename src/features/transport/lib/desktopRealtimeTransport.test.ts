import { configureDataRequestExecutor } from "@/shared/data/api/dataRequestExecutor";
import { getModelOptions, updateAgentModelConfig } from "@/shared/data/api/routedClient";
import { requestPlatformData } from "./platformDataRequestTransport";
import type {
  AgentPlatformRequestFrame,
  AgentPlatformRealtimeFrame,
  DesktopPlatformConnectionState,
  DesktopPlatformFramePort,
  DesktopPlatformSession,
  DesktopPlatformSessionClose,
} from "@/shared/contracts/generated/agentWebclientBridge";
import { DesktopRealtimeTransport } from "@/features/transport/lib/desktopRealtimeTransport";
import { getDesktopPlatformFrameClient } from "@/features/transport/lib/desktopPlatformFrameClientRegistry";
import {
  DESKTOP_LIVE_SURFACE_ACTIVE_EVENT,
  DESKTOP_SURFACE_ACTIVE_CHANGED_MESSAGE_TYPE,
  SERVICE_WEBVIEW_BRIDGE_SURFACE_LIFECYCLE_CHANNEL,
} from "@/shared/data/desktop/desktopSurfaceLifecycle";

class FakeDesktopPlatformSession implements DesktopPlatformSession {
  readonly sent: Array<Record<string, unknown>> = [];
  closeCalls = 0;
  private readonly frameListeners = new Set<(frame: any) => void>();
  private readonly stateListeners = new Set<(state: DesktopPlatformConnectionState) => void>();
  private readonly closeListeners = new Set<(event: DesktopPlatformSessionClose) => void>();

  connected(): void {
    this.state({
      phase: "connected",
      logicalGeneration: 1,
      physicalGeneration: 1,
      reconnectCount: 0,
      retryable: false,
      physicalSessionId: "ws-test",
    });
  }

  state(state: DesktopPlatformConnectionState): void {
    for (const listener of this.stateListeners) listener(state);
  }

  send(frame: AgentPlatformRequestFrame): void {
    this.sent.push(frame);
  }

  close(reason: "surface_inactive" | "disposed" = "disposed"): void {
    this.closeCalls += 1;
    this.closed({ reason });
  }

  closed(event: DesktopPlatformSessionClose): void {
    for (const listener of this.closeListeners) listener(event);
  }

  captureListeners() {
    return {
      frames: [...this.frameListeners],
      states: [...this.stateListeners],
      closes: [...this.closeListeners],
    };
  }

  onFrame(listener: (frame: Exclude<AgentPlatformRealtimeFrame, AgentPlatformRequestFrame>) => void): () => void {
    this.frameListeners.add(listener);
    return () => this.frameListeners.delete(listener);
  }

  onState(listener: (state: DesktopPlatformConnectionState) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  onClose(listener: (event: DesktopPlatformSessionClose) => void): () => void {
    this.closeListeners.add(listener);
    return () => this.closeListeners.delete(listener);
  }

  frame(frame: Record<string, unknown>): void {
    for (const listener of this.frameListeners) listener(frame);
  }
}

async function flush(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

describe("DesktopRealtimeTransport", () => {
  it("replaces a retired session once automatically while keeping the registered client and push subscribers", async () => {
    const first = new FakeDesktopPlatformSession();
    const second = new FakeDesktopPlatformSession();
    const createSession = jest.fn()
      .mockReturnValueOnce(first)
      .mockReturnValueOnce(second);
    const transport = new DesktopRealtimeTransport({ transportVersion: 2, createSession });
    const client = getDesktopPlatformFrameClient()!;
    const statuses: string[] = [];
    const pushes = jest.fn();
    transport.subscribeStatus((status) => statuses.push(status));
    const unsubscribePush = transport.push.subscribe({ types: ["chat.updated"] }, pushes);
    first.connected();
    const abandoned = client.request({ type: "/api/chat", payload: { chatId: "chat-1" } });
    const failure = expect(abandoned).rejects.toMatchObject({ code: "DESKTOP_FRAME_PORT_CLOSED", retryable: true });
    await flush();
    first.closed({ reason: "surface_inactive" });
    await failure;
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(transport.getStatus()).toBe("disconnected");

    await flush();
    expect(createSession).toHaveBeenCalledTimes(2);
    expect(getDesktopPlatformFrameClient()).toBe(client);
    expect(transport.getStatus()).toBe("connecting");
    const retry = client.request({ type: "/api/chat", payload: { chatId: "chat-1" } });
    expect(createSession).toHaveBeenCalledTimes(2);
    second.connected();
    await flush();
    const request = second.sent.find((frame) => frame.type === "/api/chat")!;
    second.frame({ frame: "response", id: request.id, code: 0, data: { chatId: "chat-1" } });
    await expect(retry).resolves.toMatchObject({ data: { chatId: "chat-1" } });
    second.frame({ frame: "push", type: "chat.updated", data: { chatId: "chat-1" } });
    expect(pushes).toHaveBeenCalledTimes(1);
    expect(first.sent).toHaveLength(1);
    expect(second.sent).toHaveLength(1);
    expect(statuses).toEqual(expect.arrayContaining(["disconnected", "connecting", "connected"]));
    unsubscribePush();
    transport.dispose();
  });

  it("ends the old Run without replaying its query and ignores queued callbacks from the retired generation", async () => {
    const first = new FakeDesktopPlatformSession();
    const second = new FakeDesktopPlatformSession();
    const createSession = jest.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const transport = new DesktopRealtimeTransport({ transportVersion: 2, createSession });
    const client = getDesktopPlatformFrameClient()!;
    const onEvent = jest.fn();
    const execution = transport.runs.startQuery({
      requestId: "req-retire",
      message: "do this once",
      owner: { kind: "agent", agentKey: "agent-1" },
      onEvent,
    });
    first.connected();
    await flush();
    const query = first.sent.find((frame) => frame.type === "/api/query")!;
    first.frame({ frame: "stream", id: query.id, event: {
      type: "run.start", chatId: "chat-1", runId: "run-1", agentKey: "agent-1", seq: 1,
      timestamp: 1_786_890_000_001,
    } });
    await execution.identity;
    const stale = first.captureListeners();
    first.closed({ reason: "surface_inactive" });
    await expect(execution.completion).resolves.toMatchObject({
      reason: "error", error: { code: "DESKTOP_FRAME_PORT_CLOSED" },
    });
    expect(createSession).toHaveBeenCalledTimes(1);

    const reading = client.request({ type: "/api/chat", payload: { chatId: "chat-1" } });
    second.connected();
    await flush();
    const request = second.sent[0];
    // These callbacks were captured before unsubscribe, as though delivery had already been queued.
    for (const listener of stale.states) listener({
      phase: "closed", logicalGeneration: 1, physicalGeneration: 1, reconnectCount: 0, retryable: false,
    });
    for (const listener of stale.closes) listener({ reason: "protocol_mismatch" });
    for (const listener of stale.frames) {
      listener({ frame: "response", id: request.id, code: 0, data: { stale: true } });
      listener({ frame: "stream", id: query.id, event: {
        type: "content.delta", delta: "stale", seq: 2, timestamp: 1_786_890_000_002,
      } });
    }
    expect(transport.getStatus()).toBe("connected");
    second.frame({ frame: "response", id: request.id, code: 0, data: { fresh: true } });
    await expect(reading).resolves.toMatchObject({ data: { fresh: true } });
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(second.sent.map((frame) => frame.type)).toEqual(["/api/chat"]);
    transport.dispose();
  });

  it("shares one replacement session across concurrent retries and respects an aborted caller", async () => {
    const first = new FakeDesktopPlatformSession();
    const second = new FakeDesktopPlatformSession();
    const createSession = jest.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const transport = new DesktopRealtimeTransport({ transportVersion: 2, createSession });
    const client = getDesktopPlatformFrameClient()!;
    first.closed({ reason: "surface_inactive" });
    const controller = new AbortController();
    controller.abort();
    await expect(client.connect(controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(createSession).toHaveBeenCalledTimes(1);
    const firstRetry = client.connect();
    const secondRetry = client.connect();
    expect(createSession).toHaveBeenCalledTimes(2);
    second.connected();
    await expect(Promise.all([firstRetry, secondRetry])).resolves.toEqual([undefined, undefined]);
    transport.dispose();
  });

  it("opens a fresh session for a new Chat query after closure without preallocating Chat or Run identities", async () => {
    const first = new FakeDesktopPlatformSession();
    const second = new FakeDesktopPlatformSession();
    const createSession = jest.fn().mockReturnValueOnce(first).mockImplementationOnce(() => {
      queueMicrotask(() => second.connected());
      return second;
    });
    const transport = new DesktopRealtimeTransport({ transportVersion: 2, createSession });
    const client = getDesktopPlatformFrameClient();
    const owner = { kind: "agent" as const, agentKey: "agent-1" };
    const oldRun = transport.runs.startQuery({
      requestId: "old-query", chatId: "old-chat", message: "send once", owner, onEvent: jest.fn(),
    });
    first.connected();
    await flush();
    const oldQuery = first.sent.find((frame) => frame.type === "/api/query")!;
    first.frame({ frame: "stream", id: oldQuery.id, event: {
      type: "run.start", chatId: "old-chat", runId: "old-run", agentKey: "agent-1", seq: 1,
      timestamp: 1_786_890_000_001,
    } });
    await oldRun.identity;
    first.closed({ reason: "surface_inactive" });
    await expect(oldRun.completion).resolves.toMatchObject({ reason: "error" });

    const onEvent = jest.fn();
    const newRun = transport.runs.startQuery({ requestId: "new-query", message: "start a new Chat", owner, onEvent });
    await flush();
    const newQuery = second.sent.find((frame) => frame.type === "/api/query")!;
    expect(createSession).toHaveBeenCalledTimes(2);
    expect(getDesktopPlatformFrameClient()).toBe(client);
    expect(newQuery.payload).toMatchObject({ requestId: "new-query", message: "start a new Chat", agentKey: "agent-1" });
    expect(newQuery.payload).not.toHaveProperty("chatId");
    expect(newQuery.payload).not.toHaveProperty("runId");
    expect(newQuery.payload).not.toHaveProperty("params.desktop");
    second.frame({ frame: "stream", id: newQuery.id, event: {
      type: "chat.start", chatId: "new-chat", agentKey: "agent-1", seq: 1,
      timestamp: 1_786_890_000_002,
    } });
    second.frame({ frame: "stream", id: newQuery.id, event: {
      type: "run.start", chatId: "new-chat", runId: "new-run", agentKey: "agent-1", seq: 2,
      timestamp: 1_786_890_000_003,
    } });
    await expect(newRun.identity).resolves.toMatchObject({ chatId: "new-chat", runId: "new-run", owner });
    expect(onEvent.mock.calls.map(([event]) => event.type)).toEqual(["chat.start", "run.start"]);
    second.frame({ frame: "stream", id: newQuery.id, reason: "complete", lastSeq: 2 });
    await expect(newRun.completion).resolves.toMatchObject({ reason: "complete" });
    expect(first.sent.filter((frame) => frame.type === "/api/query")).toHaveLength(1);
    expect(second.sent.filter((frame) => frame.type === "/api/query")).toHaveLength(1);
    transport.dispose();
  });

  it.each<DesktopPlatformSessionClose["reason"]>([
    "protocol_mismatch", "identity_invalidated", "app_shutdown", "disposed",
  ])("does not reopen or lose the host error after a terminal %s close", async (reason) => {
    const session = new FakeDesktopPlatformSession();
    const createSession = jest.fn(() => session);
    const transport = new DesktopRealtimeTransport({ transportVersion: 2, createSession });
    const client = getDesktopPlatformFrameClient()!;
    session.closed({ reason, error: { code: "HOST_ERROR", message: `host stopped: ${reason}` } });
    session.connected();
    session.closed({ reason: "surface_inactive" });
    expect(transport.getStatus()).toBe("disconnected");
    await expect(client.connect()).rejects.toMatchObject({ message: `host stopped: ${reason}`, retryable: false });
    await flush();
    await expect(client.request({ type: "/api/chat" })).rejects.toMatchObject({ code: "DESKTOP_FRAME_PORT_CLOSED" });
    expect(createSession).toHaveBeenCalledTimes(1);
    transport.dispose();
  });

  it("uses the explicit close reason when a closed state arrives first", async () => {
    const first = new FakeDesktopPlatformSession();
    const second = new FakeDesktopPlatformSession();
    const createSession = jest.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const transport = new DesktopRealtimeTransport({ transportVersion: 2, createSession });
    const client = getDesktopPlatformFrameClient()!;
    first.state({ phase: "closed", logicalGeneration: 1, physicalGeneration: 1, reconnectCount: 0, retryable: false });
    first.connected();
    expect(transport.getStatus()).toBe("disconnected");
    await expect(client.connect()).rejects.toMatchObject({ code: "DESKTOP_FRAME_PORT_CLOSED" });
    first.closed({ reason: "surface_inactive" });
    const retry = client.connect();
    expect(createSession).toHaveBeenCalledTimes(2);
    second.connected();
    await retry;
    transport.dispose();
    await expect(client.connect()).rejects.toMatchObject({ message: "Desktop Platform Frame Port disposed" });
    expect(createSession).toHaveBeenCalledTimes(2);
  });

  it("replaces an explicitly retryable closed session once automatically", async () => {
    const first = new FakeDesktopPlatformSession();
    const second = new FakeDesktopPlatformSession();
    const createSession = jest.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const transport = new DesktopRealtimeTransport({ transportVersion: 2, createSession });
    const client = getDesktopPlatformFrameClient()!;
    first.state({ phase: "closed", logicalGeneration: 1, physicalGeneration: 1, reconnectCount: 0, retryable: true });
    expect(createSession).toHaveBeenCalledTimes(1);
    await flush();
    expect(createSession).toHaveBeenCalledTimes(2);
    const retry = client.connect();
    second.connected();
    await retry;
    expect(createSession).toHaveBeenCalledTimes(2);
    transport.dispose();
  });

  it("does not automatically replace a replacement that closes before connecting", async () => {
    const sessions = [new FakeDesktopPlatformSession(), new FakeDesktopPlatformSession(), new FakeDesktopPlatformSession()];
    const createSession = jest.fn()
      .mockReturnValueOnce(sessions[0]).mockReturnValueOnce(sessions[1]).mockReturnValueOnce(sessions[2]);
    const transport = new DesktopRealtimeTransport({ transportVersion: 2, createSession });
    const client = getDesktopPlatformFrameClient()!;
    sessions[0].closed({ reason: "surface_inactive" });
    await flush();
    expect(createSession).toHaveBeenCalledTimes(2);
    sessions[1].closed({ reason: "surface_inactive" });
    await flush();
    await flush();
    expect(createSession).toHaveBeenCalledTimes(2);
    expect(transport.getStatus()).toBe("disconnected");
    const retry = client.connect();
    expect(createSession).toHaveBeenCalledTimes(3);
    sessions[2].connected();
    await retry;
    transport.dispose();
  });

  it("re-arms the automatic replacement once a replacement connects", async () => {
    const sessions = [new FakeDesktopPlatformSession(), new FakeDesktopPlatformSession(), new FakeDesktopPlatformSession()];
    const createSession = jest.fn()
      .mockReturnValueOnce(sessions[0]).mockReturnValueOnce(sessions[1]).mockReturnValueOnce(sessions[2]);
    const transport = new DesktopRealtimeTransport({ transportVersion: 2, createSession });
    sessions[0].connected();
    sessions[0].closed({ reason: "surface_inactive" });
    await flush();
    sessions[1].connected();
    sessions[1].closed({ reason: "surface_inactive" });
    await flush();
    expect(createSession).toHaveBeenCalledTimes(3);
    sessions[2].connected();
    expect(transport.getStatus()).toBe("connected");
    transport.dispose();
  });

  it("lets a request that already replaced the session supersede the automatic attempt", async () => {
    const first = new FakeDesktopPlatformSession();
    const second = new FakeDesktopPlatformSession();
    const createSession = jest.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const transport = new DesktopRealtimeTransport({ transportVersion: 2, createSession });
    const client = getDesktopPlatformFrameClient()!;
    first.closed({ reason: "surface_inactive" });
    const retry = client.connect();
    expect(createSession).toHaveBeenCalledTimes(2);
    await flush();
    expect(createSession).toHaveBeenCalledTimes(2);
    second.connected();
    await retry;
    transport.dispose();
  });

  it("does not schedule a replacement after dispose", async () => {
    const first = new FakeDesktopPlatformSession();
    const createSession = jest.fn().mockReturnValueOnce(first);
    const transport = new DesktopRealtimeTransport({ transportVersion: 2, createSession });
    first.closed({ reason: "surface_inactive" });
    transport.dispose();
    await flush();
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(transport.getStatus()).toBe("disposed");
  });

  it("does not loop when the replacement session immediately replays a closed state", async () => {
    const first = new FakeDesktopPlatformSession();
    const second = new FakeDesktopPlatformSession();
    jest.spyOn(second, "onState").mockImplementation((listener) => {
      listener({
        phase: "closed", logicalGeneration: 2, physicalGeneration: 1, reconnectCount: 0, retryable: true,
        error: { code: "DESKTOP_FRAME_PORT_CLOSED", message: "surface changed again" },
      });
      return () => undefined;
    });
    const createSession = jest.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const transport = new DesktopRealtimeTransport({ transportVersion: 2, createSession });
    const client = getDesktopPlatformFrameClient()!;
    first.closed({ reason: "surface_inactive" });
    await expect(client.connect()).rejects.toMatchObject({ message: "surface changed again" });
    await flush();
    expect(createSession).toHaveBeenCalledTimes(2);
    expect(transport.getStatus()).toBe("disconnected");
    transport.dispose();
    await expect(client.connect()).rejects.toMatchObject({ message: "Desktop Platform Frame Port disposed" });
    expect(createSession).toHaveBeenCalledTimes(2);
  });

  it("rejects pending replacement connections when disposed and prevents late connected events", async () => {
    const first = new FakeDesktopPlatformSession();
    const second = new FakeDesktopPlatformSession();
    const createSession = jest.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const transport = new DesktopRealtimeTransport({ transportVersion: 2, createSession });
    const client = getDesktopPlatformFrameClient()!;
    first.closed({ reason: "surface_inactive" });
    const retry = client.connect();
    const failure = expect(retry).rejects.toMatchObject({ message: "Desktop Platform Frame Port disposed" });
    const stale = second.captureListeners();
    transport.dispose();
    await failure;
    for (const listener of stale.states) listener({
      phase: "connected", logicalGeneration: 2, physicalGeneration: 1, reconnectCount: 0, retryable: false,
    });
    expect(transport.getStatus()).toBe("disposed");
    expect(second.closeCalls).toBe(1);
    expect(createSession).toHaveBeenCalledTimes(2);
  });

  it("routes equal local and linked Agent keys, history, queries and controls through one port", async () => {
    const session = new FakeDesktopPlatformSession();
    const transport = new DesktopRealtimeTransport({ transportVersion: 2, createSession: () => session });
    const client = getDesktopPlatformFrameClient()!;
    session.connected();
    const respond = (request: Record<string, unknown>, data: unknown) =>
      session.frame({ frame: "response", id: request.id, code: 0, status: 200, msg: "ok", data });
    const directory = client.request({ type: "/api/agents", payload: { scope: "all" } });
    await flush();
    const local = { key: "zenmi", name: "小宅", deviceName: "Local Desktop" };
    const peer = { key: "zenmi", name: "小宅", source: "remote", deviceName: "Cloud Bot", deviceId: "2a" };
    respond(session.sent[0], [local, peer]);
    expect((await directory).data).toEqual([local, { ...peer, key: "~2a~zenmi" }]);

    const detail = client.request({ type: "/api/agent", payload: { agentKey: "~2a~zenmi" } });
    await flush();
    expect(session.sent[1]).toMatchObject({ targetDeviceId: "2a", payload: { agentKey: "zenmi" } });
    respond(session.sent[1], { key: "zenmi" });
    expect((await detail).data).toEqual({ key: "~2a~zenmi" });

    const history = client.request({ type: "/api/chats", reuseAgentDirectory: true });
    await flush();
    respond(session.sent[2], [{ chatId: "c", agentKey: "zenmi", updatedAt: 1 }]);
    await flush();
    expect(session.sent.slice(2).map(frame => frame.targetDeviceId)).toEqual([undefined, "2a"]);
    respond(session.sent[3], [{ chatId: "c", agentKey: "zenmi", updatedAt: 2 }]);
    expect((await history).data).toEqual([
      { chatId: "~2a~c", agentKey: "~2a~zenmi", updatedAt: 2 },
      { chatId: "c", agentKey: "zenmi", updatedAt: 1 },
    ]);

    const onEvent = jest.fn();
    const query = client.stream({ type: "/api/query", payload: { agentKey: "~2a~zenmi", message: "~2a~literal" }, onEvent });
    await flush();
    expect(session.sent[4]).toMatchObject({ targetDeviceId: "2a", payload: { agentKey: "zenmi", message: "~2a~literal" } });
    const event = { type: "run.start", chatId: "~2a~c", runId: "~2a~r", agentKey: "~2a~zenmi", seq: 1, timestamp: 1788000000000 };
    session.frame({ frame: "stream", id: query.requestId, event });
    expect(onEvent).toHaveBeenCalledWith(expect.objectContaining(event));
    const interrupt = client.request({ type: "/api/interrupt", payload: { chatId: "~2a~c", runId: "~2a~r" } });
    await flush();
    expect(session.sent[5]).toMatchObject({ targetDeviceId: "2a", payload: { chatId: "c", runId: "r" } });
    respond(session.sent[5], { runId: "r" });
    expect((await interrupt).data).toEqual({ runId: "~2a~r" });
    session.frame({ frame: "stream", id: query.requestId, reason: "done", lastSeq: 1 });
    transport.dispose();
  });

  it("routes model options and defaults through the Desktop port for local and linked agents", async () => {
    const session = new FakeDesktopPlatformSession();
    const transport = new DesktopRealtimeTransport({ transportVersion: 2, createSession: () => session });
    const original = globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__;
    globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { DESKTOP_APP: true };
    configureDataRequestExecutor(requestPlatformData);
    session.connected();
    try {
      for (const [agentKey, device] of [["zenmi", undefined], ["~b2~zenmi", "b2"]] as const) {
        const read = getModelOptions(agentKey);
        await flush();
        const request = session.sent.shift()!;
        expect(request.type).toBe("/api/model-options");
        expect(request.targetDeviceId).toBe(device);
        expect(request.payload).toEqual({ agentKey: "zenmi" });
        session.frame({ frame: "response", id: request.id, code: 0, data: { models: [] } });
        await read;

        const save = updateAgentModelConfig({ agentKey, modelKey: "chosen" });
        await flush();
        const write = session.sent.shift()!;
        expect(write.type).toBe("/api/agent/model-config");
        expect(write.targetDeviceId).toBe(device);
        expect(write.payload).toEqual({ agentKey: "zenmi", modelKey: "chosen" });
        session.frame({ frame: "response", id: write.id, code: 0, data: write.payload });
        expect((await save).data.agentKey).toBe(agentKey);
      }
    } finally {
      globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = original;
      transport.dispose();
    }
  });

  it("registers the Frame Port client for ordinary Platform requests", async () => {
    const session = new FakeDesktopPlatformSession();
    const transport = new DesktopRealtimeTransport({
      transportVersion: 2,
      createSession: () => session,
    });
    const client = getDesktopPlatformFrameClient();
    expect(client).not.toBeNull();
    const request = client!.request<{ key: string }>({
      type: "/api/agent",
      payload: { agentKey: "agent-1" },
    });
    session.connected();
    await flush();
    const frame = session.sent.find((item) => item.type === "/api/agent");
    session.frame({
      frame: "response",
      id: frame?.id,
      code: 0,
      status: 200,
      msg: "ok",
      data: { key: "agent-1" },
    });
    await expect(request).resolves.toMatchObject({ data: { key: "agent-1" } });
    transport.dispose();
    expect(getDesktopPlatformFrameClient()).toBeNull();
  });

  it("loads another chat after the broker reports a request that already timed out locally", async () => {
    jest.useFakeTimers();
    const session = new FakeDesktopPlatformSession();
    const transport = new DesktopRealtimeTransport({ transportVersion: 2, createSession: () => session });
    try {
      session.connected();
      const client = getDesktopPlatformFrameClient()!;
      const compact = client.request({ type: "/api/compact", payload: { chatId: "first" } });
      const timeout = expect(compact).rejects.toMatchObject({ code: "PLATFORM_REQUEST_TIMEOUT" });
      await jest.advanceTimersByTimeAsync(30_000);
      await timeout;
      session.frame({
        frame: "error",
        id: session.sent[0].id,
        type: "connection_unavailable",
        code: 503,
        msg: "/api/compact timed out",
      });

      expect(transport.getStatus()).toBe("connected");
      const chat = client.request({ type: "/api/chat", payload: { chatId: "next" } });
      await jest.advanceTimersByTimeAsync(0);
      expect(session.sent.map(frame => frame.type)).toEqual(["/api/compact", "/api/chat"]);
      session.frame({ frame: "response", id: session.sent[1].id, code: 0, data: { chatId: "next" } });
      await expect(chat).resolves.toMatchObject({ data: { chatId: "next" } });
    } finally {
      transport.dispose();
      jest.useRealTimers();
    }
  });

  it("rejects an active request but keeps the host connection state on a request error", async () => {
    const session = new FakeDesktopPlatformSession();
    const transport = new DesktopRealtimeTransport({ transportVersion: 2, createSession: () => session });
    try {
      session.connected();
      const client = getDesktopPlatformFrameClient()!;
      const chat = client.request({ type: "/api/chat", payload: { chatId: "chat" } });
      await flush();
      session.frame({ frame: "error", id: session.sent[0].id, type: "connection_unavailable", status: 503 });
      await expect(chat).rejects.toMatchObject({ status: 503 });
      expect(transport.getStatus()).toBe("connected");

      session.state({
        phase: "reconnecting", logicalGeneration: 1, physicalGeneration: 1, reconnectCount: 1, retryable: true,
      });
      session.frame({ frame: "error", id: session.sent[0].id, type: "connection_unavailable", status: 503 });
      expect(transport.getStatus()).toBe("reconnecting");
      await expect(client.request({ type: "/api/chat" })).rejects.toMatchObject({
        code: "PLATFORM_CONNECTION_UNAVAILABLE",
      });
    } finally {
      transport.dispose();
    }
  });

  it("keeps one logical Frame Port session healthy across 120 seconds of business silence", async () => {
    jest.useFakeTimers();
    const session = new FakeDesktopPlatformSession();
    const transport = new DesktopRealtimeTransport({
      transportVersion: 2,
      createSession: () => session,
    });
    const statuses: string[] = [];
    const unsubscribe = transport.subscribeStatus((status) => statuses.push(status));
    session.connected();
    jest.advanceTimersByTime(120_000);
    expect(session.closeCalls).toBe(0);
    expect(transport.getStatus()).toBe("connected");
    expect(statuses).toContain("connected");
    unsubscribe();
    transport.dispose();
    jest.useRealTimers();
  });

  it("treats host reconnecting as nonfatal and keeps the original stream", async () => {
    const session = new FakeDesktopPlatformSession();
    const transport = new DesktopRealtimeTransport({
      transportVersion: 2,
      createSession: () => session,
    });
    const statuses: string[] = [];
    transport.subscribeStatus((status) => statuses.push(status));
    const events: string[] = [];
    const execution = transport.runs.startQuery({
      requestId: "req-reconnect",
      message: "keep going",
      owner: { kind: "agent", agentKey: "agent-1" },
      onEvent: (event) => events.push(event.type),
    });
    session.connected();
    await flush();
    const query = session.sent.find((frame) => frame.type === "/api/query");
    const id = String(query?.id || "");
    session.frame({
      frame: "stream",
      id,
      event: {
        type: "run.start",
        seq: 1,
        chatId: "chat-reconnect",
        runId: "run-reconnect",
        agentKey: "agent-1",
        timestamp: 1_786_890_000_001,
      },
    });
    await execution.identity;
    session.state({
      phase: "reconnecting",
      logicalGeneration: 1,
      physicalGeneration: 1,
      reconnectCount: 1,
      retryable: true,
      error: { code: "PLATFORM_CONNECTION_UNAVAILABLE", message: "network lost" },
    });
    expect(transport.getStatus()).toBe("reconnecting");
    session.state({
      phase: "connected",
      logicalGeneration: 1,
      physicalGeneration: 2,
      reconnectCount: 1,
      retryable: false,
      physicalSessionId: "ws-test-2",
    });
    session.frame({
      frame: "stream",
      id,
      event: {
        type: "content.delta",
        seq: 2,
        chatId: "chat-reconnect",
        runId: "run-reconnect",
        timestamp: 1_786_890_000_002,
      },
    });
    session.frame({ frame: "stream", id, reason: "complete", lastSeq: 2 });
    await expect(execution.completion).resolves.toMatchObject({ reason: "complete", lastSeq: 2 });
    expect(session.sent.filter((frame) => frame.type === "/api/query")).toHaveLength(1);
    expect(events).toEqual(["run.start", "content.delta"]);
    expect(statuses).toEqual(expect.arrayContaining(["reconnecting", "connected"]));
    transport.dispose();
  });

  it("uses the shared Platform parser and preserves one message per stream frame", async () => {
    const socket = new FakeDesktopPlatformSession();
    const bridge: DesktopPlatformFramePort = {
      transportVersion: 2,
      createSession: () => {
        queueMicrotask(() => socket.connected());
        return socket;
      },
    };
    const transport = new DesktopRealtimeTransport(bridge);
    const events: string[] = [];
    const execution = transport.runs.startQuery({
      requestId: "req-1",
      message: "hello",
      owner: { kind: "agent", agentKey: "agent-1" },
      onEvent: (event) => events.push(`${event.seq}:${event.type}`),
    });

    await flush();
    const query = socket.sent.find((frame) => frame.type === "/api/query");
    expect(query).toMatchObject({ frame: "request", type: "/api/query" });
    const id = String(query?.id || "");
    const base = { chatId: "chat-1", runId: "run-1", agentKey: "agent-1" };
    socket.frame({
      frame: "stream",
      id,
      streamId: "s-1",
      event: { ...base, seq: 1, type: "run.start", timestamp: 1_786_890_000_001 },
    });
    socket.frame({
      frame: "stream",
      id,
      streamId: "s-1",
      event: { ...base, seq: 2, type: "content.delta", delta: "你", timestamp: 1_786_890_000_002 },
    });
    socket.frame({
      frame: "stream",
      id,
      streamId: "s-1",
      event: { ...base, seq: 3, type: "content.delta", delta: "好", timestamp: 1_786_890_000_003 },
    });

    await expect(execution.identity).resolves.toMatchObject({
      requestId: "req-1",
      chatId: "chat-1",
      runId: "run-1",
    });
    expect(events).toEqual(["1:run.start", "2:content.delta", "3:content.delta"]);

    socket.frame({ frame: "stream", id, streamId: "s-1", reason: "complete", lastSeq: 3 });
    await expect(execution.completion).resolves.toMatchObject({ reason: "complete", lastSeq: 3 });
    transport.dispose();
  });

  it("sends controls and BTW as Platform request frames", async () => {
    const socket = new FakeDesktopPlatformSession();
    const transport = new DesktopRealtimeTransport({
      transportVersion: 2,
      createSession: () => {
        queueMicrotask(() => socket.connected());
        return socket;
      },
    });
    const interrupt = transport.runs.interrupt({
      requestId: "interrupt-1",
      runId: "run-1",
      owner: { kind: "agent", agentKey: "agent-1" },
    });
    await flush();
    const frame = socket.sent.find((item) => item.type === "/api/interrupt");
    expect(frame).toMatchObject({ frame: "request", type: "/api/interrupt" });
    socket.frame({ frame: "response", id: frame?.id, code: 0, status: 200, msg: "ok", data: { accepted: true } });
    await expect(interrupt).resolves.toMatchObject({ status: 200, data: { accepted: true } });

    const btw = transport.runs.startBtw({
      requestId: "btw-1",
      chatId: "chat-1",
      btwId: "btw-branch-1",
      message: "side question",
      owner: { kind: "agent", agentKey: "agent-1" },
      onEvent: () => undefined,
    });
    await flush();
    const btwFrame = socket.sent.find((item) => item.type === "/api/btw");
    expect(btwFrame).toMatchObject({ frame: "request", type: "/api/btw", payload: { sideId: "btw-branch-1" } });
    expect(btwFrame?.payload).not.toHaveProperty("btwId");
    socket.frame({
      frame: "stream",
      id: btwFrame?.id,
      streamId: "btw-stream-1",
      event: {
        type: "run.start",
        requestId: "btw-1",
        chatId: "chat-1",
        runId: "btw-run-1",
        agentKey: "agent-1",
        seq: 1,
        timestamp: 1_786_890_000_001,
      },
    });
    await expect(btw.identity).resolves.toMatchObject({
      requestId: "btw-1",
      chatId: "chat-1",
      runId: "btw-run-1",
    });
    socket.frame({ frame: "stream", id: btwFrame?.id, streamId: "btw-stream-1", reason: "complete", lastSeq: 1 });
    await expect(btw.completion).resolves.toMatchObject({ reason: "complete" });
    transport.dispose();
  });

  it("keeps main and side streams independent of BTW attach, interrupt and detach", async () => {
    const socket = new FakeDesktopPlatformSession();
    const fetchSpy = jest.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected Desktop HTTP request"));
    const transport = new DesktopRealtimeTransport({
      transportVersion: 2,
      createSession: () => { queueMicrotask(() => socket.connected()); return socket; },
    });
    const owner = { kind: "agent" as const, agentKey: "agent-a" };
    const onMain = jest.fn();
    const onSide = jest.fn();
    const onViewer = jest.fn();
    try {
      const main = transport.runs.startQuery({ requestId: "main", chatId: "chat-a", message: "main", owner, onEvent: onMain });
      const side = transport.runs.startBtw({ requestId: "side", chatId: "chat-a", message: "side", owner, onEvent: onSide });
      await flush();
      const starts = socket.sent.filter((item) => item.type === "/api/query" || item.type === "/api/btw");
      expect(starts).toHaveLength(2);
      const mainFrame = starts.find((item) => (item.payload as Record<string, unknown>).requestId === "main")!;
      const sideFrame = starts.find((item) => (item.payload as Record<string, unknown>).requestId === "side")!;
      for (const item of starts) {
        const payload = item.payload as Record<string, unknown>;
        socket.frame({ frame: "stream", id: item.id, event: {
          type: "run.start", chatId: "chat-a", runId: `run-${payload.requestId}`, agentKey: "agent-a", seq: 1,
          timestamp: 1_786_890_000_001,
        } });
      }
      await Promise.all([main.identity, side.identity]);
      const viewer = transport.runs.subscribe({ chatId: "chat-a", runId: "run-existing", owner, lastSeq: 0,
        role: "btw", onEvent: onViewer });
      await viewer.identity;
      await flush();
      const attachFrame = socket.sent.find((item) => item.type === "/api/attach")!;
      expect(attachFrame.payload).toMatchObject({ runId: "run-existing" });
      expect(socket.sent.filter((item) => item.type === "/api/btw")).toHaveLength(1);

      const stopping = transport.runs.interrupt({ requestId: "stop", runId: "run-existing", message: "", owner });
      await flush();
      const interruptFrame = socket.sent.find((item) => item.type === "/api/interrupt")!;
      expect(interruptFrame.payload).toMatchObject({ runId: "run-existing" });
      socket.frame({ frame: "response", id: interruptFrame.id, code: 0, data: { accepted: true } });
      await stopping;
      const detaching = viewer.detach();
      await flush();
      const detachFrame = socket.sent.find((item) => item.type === "/api/detach")!;
      expect(detachFrame.payload).toMatchObject({ runId: "run-existing" });
      socket.frame({ frame: "response", id: detachFrame.id, code: 0, data: { accepted: true } });
      await detaching;
      await expect(viewer.completion).resolves.toMatchObject({ reason: "detached" });
      for (const item of [mainFrame, sideFrame, attachFrame]) {
        socket.frame({ frame: "stream", id: item.id, event: {
          type: "content.delta", contentId: "answer", delta: "still active", seq: 2, timestamp: 1_786_890_000_002,
        } });
      }
      expect(onMain).toHaveBeenLastCalledWith(expect.objectContaining({ delta: "still active" }));
      expect(onSide).toHaveBeenLastCalledWith(expect.objectContaining({ delta: "still active" }));
      expect(onViewer).not.toHaveBeenCalled();
      for (const item of starts) socket.frame({ frame: "stream", id: item.id, reason: "complete", lastSeq: 2 });
      await Promise.all([main.completion, side.completion]);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      transport.dispose();
      fetchSpy.mockRestore();
    }
  });

  it("replaces a retired session when the host activates the surface again", async () => {
    const originalWindow = (globalThis as { window?: unknown }).window;
    const originalDocument = (globalThis as { document?: unknown }).document;
    let lifecycleListener: ((event: unknown, payload: Record<string, unknown>) => void) | null = null;
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: { visibilityState: "visible", addEventListener: jest.fn(), removeEventListener: jest.fn() },
    });
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        electronAPI: {
          onFromMain: (_channel: string, listener: typeof lifecycleListener) => {
            lifecycleListener = listener;
            return () => undefined;
          },
        },
      },
    });
    const sessions = [new FakeDesktopPlatformSession(), new FakeDesktopPlatformSession(), new FakeDesktopPlatformSession()];
    const createSession = jest.fn()
      .mockReturnValueOnce(sessions[0]).mockReturnValueOnce(sessions[1]).mockReturnValueOnce(sessions[2]);
    const transport = new DesktopRealtimeTransport({ transportVersion: 2, createSession });
    const setActive = (active: boolean) => lifecycleListener?.({}, {
      type: DESKTOP_SURFACE_ACTIVE_CHANGED_MESSAGE_TYPE, active, surfaceId: "agent-webclient-chat",
    });
    try {
      sessions[0].closed({ reason: "surface_inactive" });
      await flush();
      sessions[1].closed({ reason: "surface_inactive" });
      await flush();
      expect(createSession).toHaveBeenCalledTimes(2);
      setActive(false);
      expect(createSession).toHaveBeenCalledTimes(2);
      setActive(true);
      expect(createSession).toHaveBeenCalledTimes(3);
      sessions[2].connected();
      expect(transport.getStatus()).toBe("connected");
      // Activation never revives a terminal close.
      sessions[2].closed({ reason: "protocol_mismatch" });
      setActive(false);
      setActive(true);
      await flush();
      expect(createSession).toHaveBeenCalledTimes(3);
    } finally {
      transport.dispose();
      for (const [key, value] of [["window", originalWindow], ["document", originalDocument]] as const) {
        if (value === undefined) {
          delete (globalThis as Record<string, unknown>)[key];
        } else {
          Object.defineProperty(globalThis, key, { configurable: true, value });
        }
      }
    }
  });

  it("releases on host inactive and emits recovery lifecycle without reviving the old observer", async () => {
    const originalWindow = (globalThis as { window?: unknown }).window;
    const originalDocument = (globalThis as { document?: unknown }).document;
    const originalCustomEvent = (globalThis as { CustomEvent?: unknown }).CustomEvent;
    let lifecycleListener: ((event: unknown, payload: Record<string, unknown>) => void) | null = null;
    const dispatchedEvents: Event[] = [];
    const removeLifecycleListener = jest.fn();
    class TestCustomEvent<T = unknown> extends Event {
      detail: T;
      constructor(type: string, init: { detail: T }) {
        super(type);
        this.detail = init.detail;
      }
    }
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: {
        visibilityState: "visible",
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
      },
    });
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        electronAPI: {
          onFromMain: (channel: string, listener: typeof lifecycleListener) => {
            expect(channel).toBe(SERVICE_WEBVIEW_BRIDGE_SURFACE_LIFECYCLE_CHANNEL);
            lifecycleListener = listener;
            return removeLifecycleListener;
          },
        },
        dispatchEvent: (event: Event) => dispatchedEvents.push(event),
      },
    });
    Object.defineProperty(globalThis, "CustomEvent", {
      configurable: true,
      value: TestCustomEvent,
    });

    try {
      const socket = new FakeDesktopPlatformSession();
      const transport = new DesktopRealtimeTransport({
        transportVersion: 2,
        createSession: () => {
          queueMicrotask(() => socket.connected());
          return socket;
        },
      });
      const execution = transport.runs.subscribe({
        chatId: "chat-1",
        runId: "run-1",
        owner: { kind: "agent", agentKey: "agent-1" },
        lastSeq: 12,
        onEvent: jest.fn(),
      });
      await flush();
      await execution.identity;

      lifecycleListener?.({}, {
        type: DESKTOP_SURFACE_ACTIVE_CHANGED_MESSAGE_TYPE,
        active: false,
        surfaceId: "agent-webclient-chat",
      });
      await flush();
      const detach = socket.sent.find((frame) => frame.type === "/api/detach");
      expect(detach).toMatchObject({
        frame: "request",
        type: "/api/detach",
        payload: {
          runId: "run-1",
          agentKey: "agent-1",
          reason: "surface_inactive",
        },
      });
      await expect(execution.completion).resolves.toMatchObject({ reason: "detached" });

      lifecycleListener?.({}, {
        type: DESKTOP_SURFACE_ACTIVE_CHANGED_MESSAGE_TYPE,
        active: true,
        surfaceId: "agent-webclient-chat",
      });
      await flush();
      expect(socket.sent.filter((frame) => frame.type === "/api/attach")).toHaveLength(1);
      socket.frame({
        frame: "response",
        id: detach?.id,
        code: 0,
        status: 200,
        msg: "ok",
        data: { accepted: true },
      });
      expect(dispatchedEvents.map((event) => event.type)).toEqual([
        DESKTOP_LIVE_SURFACE_ACTIVE_EVENT,
        DESKTOP_LIVE_SURFACE_ACTIVE_EVENT,
      ]);
      expect((dispatchedEvents[0] as TestCustomEvent<{ active: boolean }>).detail.active).toBe(false);
      expect((dispatchedEvents[1] as TestCustomEvent<{ active: boolean }>).detail.active).toBe(true);
      transport.dispose();
      expect(removeLifecycleListener).toHaveBeenCalledTimes(1);
    } finally {
      for (const [key, value] of [
        ["window", originalWindow],
        ["document", originalDocument],
        ["CustomEvent", originalCustomEvent],
      ] as const) {
        if (value === undefined) {
          delete (globalThis as Record<string, unknown>)[key];
        } else {
          Object.defineProperty(globalThis, key, { configurable: true, value });
        }
      }
    }
  });

  it("routes terminal through same-origin /api/terminal/ws without subprotocol or FramePort status traffic and disposes active terminals", async () => {
    const originalWindow = (globalThis as { window?: unknown }).window;
    const originalWebSocket = (globalThis as { WebSocket?: unknown }).WebSocket;
    const sockets: Array<{
      url: string;
      protocols: unknown;
      readyState: number;
      binaryType: string;
      sent: Uint8Array[];
      closeCalls: number;
      onopen: ((ev: Event) => void) | null;
      onmessage: ((ev: MessageEvent) => void) | null;
      onclose: ((ev: CloseEvent) => void) | null;
      close: () => void;
    }> = [];

    class FakeDesktopTerminalSocket {
      readonly url: string;
      readonly protocols: unknown;
      readyState = 1;
      binaryType = "blob";
      sent: Uint8Array[] = [];
      closeCalls = 0;
      onopen: ((ev: Event) => void) | null = null;
      onmessage: ((ev: MessageEvent) => void) | null = null;
      onerror: ((ev: Event) => void) | null = null;
      onclose: ((ev: CloseEvent) => void) | null = null;
      constructor(url: string, protocols?: string | string[]) {
        this.url = url;
        this.protocols = protocols;
        sockets.push(this);
      }
      send(data: Uint8Array) {
        this.sent.push(data);
      }
      close() {
        this.closeCalls += 1;
        this.readyState = 3;
      }
    }

    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        location: {
          href: "http://127.0.0.1:7080/terminal/coder",
          origin: "http://127.0.0.1:7080",
        },
      },
    });
    Object.defineProperty(globalThis, "WebSocket", {
      configurable: true,
      value: FakeDesktopTerminalSocket,
    });

    const frameSession = new FakeDesktopPlatformSession();
    const transport = new DesktopRealtimeTransport({
      transportVersion: 2,
      createSession: () => frameSession,
    });

    try {
      const unsubStatus = transport.terminal.subscribeStatus(jest.fn());
      expect(typeof unsubStatus).toBe("function");
      unsubStatus();
      expect(frameSession.sent).toHaveLength(0);

      const execution = transport.terminal.open({
        agentKey: "coder",
        terminalKey: "main",
        cols: 80,
        rows: 24,
        onEvent: jest.fn(),
      });
      await flush();

      expect(sockets).toHaveLength(1);
      const ws = sockets[0];
      expect(ws.url).toBe("ws://127.0.0.1:7080/api/terminal/ws");
      expect(ws.protocols).toBeUndefined();

      ws.onopen?.(new Event("open"));
      const openedPayload = new TextEncoder().encode(JSON.stringify({
        type: "terminal.opened",
        terminalId: "term-desktop-1",
      }));
      const frame = new Uint8Array(1 + openedPayload.length);
      frame[0] = 0x82;
      frame.set(openedPayload, 1);
      ws.onmessage?.({ data: frame.buffer } as MessageEvent);
      await expect(execution.accepted).resolves.toMatchObject({ terminalId: "term-desktop-1" });

      transport.dispose();
      expect(ws.closeCalls).toBe(1);
    } finally {
      transport.dispose();
      for (const [key, value] of [
        ["window", originalWindow],
        ["WebSocket", originalWebSocket],
      ] as const) {
        if (value === undefined) {
          delete (globalThis as Record<string, unknown>)[key];
        } else {
          Object.defineProperty(globalThis, key, { configurable: true, value });
        }
      }
    }
  });
});

it.each([true, false])("starts a detached WorkPanel request and only attaches if still visible (%s)", async visible => {
  const session = new FakeDesktopPlatformSession();
  const transport = new DesktopRealtimeTransport({ transportVersion: 2, createSession: () => session });
  session.connected();
  const owner = { kind: "agent" as const, agentKey: "agent-1" };
  const execution = transport.runs.startBtw({
    requestId: "send", chatId: "chat-1", message: "test", detached: true, owner, onEvent: jest.fn(),
  });
  await flush();
  const [query] = session.sent;
  expect(query).toMatchObject({ type: "/api/btw", payload: { detached: true, message: "test" } });
  if (!visible) transport.runs.setSurfaceActive(false);
  session.frame({ frame: "response", type: "/api/btw", id: query.id, code: 0,
    data: { accepted: true, status: "running", runId: "r1", chatId: "chat-1", sideId: "branch-a", agentKey: "agent-1" } });
  await expect(execution.identity).resolves.toMatchObject({ runId: "r1", sideId: "branch-a" });
  await flush();
  if (visible) {
    expect(session.sent[1]).toMatchObject({ type: "/api/attach", payload: { runId: "r1", lastSeq: 0, agentKey: "agent-1" } });
    transport.runs.setSurfaceActive(false);
    await flush();
    expect(session.sent[2]).toMatchObject({ type: "/api/detach", payload: { runId: "r1" } });
    session.frame({ frame: "response", type: "/api/detach", id: session.sent[2].id, code: 0, data: { accepted: true } });
  } else {
    expect(session.sent).toHaveLength(1);
  }
  await expect(execution.completion).resolves.toMatchObject({ reason: "detached" });
  transport.dispose();
});
