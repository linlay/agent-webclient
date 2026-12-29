/** @jest-environment jsdom */
import React, { act } from "react";
import { randomUUID } from "node:crypto";
beforeAll(() => {
  Object.defineProperty(crypto, "randomUUID", { value: randomUUID, configurable: true });
});
afterAll(() => {
  Reflect.deleteProperty(crypto, "randomUUID");
});
import { createRoot } from "react-dom/client";
import { useEngineSession } from "./useEngineSession";
import * as api from "@/shared/data/api/requests/agentEngine";
import { appReducer } from "@/app/state/reducer";
import { createInitialState } from "@/app/state/state";
import { ApiError } from "@/shared/data/api/http";
jest.mock("@/shared/data/api/requests/agentEngine", () => ({
  previewEngineConfig: jest.fn(),
  prepareEngineSession: jest.fn(),
  getEngineSessionConfig: jest.fn(),
  configureEngineSession: jest.fn(),
  getEngineAuthStatus: jest.fn(),
  refreshEngineAuth: jest.fn(),
  startEngineAuth: jest.fn(),
  cancelEngineAuth: jest.fn(),
}));
const prepared = (chatId: string, value = "A", revision = 1) => ({
  chatId,
  engineId: "engine",
  preparationId: "p-" + chatId,
  configRevision: revision,
  capabilities: {
    configuration: true, permission: true, question: false, resume: true, image: false, file: false,
    planning: false, access_level: false, service_tier: false, steer: false, boolean_config: false,
  },
  configOptions: [
    {
      id: "model",
      category: "model",
      type: "select" as const,
      name: "Model",
      currentValue: value,
      choices: [
        { value: "A", name: "A" },
        { value: "B", name: "B" },
      ],
    },
  ],
});
beforeEach(() => {
  (api.getEngineSessionConfig as jest.Mock)
    .mockReset()
    .mockRejectedValue(new ApiError("missing", { data: { errorCode: "session_configuration_stale" } }));
  (api.previewEngineConfig as jest.Mock)
    .mockReset()
    .mockResolvedValue({ data: prepared("") });
});
test("configuration is confirmed before sending and late Chat responses cannot overwrite the current Chat", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe({ chatId }: { chatId: string }) {
    current = useEngineSession({
      active: true,
      enabled: true,
      engineId: "engine",
      agentKey: "project",
      chatId,
      running: false,
    });
    return null;
  }
  (api.prepareEngineSession as jest.Mock).mockImplementation(({ chatId }) =>
    Promise.resolve({ data: prepared(chatId) }),
  );
  let confirm!: (v: unknown) => void;
  (api.configureEngineSession as jest.Mock).mockImplementation(
    () =>
      new Promise((resolve) => {
        confirm = resolve;
      }),
  );
  try {
    await act(async () => root.render(<Probe chatId="one" />));
    expect(current.canSend).toBe(true);
    let pending!: Promise<void>;
    act(() => {
      pending = current.configure("model", "B");
    });
    expect(current.canSend).toBe(false);
    expect(api.configureEngineSession).toHaveBeenCalledWith(
      { chatId: "one", preparationId: "p-one", configRevision: 1, selections: [{ configId: "model", value: "B" }] },
      expect.any(AbortSignal),
    );
    await act(async () => root.render(<Probe chatId="two" />));
    await act(async () => {
      confirm({ data: prepared("one", "B", 2) });
      await pending;
    });
    expect(current.prepared?.chatId).toBe("two");
    expect(current.prepared?.configOptions[0].currentValue).toBe("A");
  } finally {
    act(() => root.unmount());
  }
});

test("a changed upstream revision blocks sending until the refreshed options are reviewed", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe() {
    current = useEngineSession({
      active: true,
      enabled: true,
      engineId: "engine",
      agentKey: "project",
      chatId: "one",
      running: false,
    });
    return null;
  }
  (api.prepareEngineSession as jest.Mock).mockResolvedValue({ data: prepared("one") });
  try {
    await act(async () => root.render(<Probe />));
    (api.prepareEngineSession as jest.Mock).mockResolvedValue({ data: prepared("one", "B", 2) });
    let allowed = true;
    await act(async () => {
      allowed = await current.verifyBeforeSend();
    });
    expect(allowed).toBe(false);
    expect(current.canSend).toBe(false);
    expect(current.error).toBe("session_configuration_stale");
    expect(current.prepared?.configOptions[0].currentValue).toBe("B");
    await act(async () => {
      await current.prepare();
    });
    await act(async () => {
      allowed = await current.verifyBeforeSend();
    });
    expect(allowed).toBe(true);
  } finally {
    act(() => root.unmount());
  }
});

test("switching Chats cancels a login even when start responds after the switch", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe({ chatId }: { chatId: string }) {
    current = useEngineSession({
      active: true,
      enabled: true,
      engineId: "engine",
      agentKey: "project",
      chatId,
      running: false,
    });
    return null;
  }
  (api.prepareEngineSession as jest.Mock).mockImplementation(({ chatId }) =>
    Promise.resolve({ data: prepared(chatId) }),
  );
  let started!: (value: unknown) => void;
  (api.startEngineAuth as jest.Mock).mockImplementation(
    () =>
      new Promise((resolve) => {
        started = resolve;
      }),
  );
  (api.cancelEngineAuth as jest.Mock).mockResolvedValue({});
  try {
    await act(async () => root.render(<Probe chatId="one" />));
    let login!: Promise<void>;
    act(() => {
      login = current.startAuth("login");
    });
    await act(async () => root.render(<Probe chatId="two" />));
    await act(async () => {
      started({ data: { engineId: "engine", state: "authenticating", authOperationId: "late-login", methods: [] } });
      await login;
    });
    expect(api.cancelEngineAuth).toHaveBeenCalledWith("late-login");
    expect(current.prepared?.chatId).toBe("two");
    expect(current.auth).toBeNull();
  } finally {
    act(() => root.unmount());
  }
});

test("a delayed refresh cannot re-prepare the next Chat or clear its settings", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe({ chatId }: { chatId: string }) {
    current = useEngineSession({ active: true, enabled: true, engineId: "engine", agentKey: "project",
      chatId, running: false });
    return null;
  }
  (api.getEngineSessionConfig as jest.Mock).mockImplementation(async id => ({ data: prepared(id) }));
  let finish!: (value: unknown) => void;
  (api.refreshEngineAuth as jest.Mock).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  try {
    await act(async () => root.render(<Probe chatId="one" />));
    let pending!: Promise<void>;
    act(() => { pending = current.refreshAuth(); });
    expect(current.canSend).toBe(false);
    await act(async () => root.render(<Probe chatId="two" />));
    await act(async () => {
      finish({ data: { engineId: "engine", state: "unknown", methods: [] } });
      await pending;
    });
    expect(current.prepared).toEqual(prepared("two"));
    expect(current.canSend).toBe(true);
    expect(api.prepareEngineSession).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
  }
});

test("an expired login releases the UI and switching to Native never prepares an external session", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  jest.useFakeTimers();
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe({ external }: { external: boolean }) {
    current = useEngineSession({
      active: true,
      enabled: external,
      engineId: external ? "engine" : "",
      agentKey: external ? "project" : "native",
      chatId: "one",
      running: false,
    });
    return null;
  }
  (api.prepareEngineSession as jest.Mock).mockResolvedValue({ data: prepared("one") });
  (api.startEngineAuth as jest.Mock).mockResolvedValue({
    data: { engineId: "engine", state: "authenticating", authOperationId: "expired-login", methods: [] },
  });
  (api.getEngineAuthStatus as jest.Mock).mockResolvedValue({
    data: { engineId: "engine", state: "required", methods: [] },
  });
  try {
    await act(async () => root.render(<Probe external />));
    await act(async () => {
      await current.startAuth("chat-gpt");
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });
    expect(current.auth?.state).toBe("required");
    expect(current.auth?.authOperationId).toBeUndefined();
    expect(current.busy).toBe(false);
    expect(current.canSend).toBe(false);
    expect(current.error).toBe("auth_required");
    const calls = (api.prepareEngineSession as jest.Mock).mock.calls.length;
    await act(async () => root.render(<Probe external={false} />));
    let allowed = false;
    await act(async () => {
      allowed = await current.verifyBeforeSend();
    });
    expect(allowed).toBe(true);
    expect(current.canSend).toBe(true);
    expect(current.auth).toBeNull();
    expect(api.prepareEngineSession).toHaveBeenCalledTimes(calls);
    expect(api.cancelEngineAuth).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    jest.useRealTimers();
  }
});

test("cancelling a terminal login preserves the advertised methods for immediate retry", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe() {
    current = useEngineSession({
      active: true,
      enabled: true,
      engineId: "engine",
      agentKey: "project",
      chatId: "one",
      running: false,
    });
    return null;
  }
  const methods = [{ id: "console-login", name: "Anthropic Console", type: "terminal", available: true }];
  (api.prepareEngineSession as jest.Mock).mockResolvedValue({ data: prepared("one") });
  (api.startEngineAuth as jest.Mock).mockResolvedValue({
    data: { engineId: "engine", state: "authenticating", authOperationId: "login", methods },
  });
  (api.cancelEngineAuth as jest.Mock).mockResolvedValue({});
  try {
    await act(async () => root.render(<Probe />));
    await act(async () => {
      await current.startAuth("console-login");
    });
    expect(current.terminal).toBe(true);
    await act(async () => {
      await current.cancelAuth();
    });
    expect(current.auth).toEqual({ engineId: "engine", state: "required", methods });
    expect(current.terminal).toBe(false);
    expect(current.canSend).toBe(false);
    await act(async () => {
      await current.startAuth("console-login");
    });
    expect(api.startEngineAuth).toHaveBeenCalledTimes(2);
    expect(current.terminal).toBe(true);
  } finally {
    act(() => root.unmount());
  }
});

test("verified login refreshes a draft preview without reserving a Chat or asking the host to reset twice", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  jest.useFakeTimers();
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe() {
    current = useEngineSession({ active: true, enabled: true, engineId: "engine", agentKey: "project",
      chatId: "", draftChatId: "draft", running: false });
    return null;
  }
  const methods = [{ id: "login", type: "terminal", name: "Sign in", available: true }];
  (api.previewEngineConfig as jest.Mock)
    .mockResolvedValueOnce({ data: { engineId: "engine", configOptions: [] } })
    .mockRejectedValueOnce(new ApiError("login", { data: { errorCode: "auth_required" } }))
    .mockResolvedValue({ data: prepared("", "B") });
  (api.getEngineAuthStatus as jest.Mock)
    .mockResolvedValueOnce({ data: { engineId: "engine", state: "required", methods } })
    .mockResolvedValue({ data: { engineId: "engine", state: "authenticated", methods } });
  (api.startEngineAuth as jest.Mock).mockResolvedValue({ data: {
    engineId: "engine", state: "authenticating", methods, authOperationId: "op",
  } });
  try {
    await act(async () => root.render(<Probe />));
    expect(current.error).toBe("auth_required");
    await act(async () => current.startAuth("login"));
    expect(current.terminal).toBe(true);
    await act(async () => { await jest.advanceTimersByTimeAsync(1000); });
    expect(api.prepareEngineSession).not.toHaveBeenCalled();
    expect(api.refreshEngineAuth).not.toHaveBeenCalled();
    expect(current.pendingChatId).toBe("draft");
    expect(current.preview).toBe(true);
    expect(current.prepared?.configOptions[0].currentValue).toBe("B");
    expect(current.terminal).toBe(false);
    expect(current.canSend).toBe(true);
  } finally {
    act(() => root.unmount());
    jest.useRealTimers();
  }
});

test("a new external Chat previews options without preparing and sends with its reserved ID", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe() {
    current = useEngineSession({
      active: true,
      enabled: true,
      engineId: "engine",
      agentKey: "project",
      chatId: "",
      running: false,
    });
    return null;
  }
  (api.prepareEngineSession as jest.Mock).mockImplementation(({ chatId }) =>
    Promise.resolve({ data: prepared(chatId) }),
  );
  try {
    await act(async () => root.render(<Probe />));
    expect(api.prepareEngineSession).not.toHaveBeenCalled();
    const reservedId = current.pendingChatId;
    expect(reservedId).toMatch(/^chat_/);
    expect(current.prepared?.chatId).toBe(reservedId);
    expect(current.canSend).toBe(true);
    await act(async () => root.render(<Probe />));
    expect(api.prepareEngineSession).not.toHaveBeenCalled();
    await act(async () => {
      expect(await current.verifyBeforeSend()).toBe(true);
    });
    expect(current.pendingChatId).toBe(reservedId);
  } finally {
    act(() => root.unmount());
  }
});

test("a late busy response during Chat hydration is not shown as a failed session", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe({ chatId, running }: { chatId: string; running: boolean }) {
    current = useEngineSession({
      active: true,
      enabled: true,
      engineId: "engine",
      agentKey: "project",
      chatId,
      running,
    });
    return null;
  }
  let rejectBusy!: (error: unknown) => void;
  (api.prepareEngineSession as jest.Mock)
    .mockResolvedValueOnce({ data: prepared("one") })
    .mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectBusy = reject;
        }),
    )
    .mockResolvedValue({ data: prepared("two") });
  try {
    await act(async () => root.render(<Probe chatId="one" running={false} />));
    await act(async () => root.render(<Probe chatId="two" running={false} />));
    await act(async () => root.render(<Probe chatId="two" running />));
    await act(async () => {
      rejectBusy(new ApiError("engine_busy", { data: { errorCode: "engine_busy" } }));
    });
    expect(current.error).toBe("");
    expect(current.canSend).toBe(false);
    expect(api.prepareEngineSession).toHaveBeenCalledTimes(2);
    await act(async () => root.render(<Probe chatId="two" running={false} />));
    expect(current.prepared?.chatId).toBe("two");
    expect(current.canSend).toBe(true);
  } finally {
    act(() => root.unmount());
  }
});

test("switching back retries temporary session occupancy without user clicks", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  jest.useFakeTimers();
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe({ chatId }: { chatId: string }) {
    current = useEngineSession({
      active: true,
      enabled: true,
      engineId: "engine",
      agentKey: "project",
      chatId,
      running: false,
    });
    return null;
  }
  (api.prepareEngineSession as jest.Mock)
    .mockResolvedValueOnce({ data: prepared("one") })
    .mockResolvedValueOnce({ data: prepared("two") })
    .mockRejectedValueOnce(new ApiError("engine_busy", { data: { errorCode: "engine_busy" } }))
    .mockResolvedValue({ data: prepared("one") });
  try {
    await act(async () => root.render(<Probe chatId="one" />));
    await act(async () => root.render(<Probe chatId="two" />));
    await act(async () => root.render(<Probe chatId="one" />));
    expect(current.error).toBe("");
    expect(current.busy).toBe(true);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(4000);
    });
    expect(current.prepared?.chatId).toBe("one");
    expect(current.canSend).toBe(true);
    expect(api.prepareEngineSession).toHaveBeenCalledTimes(4);
  } finally {
    act(() => root.unmount());
    jest.useRealTimers();
  }
});

test("StrictMode re-entry preserves the same reserved new Chat identity", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe() {
    current = useEngineSession({
      active: true,
      enabled: true,
      engineId: "engine",
      agentKey: "project",
      chatId: "",
      running: false,
    });
    return null;
  }
  (api.prepareEngineSession as jest.Mock).mockImplementation(({ chatId }) =>
    Promise.resolve({ data: prepared(chatId) }),
  );
  try {
    await act(async () =>
      root.render(
        <React.StrictMode>
          <Probe />
        </React.StrictMode>,
      ),
    );
    expect(api.prepareEngineSession).not.toHaveBeenCalled();
    const draftId = current.pendingChatId;
    await act(async () => {
      expect(await current.verifyBeforeSend()).toBe(true);
    });
    expect(current.pendingChatId).toBe(draftId);
    expect(current.prepared?.chatId).toBe(current.pendingChatId);
  } finally {
    act(() => root.unmount());
  }
});

test.each(["engine_busy", "auth_required", "rpc_connection_lost"])(
  "prepare retries are bounded and restricted to contention: %s",
  async (code) => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks();
    jest.useFakeTimers();
    const root = createRoot(document.createElement("div"));
    let current!: ReturnType<typeof useEngineSession>;
    function Probe() {
      current = useEngineSession({
        active: true,
        enabled: true,
        engineId: "engine",
        agentKey: "project",
        chatId: "one",
        running: false,
      });
      return null;
    }
    (api.prepareEngineSession as jest.Mock).mockRejectedValue(new ApiError(code, { data: { errorCode: code } }));
    (api.getEngineAuthStatus as jest.Mock).mockResolvedValue({
      data: { engineId: "engine", state: "required", methods: [] },
    });
    try {
      await act(async () => root.render(<Probe />));
      await act(async () => {
        await jest.advanceTimersByTimeAsync(10000);
      });
      expect(api.prepareEngineSession).toHaveBeenCalledTimes(code === "engine_busy" ? 5 : 1);
      expect(current.error).toBe(code);
      expect(current.busy).toBe(false);
      expect(current.canSend).toBe(false);
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      act(() => root.unmount());
      jest.useRealTimers();
    }
  },
);

test("leaving a busy Chat cancels its queued retry and does not touch the next Chat", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  jest.useFakeTimers();
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe({ chatId }: { chatId: string }) {
    current = useEngineSession({
      active: true,
      enabled: true,
      engineId: "engine",
      agentKey: "project",
      chatId,
      running: false,
    });
    return null;
  }
  (api.prepareEngineSession as jest.Mock)
    .mockRejectedValueOnce(new ApiError("engine_busy", { data: { errorCode: "engine_busy" } }))
    .mockResolvedValue({ data: prepared("two") });
  try {
    await act(async () => root.render(<Probe chatId="one" />));
    expect(current.busy).toBe(true);
    await act(async () => root.render(<Probe chatId="two" />));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10000);
    });
    expect(api.prepareEngineSession).toHaveBeenCalledTimes(2);
    expect(current.prepared?.chatId).toBe("two");
    expect(current.error).toBe("");
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    act(() => root.unmount());
    jest.useRealTimers();
  }
});

test("ignores malformed engine error data instead of passing an object to the composer", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe() {
    current = useEngineSession({ active: true, enabled: true, engineId: "engine", agentKey: "project",
      chatId: "one", running: false });
    return null;
  }
  (api.getEngineSessionConfig as jest.Mock).mockRejectedValueOnce(
    new ApiError("bad data", { status: 503, data: { errorCode: { unexpected: "details" } } }),
  );
  try {
    await act(async () => root.render(<Probe />));
    expect(current.error).toBe("engine_unavailable");
    expect(current.canSend).toBe(false);
  } finally {
    act(() => root.unmount());
  }
});

test.each(["snapshot", "configuration"])("offers login when credentials expire during %s", async step => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe() {
    current = useEngineSession({ active: true, enabled: true, engineId: "engine", agentKey: "project",
      chatId: "one", running: false });
    return null;
  }
  const expired = new ApiError("login", { status: 401, data: { errorCode: "auth_required" } });
  const status = { engineId: "engine", state: "required", methods: [{ id: "login", available: true }] };
  (api.getEngineAuthStatus as jest.Mock).mockClear().mockResolvedValueOnce({ data: status });
  if (step === "snapshot") (api.getEngineSessionConfig as jest.Mock).mockRejectedValueOnce(expired);
  else {
    (api.getEngineSessionConfig as jest.Mock).mockResolvedValueOnce({ data: prepared("one") });
    (api.configureEngineSession as jest.Mock).mockRejectedValueOnce(expired);
  }
  try {
    await act(async () => root.render(<Probe />));
    if (step === "configuration") await act(async () => current.configure("model", "B"));
    expect(current.busy).toBe(false);
    expect(current.canSend).toBe(false);
    expect(current.auth).toEqual(status);
    expect(api.getEngineAuthStatus).toHaveBeenCalledTimes(1);
  } finally {
    act(() => root.unmount());
  }
});

test("a prompt-time credential failure offers login before another prepare, without acting on history", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe({ chatId, running, authFailureId }: { chatId: string; running: boolean; authFailureId?: string }) {
    current = useEngineSession({ active: true, enabled: true, engineId: "engine", agentKey: "project",
      chatId, running, authFailureId });
    return null;
  }
  const status = { engineId: "engine", state: "required", methods: [{ id: "login", available: true }] };
  (api.getEngineAuthStatus as jest.Mock).mockClear().mockResolvedValue({ data: status });
  (api.getEngineSessionConfig as jest.Mock).mockImplementation(async id => ({ data: prepared(id) }));
  (api.prepareEngineSession as jest.Mock).mockClear();
  try {
    await act(async () => root.render(<Probe chatId="old" running={false} authFailureId="historical" />));
    expect(api.getEngineAuthStatus).not.toHaveBeenCalled();
    await act(async () => root.render(<Probe chatId="new" running />));
    await act(async () => root.render(<Probe chatId="new" running={false} authFailureId="fresh" />));
    expect(api.prepareEngineSession).not.toHaveBeenCalled();
    expect(api.getEngineAuthStatus).toHaveBeenCalledTimes(1);
    expect(current.auth).toEqual(status);
    expect(current.canSend).toBe(false);
  } finally {
    act(() => root.unmount());
  }
});

test("refreshing local credentials after a failed prompt re-prepares only the same Chat", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe({ running }: { running: boolean }) {
    current = useEngineSession({ active: true, enabled: true, engineId: "engine", agentKey: "project",
      chatId: "one", running, authFailureId: running ? undefined : "failed" });
    return null;
  }
  (api.getEngineSessionConfig as jest.Mock).mockResolvedValue({ data: prepared("one") });
  (api.getEngineAuthStatus as jest.Mock).mockResolvedValue({ data: { engineId: "engine", state: "required", methods: [] } });
  (api.refreshEngineAuth as jest.Mock).mockResolvedValue({ data: { engineId: "engine", state: "unknown", methods: [] } });
  (api.prepareEngineSession as jest.Mock).mockResolvedValue({ data: prepared("one", "B") });
  try {
    await act(async () => root.render(<Probe running />));
    await act(async () => current.refreshAuth());
    await act(async () => root.render(<Probe running={false} />));
    expect(current.error).toBe("auth_required");
    expect(api.refreshEngineAuth).not.toHaveBeenCalled();
    await act(async () => current.refreshAuth());
    expect(api.refreshEngineAuth).toHaveBeenCalledWith("engine", expect.any(AbortSignal));
    expect(api.prepareEngineSession).toHaveBeenCalledTimes(1);
    expect(api.prepareEngineSession).toHaveBeenCalledWith({ chatId: "one" }, expect.any(AbortSignal));
    expect(current.prepared).toEqual(prepared("one", "B"));
    expect(current.auth).toBeNull();
    expect(current.canSend).toBe(true);
    expect(api.startEngineAuth).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
  }
});

test("hydrating an active Chat waits for the Run to finish before preparing", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe({ ready, running }: { ready: boolean; running: boolean }) {
    current = useEngineSession({
      active: true,
      enabled: ready,
      engineId: "engine",
      agentKey: "project",
      chatId: "one",
      running,
    });
    return null;
  }
  (api.prepareEngineSession as jest.Mock).mockResolvedValue({ data: prepared("one") });
  try {
    await act(async () => root.render(<Probe ready={false} running={false} />));
    await act(async () => root.render(<Probe ready running />));
    expect(api.prepareEngineSession).not.toHaveBeenCalled();
    expect(current.error).toBe("");
    await act(async () => root.render(<Probe ready running={false} />));
    expect(api.prepareEngineSession).toHaveBeenCalledTimes(1);
    expect(current.canSend).toBe(true);
  } finally {
    act(() => root.unmount());
  }
});

test("sending a prepared draft adopts its Chat ID without losing settings or preparing during the Run", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe({ chatId, running }: { chatId: string; running: boolean }) {
    current = useEngineSession({
      active: true,
      enabled: true,
      engineId: "engine",
      agentKey: "project",
      chatId,
      running,
    });
    return null;
  }
  (api.prepareEngineSession as jest.Mock).mockImplementation(({ chatId }) =>
    Promise.resolve({ data: prepared(chatId) }),
  );
  try {
    await act(async () => root.render(<Probe chatId="" running={false} />));
    await act(async () => {
      expect(await current.verifyBeforeSend()).toBe(true);
    });
    const draft = current.prepared!;
    expect(draft.chatId).toBe(current.pendingChatId);
    await act(async () => root.render(<Probe chatId={draft.chatId} running />));
    expect(current.prepared).toEqual(draft);
    expect(current.canSend).toBe(false);
    expect(api.prepareEngineSession).toHaveBeenCalledTimes(1);
    await act(async () => root.render(<Probe chatId="another-chat" running />));
    expect(current.prepared).toBeNull();
    await act(async () => root.render(<Probe chatId="another-chat" running={false} />));
    expect(current.prepared?.chatId).toBe("another-chat");
  } finally {
    act(() => root.unmount());
  }
});

test("returning to an unsent draft reuses its Chat while a submitted draft starts fresh", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe({ chatId, agentKey = "project" }: { chatId: string; agentKey?: string }) {
    current = useEngineSession({ active: true, enabled: true, engineId: "engine", agentKey, chatId, running: false });
    return null;
  }
  (api.prepareEngineSession as jest.Mock).mockImplementation(({ chatId }) =>
    Promise.resolve({ data: prepared(chatId) }),
  );
  try {
    await act(async () => root.render(<Probe chatId="" />));
    const draft = current.pendingChatId;
    await act(async () => root.render(<Probe chatId="old-chat" />));
    await act(async () => root.render(<Probe chatId="" agentKey="other-project" />));
    expect(current.pendingChatId).not.toBe(draft);
    await act(async () => root.render(<Probe chatId="" />));
    expect(current.pendingChatId).toBe(draft);
    expect(current.prepared?.chatId).toBe(draft);
    // First send promotes the draft. A later New Chat must not reuse that conversation.
    await act(async () => root.render(<Probe chatId={draft} />));
    await act(async () => root.render(<Probe chatId="" />));
    expect(current.pendingChatId).not.toBe(draft);
  } finally {
    act(() => root.unmount());
  }
});

test("inactive surfaces do not prepare; activating the selected Chat loads its configuration", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe({ chatId, active }: { chatId: string; active: boolean }) {
    current = useEngineSession({
      enabled: true,
      engineId: "engine",
      agentKey: "project",
      chatId,
      running: false,
      active,
    });
    return null;
  }
  (api.prepareEngineSession as jest.Mock)
    .mockClear()
    .mockImplementation(({ chatId }) => Promise.resolve({ data: prepared(chatId) }));
  try {
    await act(async () => root.render(<Probe chatId="one" active={false} />));
    await act(async () => root.render(<Probe chatId="two" active={false} />));
    expect(api.prepareEngineSession).not.toHaveBeenCalled();
    await act(async () => root.render(<Probe chatId="two" active />));
    expect(api.prepareEngineSession).toHaveBeenCalledTimes(1);
    expect(current.prepared?.chatId).toBe("two");
    expect(current.canSend).toBe(true);
  } finally {
    act(() => root.unmount());
  }
});

test("idle restoration with unchanged options does not demand a manual retry", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe() {
    current = useEngineSession({
      active: true,
      enabled: true,
      engineId: "engine",
      agentKey: "project",
      chatId: "one",
      running: false,
    });
    return null;
  }
  (api.prepareEngineSession as jest.Mock).mockResolvedValue({ data: prepared("one") });
  try {
    await act(async () => root.render(<Probe />));
    (api.prepareEngineSession as jest.Mock).mockResolvedValue({
      data: { ...prepared("one"), preparationId: "restored-generation" },
    });
    let allowed = false;
    await act(async () => {
      allowed = await current.verifyBeforeSend();
    });
    expect(allowed).toBe(true);
    expect(current.error).toBe("");
    expect(current.prepared?.preparationId).toBe("restored-generation");
  } finally {
    act(() => root.unmount());
  }
});

test("sending without an earlier pointer interaction lazily prepares the already reserved draft", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe() {
    current = useEngineSession({
      active: false,
      enabled: true,
      engineId: "engine",
      agentKey: "project",
      chatId: "",
      running: false,
    });
    return null;
  }
  (api.prepareEngineSession as jest.Mock)
    .mockClear()
    .mockImplementation(({ chatId }) => Promise.resolve({ data: prepared(chatId) }));
  try {
    await act(async () => root.render(<Probe />));
    expect(api.prepareEngineSession).not.toHaveBeenCalled();
    const draft = current.pendingChatId;
    expect(draft).toMatch(/^chat_/);
    expect(current.canSend).toBe(true);
    let allowed = false;
    await act(async () => {
      allowed = await current.verifyBeforeSend();
    });
    expect(allowed).toBe(true);
    expect(current.prepared?.chatId).toBe(draft);
    expect(api.prepareEngineSession).toHaveBeenCalledTimes(1);
  } finally {
    act(() => root.unmount());
  }
});

test.each(["", "restored-upload-chat"])(
  "upload completion and clearing preserve the prepared draft (%s)",
  async (restored) => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks();
    const root = createRoot(document.createElement("div"));
    let current!: ReturnType<typeof useEngineSession>;
    function Probe({ draftChatId }: { draftChatId: string }) {
      current = useEngineSession({
        active: true,
        enabled: true,
        engineId: "engine",
        agentKey: "project",
        chatId: "",
        draftChatId,
        running: false,
      });
      return null;
    }
    (api.prepareEngineSession as jest.Mock).mockImplementation(({ chatId }) =>
      Promise.resolve({ data: prepared(chatId) }),
    );
    try {
      await act(async () => root.render(<Probe draftChatId={restored} />));
      const id = current.pendingChatId;
      const original = current.prepared;
      await act(async () => root.render(<Probe draftChatId={id} />));
      await act(async () => root.render(<Probe draftChatId="" />));
      expect(current.pendingChatId).toBe(id);
      expect(current.prepared).toBe(original);
      expect(api.prepareEngineSession).not.toHaveBeenCalled();
      expect((api.previewEngineConfig as jest.Mock).mock.calls[0][2].aborted).toBe(false);
    } finally {
      act(() => root.unmount());
    }
  },
);

test("running configuration reads ignore late Chats and wait for an admitted Query snapshot without preparing", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  jest.useFakeTimers();
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe({ chatId, running = true }: { chatId: string; running?: boolean }) {
    current = useEngineSession({
      active: false,
      enabled: true,
      engineId: "engine",
      agentKey: "project",
      chatId,
      running,
    });
    return null;
  }
  let finishFirst!: (value: unknown) => void;
  let firstSignal!: AbortSignal;
  (api.getEngineSessionConfig as jest.Mock)
    .mockImplementationOnce((_, signal) => {
      firstSignal = signal;
      return new Promise((resolve) => {
        finishFirst = resolve;
      });
    })
    .mockRejectedValueOnce(new ApiError("starting", { data: { errorCode: "session_configuration_stale" } }))
    .mockResolvedValue({ data: prepared("two", "B") });
  try {
    await act(async () => root.render(<Probe chatId="one" />));
    await act(async () => root.render(<Probe chatId="two" />));
    expect(firstSignal.aborted).toBe(true);
    await act(async () => {
      finishFirst({ data: prepared("one") });
    });
    expect(current.prepared).toBeNull();
    expect(current.error).toBe("");
    expect(current.busy).toBe(false);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });
    expect(current.prepared?.chatId).toBe("two");
    expect(current.prepared?.configOptions[0].currentValue).toBe("B");
    expect(current.canSend).toBe(false);
    await act(async () => {
      await current.configure("model", "A");
    });
    expect(api.configureEngineSession).not.toHaveBeenCalled();
    expect(api.prepareEngineSession).not.toHaveBeenCalled();
    await act(async () => root.render(<Probe chatId="two" running={false} />));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5000);
    });
    expect(api.getEngineSessionConfig).toHaveBeenCalledTimes(3);
  } finally {
    act(() => root.unmount());
    jest.useRealTimers();
  }
});

test("new Chat displays cached choices during refresh and confirms a local selection only on send", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe() {
    current = useEngineSession({
      active: false,
      enabled: true,
      engineId: "engine",
      agentKey: "project",
      chatId: "",
      running: false,
    });
    return null;
  }
  let refreshed!: (value: unknown) => void;
  const refresh = new Promise((resolve) => {
    refreshed = resolve;
  });
  (api.previewEngineConfig as jest.Mock).mockImplementation((_key, reload) =>
    reload ? refresh : Promise.resolve({ data: prepared("") }),
  );
  (api.prepareEngineSession as jest.Mock).mockImplementation(({ chatId }) =>
    Promise.resolve({ data: prepared(chatId) }),
  );
  (api.configureEngineSession as jest.Mock).mockImplementation(({ chatId }) =>
    Promise.resolve({ data: prepared(chatId, "B", 2) }),
  );
  try {
    await act(async () => root.render(<Probe />));
    expect(current.prepared?.configOptions[0].currentValue).toBe("A");
    expect(current.busy).toBe(false);
    expect(current.canSend).toBe(true);
    expect(api.prepareEngineSession).not.toHaveBeenCalled();
    await act(async () => {
      await current.configure("model", "B");
    });
    expect(current.prepared?.configOptions[0].currentValue).toBe("B");
    expect(api.configureEngineSession).not.toHaveBeenCalled();
    await act(async () => {
      refreshed({ data: prepared("") });
      await refresh;
    });
    expect(current.prepared?.configOptions[0].currentValue).toBe("B");
    let allowed = false;
    await act(async () => {
      allowed = await current.verifyBeforeSend();
    });
    expect(allowed).toBe(true);
    expect(current.prepared?.configOptions[0].currentValue).toBe("B");
    expect(api.configureEngineSession).toHaveBeenCalledWith(
      expect.objectContaining({ chatId: current.pendingChatId, selections: [{ configId: "model", value: "B" }] }),
      expect.any(AbortSignal),
    );
  } finally {
    act(() => root.unmount());
  }
});

test("an explicit refresh keeps a draft and its selections, ignoring the previous discovery", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe() {
    current = useEngineSession({ active: true, enabled: true, engineId: "engine", agentKey: "project",
      chatId: "", draftChatId: "draft", running: false });
    return null;
  }
  let stale!: (err: Error) => void;
  (api.previewEngineConfig as jest.Mock)
    .mockResolvedValueOnce({ data: prepared("") })
    .mockImplementationOnce(() => new Promise((_, reject) => { stale = reject; }))
    .mockResolvedValue({ data: prepared("") });
  (api.refreshEngineAuth as jest.Mock).mockResolvedValue({ data: { engineId: "engine", state: "unknown", methods: [] } });
  try {
    await act(async () => root.render(<Probe />));
    await act(async () => current.configure("model", "B"));
    await act(async () => current.refreshAuth());
    await act(async () => stale(new ApiError("login", { data: { errorCode: "auth_required" } })));
    expect(api.prepareEngineSession).not.toHaveBeenCalled();
    expect(api.previewEngineConfig).toHaveBeenCalledTimes(4);
    expect(current.pendingChatId).toBe("draft");
    expect(current.prepared?.configOptions[0].currentValue).toBe("B");
    expect(current.preview).toBe(true);
    expect(current.canSend).toBe(true);
    expect(api.getEngineAuthStatus).not.toHaveBeenCalled();
    expect(api.configureEngineSession).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
  }
});

test("refreshing a draft cannot silently drop a selected model when new discovery has no settings", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe() {
    current = useEngineSession({ active: true, enabled: true, engineId: "engine", agentKey: "project",
      chatId: "", draftChatId: "draft", running: false });
    return null;
  }
  const empty = { data: { ...prepared("draft"), configOptions: [] } };
  (api.prepareEngineSession as jest.Mock).mockResolvedValue(empty);
  (api.refreshEngineAuth as jest.Mock).mockResolvedValue({ data: { engineId: "engine", state: "unknown", methods: [] } });
  try {
    await act(async () => root.render(<Probe />));
    await act(async () => current.configure("model", "B"));
    (api.previewEngineConfig as jest.Mock).mockResolvedValue(empty);
    await act(async () => current.refreshAuth());
    await act(async () => { expect(await current.verifyBeforeSend()).toBe(false); });
    expect(current.error).toBe("session_configuration_stale");
    expect(api.configureEngineSession).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
  }
});

test("a late discovery failure cannot revoke a successfully prepared send", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe() {
    current = useEngineSession({
      active: false,
      enabled: true,
      engineId: "engine",
      agentKey: "project",
      chatId: "",
      running: false,
    });
    return null;
  }
  let reject!: (error: unknown) => void;
  const refresh = new Promise((_resolve, fail) => {
    reject = fail;
  });
  (api.previewEngineConfig as jest.Mock).mockImplementation((_key, reload) =>
    reload ? refresh : Promise.resolve({ data: prepared("") }),
  );
  (api.prepareEngineSession as jest.Mock).mockImplementation(({ chatId }) =>
    Promise.resolve({ data: prepared(chatId) }),
  );
  try {
    await act(async () => root.render(<Probe />));
    await act(async () => {
      expect(await current.verifyBeforeSend()).toBe(true);
    });
    await act(async () => {
      reject(new ApiError("auth_required", { data: { errorCode: "auth_required" } }));
      await refresh.catch(() => {});
    });
    expect(current.error).toBe("");
    expect(current.canSend).toBe(true);
  } finally {
    act(() => root.unmount());
  }
});

test("a selected option removed by refreshed capabilities blocks sending instead of reverting silently", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe() {
    current = useEngineSession({
      active: false,
      enabled: true,
      engineId: "engine",
      agentKey: "project",
      chatId: "",
      running: false,
    });
    return null;
  }
  let refreshed!: (value: unknown) => void;
  const refresh = new Promise((resolve) => {
    refreshed = resolve;
  });
  const mode = { ...prepared("").configOptions[0], id: "mode", name: "Mode" };
  (api.previewEngineConfig as jest.Mock).mockImplementation((_key, reload) =>
    reload
      ? refresh
      : Promise.resolve({ data: { ...prepared(""), configOptions: [...prepared("").configOptions, mode] } }),
  );
  (api.prepareEngineSession as jest.Mock).mockImplementation(({ chatId }) =>
    Promise.resolve({ data: prepared(chatId) }),
  );
  try {
    await act(async () => root.render(<Probe />));
    await act(async () => {
      await current.configure("mode", "B");
    });
    await act(async () => {
      refreshed({ data: prepared("") });
      await refresh;
    });
    await act(async () => {
      expect(await current.verifyBeforeSend()).toBe(false);
    });
    expect(current.error).toBe("session_configuration_stale");
    expect(api.configureEngineSession).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
  }
});

test("busy discovery leaves cached controls and sending available, then stops retrying on navigation", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  jest.useFakeTimers();
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe({ chatId = "" }: { chatId?: string }) {
    current = useEngineSession({
      active: false,
      enabled: true,
      engineId: "engine",
      agentKey: "project",
      chatId,
      running: false,
    });
    return null;
  }
  (api.previewEngineConfig as jest.Mock).mockImplementation((_key, refresh) =>
    refresh
      ? Promise.reject(new ApiError("engine_busy", { data: { errorCode: "engine_busy" } }))
      : Promise.resolve({ data: prepared("") }),
  );
  try {
    await act(async () => root.render(<Probe />));
    expect(current.prepared?.configOptions[0].currentValue).toBe("A");
    expect(current.error).toBe("");
    expect(current.busy).toBe(false);
    expect(current.canSend).toBe(true);
    await act(async () => {
      await current.configure("model", "B");
    });
    expect(current.prepared?.configOptions[0].currentValue).toBe("B");
    await act(async () => root.render(<Probe chatId="history" />));
    const requests = (api.previewEngineConfig as jest.Mock).mock.calls.length;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(6000);
    });
    expect(api.previewEngineConfig).toHaveBeenCalledTimes(requests);
    expect(api.prepareEngineSession).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    jest.useRealTimers();
  }
});

test("switching resident Chats reads their snapshots without preparing again, but send still verifies", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe({ chatId }: { chatId: string }) {
    current = useEngineSession({
      active: true,
      enabled: true,
      engineId: "engine",
      agentKey: "project",
      chatId,
      running: false,
    });
    return null;
  }
  (api.getEngineSessionConfig as jest.Mock).mockImplementation((chatId) =>
    Promise.resolve({ data: prepared(chatId, chatId === "one" ? "A" : "B") }),
  );
  (api.prepareEngineSession as jest.Mock).mockImplementation(({ chatId }) =>
    Promise.resolve({ data: prepared(chatId) }),
  );
  try {
    for (const chatId of ["one", "two", "one"]) {
      await act(async () => root.render(<Probe chatId={chatId} />));
      expect(current.prepared?.chatId).toBe(chatId);
      expect(current.prepared?.configOptions[0].currentValue).toBe(chatId === "one" ? "A" : "B");
      expect(current.busy).toBe(false);
    }
    expect(api.prepareEngineSession).not.toHaveBeenCalled();
    await act(async () => {
      expect(await current.verifyBeforeSend()).toBe(true);
    });
    expect(api.prepareEngineSession).toHaveBeenCalledTimes(1);
  } finally {
    act(() => root.unmount());
  }
});

test("uncached discovery stops loading after bounded capacity retries and supports explicit retry", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  jest.useFakeTimers();
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe() {
    current = useEngineSession({
      active: true,
      enabled: true,
      engineId: "engine",
      agentKey: "project",
      chatId: "",
      running: false,
    });
    return null;
  }
  (api.previewEngineConfig as jest.Mock).mockImplementation((_key, refresh) =>
    refresh
      ? Promise.reject(new ApiError("engine_busy", { data: { errorCode: "engine_busy" } }))
      : Promise.resolve({ data: { engineId: "engine", configOptions: [] } }),
  );
  (api.prepareEngineSession as jest.Mock).mockImplementation(({ chatId }) =>
    Promise.resolve({ data: prepared(chatId) }),
  );
  try {
    await act(async () => root.render(<Probe />));
    expect(current.previewLoading).toBe(true);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30000);
    });
    expect(current.previewLoading).toBe(false);
    expect(current.error).toBe("engine_busy");
    expect((api.previewEngineConfig as jest.Mock).mock.calls.filter(([, refresh]) => refresh)).toHaveLength(3);
    expect(jest.getTimerCount()).toBe(0);
    await act(async () => {
      await current.prepare();
    });
    expect(current.error).toBe("");
    expect(current.canSend).toBe(true);
  } finally {
    act(() => root.unmount());
    jest.useRealTimers();
  }
});

it.each(["another engine", "different default"])("blocks sending after preparation returns %s", async change => {
  jest.clearAllMocks();
  const root = createRoot(document.createElement("div"));
  let current!: ReturnType<typeof useEngineSession>;
  function Probe() {
    current = useEngineSession({
      active: true, enabled: true, engineId: "engine", agentKey: "project", chatId: "", running: false,
    });
    return null;
  }
  jest.mocked(api.prepareEngineSession).mockImplementation(async ({ chatId }) => ({
    status: 200, code: 0, msg: "ok",
    data: change === "another engine" ? {...prepared(chatId), engineId: "other"} : prepared(chatId, "B"),
  }));
  try {
    await act(async () => root.render(<Probe />));
    await act(async () => { expect(await current.verifyBeforeSend()).toBe(false); });
    expect(current.error).toBe("session_configuration_stale");
    expect(api.configureEngineSession).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
  }
});

describe("effective session capabilities", () => {
  let root: ReturnType<typeof createRoot>;
  let current: ReturnType<typeof useEngineSession>;
  type Props = { id?: string; chatId?: string; draftChatId?: string; running?: boolean };
  function Probe({ id, chatId = id || "", draftChatId = "draft", running = false }: Props) {
    current = useEngineSession({
      active: true, enabled: true, engineId: id || "engine", agentKey: id || "project", chatId, draftChatId, running,
    });
    return null;
  }
  const render = async (props: Props = {}) => act(async () => root.render(<Probe {...props} />));
  beforeEach(() => {
    jest.clearAllMocks();
    root = createRoot(document.createElement("div"));
  });
  afterEach(() => { act(() => root.unmount()); });

  it.each(["engine_unavailable", "dependency_missing"])("blocks a cached draft on %s and retries only the original project", async errorCode => {
    let rejectRefresh!: (error: ApiError) => void;
    (api.previewEngineConfig as jest.Mock)
      .mockResolvedValueOnce({ data: prepared("") })
      .mockReturnValueOnce(new Promise((_resolve, reject) => { rejectRefresh = reject; }));
    await render();
    expect(current.canSend).toBe(true);
    expect(current.prepared?.engineId).toBe("engine");

    await act(async () => rejectRefresh(new ApiError("disabled", { status: 503, data: { errorCode } })));
    expect(current.canSend).toBe(false);
    expect(current.error).toBe(errorCode);
    expect(await current.verifyBeforeSend()).toBe(false);
    expect(api.prepareEngineSession).not.toHaveBeenCalled();

    (api.prepareEngineSession as jest.Mock).mockResolvedValueOnce({ data: prepared("draft") });
    await act(async () => { await current.prepare(); });
    expect(api.prepareEngineSession).toHaveBeenCalledTimes(1);
    expect(api.prepareEngineSession).toHaveBeenCalledWith({ agentKey: "project", chatId: "draft" }, expect.any(AbortSignal));
    expect(current.canSend).toBe(true);
  });

  function unavailableModel() {
    const data = prepared("draft", "retired");
    Object.assign(data.configOptions[0], { unavailableModel: { value: "retired" } });
    return data;
  }

  it("requires an explicit model when the local default is unavailable and confirms that choice before sending", async () => {
    const data = unavailableModel();
    (api.previewEngineConfig as jest.Mock).mockResolvedValue({ data });
    (api.prepareEngineSession as jest.Mock).mockResolvedValue({ data });
    (api.configureEngineSession as jest.Mock).mockResolvedValueOnce({ data: prepared("draft", "A", 2) });
    await render();
    expect(current.canSend).toBe(false);
    expect(await current.verifyBeforeSend()).toBe(false);
    expect(api.prepareEngineSession).not.toHaveBeenCalled();
    await act(async () => current.configure("model", "A"));
    expect(current.canSend).toBe(true);
    await act(async () => { expect(await current.verifyBeforeSend()).toBe(true); });
    expect(api.configureEngineSession).toHaveBeenCalledWith(expect.objectContaining({
      selections: [{ configId: "model", value: "A" }],
    }), expect.any(AbortSignal));
  });

  it("keeps the model menu usable when only preparation discovers the unavailable default", async () => {
    const ready = prepared("draft", "B", 2);
    (api.previewEngineConfig as jest.Mock).mockReturnValue(new Promise(() => {}));
    (api.prepareEngineSession as jest.Mock)
      .mockResolvedValueOnce({ data: unavailableModel() })
      .mockResolvedValueOnce({ data: ready });
    (api.configureEngineSession as jest.Mock).mockResolvedValueOnce({ data: ready });
    await render();
    await act(async () => { expect(await current.verifyBeforeSend()).toBe(false); });
    expect(current.error).toBe("");
    expect(current.canSend).toBe(false);
    expect(current.auth).toBeNull();
    await act(async () => current.configure("model", "B"));
    expect(current.canSend).toBe(true);
    await act(async () => { expect(await current.verifyBeforeSend()).toBe(true); });
    expect(current.pendingChatId).toBe("draft");
  });

  function modeSettings(value = "A", revision = 1, sensitive = true) {
    const data = prepared("draft", value, revision);
    const mode = { ...data.configOptions[0], id: "mode", category: "mode",
      choices: [{ value: "A", name: "Standard" }, { value: "B", name: "Elevated", requiresConfirmation: sensitive }] };
    return { ...data, configOptions: [mode] };
  }

  it("keeps a confirmed mode but blocks dispatch when its receipt reveals an unavailable model", async () => {
    const initial = modeSettings("A", 1, false);
    const updated = modeSettings("B", 2, false);
    updated.configOptions.push(unavailableModel().configOptions[0]);
    (api.previewEngineConfig as jest.Mock).mockResolvedValue({ data: initial });
    (api.prepareEngineSession as jest.Mock).mockResolvedValue({ data: initial });
    (api.configureEngineSession as jest.Mock).mockResolvedValueOnce({ data: updated });
    await render();
    await act(async () => current.configure("mode", "B"));
    await act(async () => { expect(await current.verifyBeforeSend()).toBe(false); });
    expect(current.canSend).toBe(false);
    expect(current.error).toBe("");
    expect(current.prepared).toEqual(updated);
  });

  it.each(["category", "confirmation requirement"])("rejects a mode receipt with a changed %s", async changed => {
    const response = modeSettings("B", 2, changed !== "confirmation requirement");
    if (changed === "category") response.configOptions[0].category = "model";
    (api.getEngineSessionConfig as jest.Mock).mockResolvedValue({ data: modeSettings() });
    (api.configureEngineSession as jest.Mock).mockResolvedValue({ data: response });
    await render({ chatId: "draft" });
    await act(async () => current.configure("mode", "B", true));
    expect(api.configureEngineSession).toHaveBeenCalledTimes(1);
    expect(current.error).toBe("session_configuration_stale");
    expect(current.canSend).toBe(false);
  });

  it.each([
    ["enables", true], ["enables", false], ["removes", false], ["keeps", true], ["keeps", false],
    ["switches", true], ["switches", false],
  ] as const)("a model receipt %s the current mode (draft=%s)", async (change, draft) => {
    const sensitive = change !== "switches";
    const initial = modeSettings(change === "keeps" || change === "removes" ? "B" : "A", 1, sensitive);
    const updated = modeSettings("B", 2, sensitive);
    if (change === "keeps") {
      // Standard ACP may flag every choice, including the existing default.
      for (const settings of [initial, updated]) Object.assign(settings.configOptions[0].choices[0], { requiresConfirmation: true });
    }
    if (change === "removes") updated.configOptions = [];
    initial.configOptions.push(prepared("draft").configOptions[0]);
    updated.configOptions.push(prepared("draft", "B").configOptions[0]);
    (api.getEngineSessionConfig as jest.Mock).mockResolvedValue({ data: initial });
    (api.previewEngineConfig as jest.Mock).mockResolvedValue({ data: initial });
    (api.prepareEngineSession as jest.Mock).mockResolvedValue({ data: initial });
    (api.configureEngineSession as jest.Mock).mockResolvedValue({ data: updated });
    await render({ chatId: draft ? "" : "draft" });
    await act(async () => current.configure("model", "B"));
    if (draft) await act(async () => { expect(await current.verifyBeforeSend()).toBe(change === "keeps"); });
    expect(api.configureEngineSession).toHaveBeenCalledTimes(1);
    expect(api.configureEngineSession).toHaveBeenCalledWith({
      chatId: "draft", preparationId: "p-draft", configRevision: 1,
      selections: [{ configId: "model", value: "B" }],
    }, expect.any(AbortSignal));
    expect(current.canSend).toBe(change === "keeps");
    if (change !== "keeps") {
      expect(current.error).toBe("session_configuration_stale");
      return;
    }
    (api.prepareEngineSession as jest.Mock).mockResolvedValue({ data: { ...updated, preparationId: "resumed" } });
    await act(async () => { expect(await current.verifyBeforeSend()).toBe(true); });
    expect(api.configureEngineSession).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["changed", false, true],
    ["removed", false, true],
    ["removed", true, false],
  ] as const)("checks the new model's %s effort on first send (explicit=%s)", async (change, explicit, allowed) => {
    const initial = prepared("draft");
    const effort = { ...initial.configOptions[0], id: "effort", name: "Effort", category: "thought_level" };
    initial.configOptions.push(effort);
    const updated = prepared("draft", "B", 2);
    if (change === "changed") updated.configOptions.push({ ...effort, currentValue: "B" });
    (api.previewEngineConfig as jest.Mock).mockResolvedValue({ data: initial });
    (api.prepareEngineSession as jest.Mock).mockResolvedValue({ data: initial });
    (api.configureEngineSession as jest.Mock).mockResolvedValue({ data: updated });
    await render();
    await act(async () => current.configure("model", "B"));
    if (explicit) await act(async () => current.configure("effort", "B"));
    await act(async () => { expect(await current.verifyBeforeSend()).toBe(allowed); });
    expect(current.error).toBe(allowed ? "" : "session_configuration_stale");
    expect(current.prepared).toEqual(updated);
    expect(api.configureEngineSession).toHaveBeenCalledTimes(1);
  });

  it.each(["added", "reclassified", "switched"])("blocks first send when a mode is %s during preparation", async change => {
    const updated = modeSettings("B", 1, change !== "switched");
    if (change === "added") updated.configOptions.push(prepared("draft").configOptions[0]);
    else (api.previewEngineConfig as jest.Mock).mockResolvedValue({ data: modeSettings(change === "switched" ? "A" : "B", 1, false) });
    (api.prepareEngineSession as jest.Mock).mockResolvedValue({ data: updated });
    await render();
    await act(async () => { expect(await current.verifyBeforeSend()).toBe(false); });
    expect(current.error).toBe("session_configuration_stale");
    expect(api.configureEngineSession).not.toHaveBeenCalled();
  });

  it("uses a draft confirmation only for its exact mode on first send", async () => {
    (api.previewEngineConfig as jest.Mock).mockResolvedValue({ data: modeSettings() });
    (api.prepareEngineSession as jest.Mock).mockResolvedValue({ data: modeSettings() });
    (api.configureEngineSession as jest.Mock).mockResolvedValue({ data: modeSettings("B", 2) });
    await render();
    await act(async () => current.configure("mode", "B"));
    expect(current.prepared?.configOptions[0].currentValue).toBe("A");
    await act(async () => current.configure("mode", "B", true));
    expect(api.configureEngineSession).not.toHaveBeenCalled();
    await act(async () => { expect(await current.verifyBeforeSend()).toBe(true); });
    expect(api.configureEngineSession).toHaveBeenCalledWith({
      chatId: "draft", preparationId: "p-draft", configRevision: 1, confirmed: true,
      selections: [{ configId: "mode", value: "B" }],
    }, expect.any(AbortSignal));
  });

  it.each([true, false])("stops a draft when a choice's confirmation requirement changes (was required=%s)", async sensitive => {
    (api.previewEngineConfig as jest.Mock).mockResolvedValue({ data: modeSettings("A", 1, sensitive) });
    (api.prepareEngineSession as jest.Mock).mockResolvedValue({ data: modeSettings("A", 1, !sensitive) });
    await render();
    await act(async () => current.configure("mode", "B", sensitive));
    await act(async () => { expect(await current.verifyBeforeSend()).toBe(false); });
    expect(current.error).toBe("session_configuration_stale");
    expect(api.configureEngineSession).not.toHaveBeenCalled();
  });

  it("only the current session's supported choices can trigger configuration writes", async () => {
    (api.getEngineSessionConfig as jest.Mock).mockImplementation(async (chatId) => ({
      data: { ...prepared(chatId), engineId: chatId,
        capabilities: { ...prepared(chatId).capabilities, configuration: chatId === "enabled" } },
    }));
    await render({ id: "disabled" });
    await act(async () => current.configure("model", "B"));
    await render({ id: "enabled" });
    const edit = current.configure;
    await act(async () => edit("model", "unsupported"));
    await act(async () => edit("permission", "B"));
    await render({ id: "enabled", running: true });
    await act(async () => edit("model", "B"));
    expect(api.configureEngineSession).not.toHaveBeenCalled();
  });

  it.each([false, true])("switching projects isolates snapshots and ignores stale menu actions (running=%s)", async running => {
    const first = { ...prepared("first"), engineId: "first" };
    (api.getEngineSessionConfig as jest.Mock).mockImplementation(async (id) => ({
      data: id === "first" || id === "second" ? first
        : id === "third" ? { ...first, engineId: id } : { ...prepared(id), engineId: id },
    }));
    await render({ id: "first", running });
    const edit = current.configure;
    expect(current.prepared?.chatId).toBe("first");
    for (const id of ["second", "third"]) {
      await render({ id, running });
      expect(current.prepared).toBeNull();
    }
    await render({ id: "fourth", running });
    expect(current.prepared?.engineId).toBe("fourth");
    await act(async () => edit("model", "B"));
    expect(api.configureEngineSession).not.toHaveBeenCalled();
  });

  it.each(["other engine", "changed category", "revoked capability", "removed choices", "required confirmation"])("a refresh cannot apply a draft choice after %s", async reason => {
    const draft = prepared("draft");
    const refreshed = prepared("");
    if (reason === "other engine") refreshed.engineId = "another";
    if (reason === "changed category") refreshed.configOptions[0].category = "mode";
    if (reason === "revoked capability") refreshed.capabilities.configuration = false;
    if (reason === "removed choices") refreshed.configOptions = [];
    if (reason === "required confirmation") Object.assign(refreshed.configOptions[0].choices[1], { requiresConfirmation: true });
    let finish!: () => void;
    (api.previewEngineConfig as jest.Mock).mockResolvedValueOnce({ data: draft })
      .mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ data: refreshed }); }));
    (api.prepareEngineSession as jest.Mock).mockResolvedValue({ data: draft });
    await render();
    await act(async () => current.configure("model", "B"));
    await act(async () => finish());
    expect(current.prepared?.engineId).not.toBe("another");
    expect(current.error).toBe("session_configuration_stale");
    await act(async () => { expect(await current.verifyBeforeSend()).toBe(false); });
    expect(current.error).toBe("session_configuration_stale");
    expect(api.configureEngineSession).not.toHaveBeenCalled();
  });

  it.each([
    ["revoked setting", { capabilities: undefined }],
    ["different Chat", { chatId: "other" }],
    ["different preparation", { preparationId: "other" }],
    ["old revision", { configRevision: 1 }],
    ["unconfirmed value", { configOptions: prepared("").configOptions }],
  ])("a draft PUT with %s blocks dispatch and preserves the draft Chat", async (_, patch) => {
    (api.prepareEngineSession as jest.Mock).mockResolvedValue({ data: prepared("draft") });
    (api.configureEngineSession as jest.Mock).mockResolvedValue({ data: { ...prepared("draft", "B", 2), ...patch } });
    await render();
    await act(async () => current.configure("model", "B"));
    await act(async () => { expect(await current.verifyBeforeSend()).toBe(false); });
    expect(current.error).toBe("session_configuration_stale");
    expect(current.pendingChatId).toBe("draft");
    expect(current.prepared?.chatId).not.toBe("other");
  });

  it.each(["revoked", "different category", "different revision"])("revalidates before sending if a setting has %s", async reason => {
    const existing = reason === "different revision";
    const updated = prepared("chat");
    if (reason === "revoked") updated.capabilities.configuration = false;
    if (reason === "different category") updated.configOptions[0].category = "mode";
    if (existing) updated.configRevision++;
    (api.getEngineSessionConfig as jest.Mock).mockResolvedValue({ data: prepared("chat") });
    (api.prepareEngineSession as jest.Mock).mockResolvedValue({ data: updated });
    await render({ chatId: existing ? "chat" : "", draftChatId: "chat" });
    if (!existing) await act(async () => current.configure("model", "B"));
    await act(async () => { expect(await current.verifyBeforeSend()).toBe(false); });
    expect(api.configureEngineSession).not.toHaveBeenCalled();
    expect(current.error).toBe("session_configuration_stale");
  });

  it("blocks sending when a later choice silently resets an earlier selected value", async () => {
    const initial = prepared("draft");
    const mode = { ...initial.configOptions[0], id: "mode", category: "mode" };
    initial.configOptions.push(mode);
    const modelConfirmed = prepared("draft", "B", 2);
    modelConfirmed.configOptions.push(mode);
    const modeConfirmed = prepared("draft", "A", 3);
    modeConfirmed.configOptions.push({ ...mode, currentValue: "B" });
    (api.previewEngineConfig as jest.Mock).mockResolvedValue({ data: initial });
    (api.prepareEngineSession as jest.Mock).mockResolvedValue({ data: initial });
    (api.configureEngineSession as jest.Mock)
      .mockResolvedValueOnce({ data: modelConfirmed })
      .mockResolvedValueOnce({ data: modeConfirmed });
    await render();
    await act(async () => current.configure("model", "B"));
    await act(async () => current.configure("mode", "B"));
    await act(async () => { expect(await current.verifyBeforeSend()).toBe(false); });
    expect(current.error).toBe("session_configuration_stale");
    expect(api.configureEngineSession).toHaveBeenNthCalledWith(2,
      expect.objectContaining({ configRevision: 2, selections: [{ configId: "mode", value: "B" }] }),
      expect.any(AbortSignal));
  });

  it("shares only confirmed fork points with the timeline and withdraws them while running or switching", async () => {
    let state = createInitialState();
    const dispatch = (action: Parameters<typeof appReducer>[1]) => { state = appReducer(state, action); };
    function Session({ chatId, running = false }: { chatId: string; running?: boolean }) {
      useEngineSession({ active: true, enabled: true, engineId: "engine", agentKey: "project", chatId, running, dispatch });
      return null;
    }
    const data = prepared("chat");
    const eligible = { ...data, forkRunIds: ["B"], capabilities: { ...data.capabilities, fork_latest: true } };
    (api.previewEngineConfig as jest.Mock).mockResolvedValue({ data: eligible });
    (api.getEngineSessionConfig as jest.Mock).mockResolvedValue({ data: eligible });
    await act(async () => root.render(<Session chatId="" />));
    expect(state.engineFork).toBeNull();
    await act(async () => root.render(<Session chatId="chat" />));
    expect(state.engineFork).toEqual({
      chatId: "chat", agentKey: "project", engineId: "engine", runIds: new Set(["B"]), latestOnly: true,
    });
    await act(async () => root.render(<Session chatId="chat" running />));
    expect(state.engineFork).toBeNull();
    (api.getEngineSessionConfig as jest.Mock).mockResolvedValue({ data: { ...prepared("other"), forkRunIds: ["X"] } });
    await act(async () => root.render(<Session chatId="other" />));
    expect(state.engineFork).toBeNull();
  });

  it("reads the completed Run's new fork point once without reopening the session", async () => {
    const data = prepared("chat");
    (api.getEngineSessionConfig as jest.Mock)
      .mockResolvedValueOnce({ data })
      .mockResolvedValueOnce({ data: {
        ...data, forkRunIds: ["A", "B"], capabilities: { ...data.capabilities, fork_at_message: true },
      } });
    await render({ chatId: "chat", running: true });
    await render({ chatId: "chat", running: false });
    expect(current.prepared?.forkRunIds).toEqual(["A", "B"]);
    expect(api.getEngineSessionConfig).toHaveBeenCalledTimes(2);
    expect(api.prepareEngineSession).not.toHaveBeenCalled();
  });

  it("does not let a delayed idle snapshot revoke a running Chat's approval capability", async () => {
    let finish!: () => void;
    const stale = prepared("chat");
    stale.capabilities.permission = false;
    (api.getEngineSessionConfig as jest.Mock)
      .mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ data: stale }); }))
      .mockResolvedValue({ data: prepared("chat", "B", 2) });
    await render({ chatId: "chat" });
    await render({ chatId: "chat", running: true });
    expect(current.prepared?.capabilities?.permission).toBe(true);
    await act(async () => finish());
    expect(current.prepared?.capabilities?.permission).toBe(true);
    expect(current.prepared?.configRevision).toBe(2);
    expect(api.prepareEngineSession).not.toHaveBeenCalled();
  });
});
