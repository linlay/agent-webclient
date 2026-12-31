/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { TextDecoder, TextEncoder } from "node:util";
Object.assign(globalThis, { TextEncoder, TextDecoder, IS_REACT_ACT_ENVIRONMENT: true });
const { MemoryRouter, Routes, Route, useLocation, useNavigate } = require("react-router-dom");
const { AppProvider, useAppContext } = require("@/app/state/AppContext");
const { AgentChatShell } = require("./AgentChatShell");
const { CHAT_PREPARATION_TIMEOUT_MS } = require("@/features/conversation/lib/chatTransition");
const { getChat, getAgent, deriveChat, submitFeedback } = require("@/shared/data");
const { message } = require("antd");
const { I18nProvider } = require("@/shared/i18n");
const { RealtimeTransportProvider } = require("@/features/transport/components/RealtimeTransportProvider");
const unexpectedTransportCall = () => { throw new Error("Unexpected transport operation in navigation test"); };
const createTestTransport = () => ({
  kind: "standalone",
  runs: {
    startQuery: unexpectedTransportCall, startBtw: unexpectedTransportCall,
    subscribe: unexpectedTransportCall, interrupt: unexpectedTransportCall,
    submitAwaiting: unexpectedTransportCall, submitTool: unexpectedTransportCall,
    steer: unexpectedTransportCall, updateAccessLevel: unexpectedTransportCall,
  },
  push: { subscribe: () => () => undefined },
  terminal: { open: unexpectedTransportCall, subscribeStatus: () => () => undefined },
  getStatus: () => "disconnected",
  subscribeStatus: () => () => undefined,
  dispose: () => undefined,
});
let mockConversationActions: any;

// Keep the real Router, AppProvider/reducer, route coordinator, replay loader,
// Shell, ConversationStage, ArtifactPanel and PlanPanel. Isolate other runtimes.
jest.mock("@/app/layout/hooks/useAppRuntimes", () => ({
  useAppRuntimes: (options: any) => {
    const React = require("react");
    const actions = require("@/features/conversation/hooks/useConversationActions").useConversationActions();
    mockConversationActions = actions;
    require("@/features/conversation/hooks/useConversationRouteLoad").useConversationRouteLoad(actions, options.targetChatId, options.routeReady);
    React.useEffect(() => {
      const listener = (event: any) => { void actions.loadChat(event.detail.chatId); };
      window.addEventListener("agent:load-chat", listener);
      return () => window.removeEventListener("agent:load-chat", listener);
    }, [actions.loadChat]);
    return { ...actions, loadAgents: async () => undefined };
  },
}));
jest.mock("@/app/layout/ShellOverlays", () => ({ ShellOverlays: () => null }));
jest.mock("@/features/composer/components/ComposerArea", () => ({
  ComposerArea: () => React.createElement("input", { "data-testid": "composer", defaultValue: "preserved draft" }),
}));
jest.mock("@/shared/data", () => ({
  ...jest.requireActual("@/shared/data"), getChat: jest.fn(), getAgent: jest.fn(), deriveChat: jest.fn(), submitFeedback: jest.fn(), setAccessToken: jest.fn(),
}));
jest.mock("@/shared/ui/useAuthenticatedResourceUrl", () => ({
  useAuthenticatedResourceUrl: () => ({ url: "", loading: false, error: "" }),
}));
jest.mock("@/features/surfaces/hooks/useOpenTarget", () => ({ useOpenTarget: () => jest.fn() }));
jest.mock("@/shared/icons/agent", () => ({ AgentIcon: () => React.createElement("span") }));
jest.mock("@/features/timeline/components/TimelineRow", () => ({
  TimelineRow: ({ node }: any) => React.createElement("div", null, node?.text),
  formatTimelineTime: () => ({ short: "", full: "" }),
}));
jest.mock("react-virtuoso", () => {
  const React = require("react");
  return { Virtuoso: React.forwardRef((props: any, ref: any) => {
    const scroller = React.useRef(null);
    React.useImperativeHandle(ref, () => ({ getState: (cb: any) => cb({ ranges: [], scrollTop: 0 }), scrollToIndex: () => {}, scrollBy: () => {} }));
    React.useLayoutEffect(() => { props.scrollerRef?.(scroller.current); }, [props.scrollerRef]);
    return React.createElement("div", { ref: scroller, id: props.id },
      props.data.map((item: any, index: number) => React.createElement("div", { key: item.key }, props.itemContent(index, item))));
  }) };
});

let context: any;
let navigate: (target: string) => void;
let currentLocation = "";
function Probe() {
  context = useAppContext();
  navigate = useNavigate();
  const location = useLocation();
  currentLocation = `${location.pathname}${location.search}`;
  return null;
}
function deferred() {
  let resolve!: (value: any) => void;
  const promise = new Promise<any>(r => { resolve = r; });
  return { promise, resolve };
}
function response(chatId: string) { return { data: { chatId, agentKey: "demo", events: [] } }; }
function artifactResponse(chatId: string, name: string) {
  return { data: { ...response(chatId).data, events: [{
    type: "artifact.publish", runId: `run-${chatId}`, timestamp: 1_776_474_697_581,
    artifactCount: 1, artifacts: [{ artifactId: name, type: "file", name,
      mimeType: "text/plain", sizeBytes: 100, url: `${chatId}/artifacts/${name}` }],
  }] } };
}

describe("whole conversation surface navigation", () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(async () => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    Object.defineProperty(window, "matchMedia", { configurable: true, value: () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }) });
    (globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
    getAgent.mockResolvedValue({ data: { key: "demo", name: "Demo", mode: "CODER" } });
    getChat.mockReset();
    getChat.mockImplementation(() => new Promise(() => {}));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(React.createElement(I18nProvider, null,
        React.createElement(RealtimeTransportProvider, { standaloneFactory: createTestTransport }, React.createElement(AppProvider, null,
        React.createElement(MemoryRouter, { initialEntries: ["/agent/demo"] },
          React.createElement(Probe),
          React.createElement(Routes, null, React.createElement(Route, { path: "/agent/:agentKey", element: React.createElement(AgentChatShell) })))))));
    });
    await act(async () => {
      context.dispatch({ type: "APPLY_CONVERSATION_REPLAY", snapshot: {
        ...context.state,
        chatId: "A",
        timelineOrder: ["old"],
        timelineNodes: new Map([["old", { id: "old", kind: "message", role: "user", text: "old timeline A", ts: 1 }]]),
        artifacts: [{ artifactId: "old-file", artifact: { name: "old-artifact-A.txt", sizeBytes: 100, url: "", type: "file" } }],
        plan: { planId: "old-plan", tasks: [{ taskId: "task-A", description: "old-task-A", status: "completed" }] },
      } });
      context.dispatch({ type: "SET_AGENTS", agents: [{ key: "demo", name: "Demo", mode: "CODER" }] });
      context.dispatch({ type: "SET_WORKER_SELECTION_KEY", workerKey: "agent:demo" });
      context.dispatch({ type: "BEGIN_CHAT_TRANSITION", transition: {
        seq: 1, sourceChatId: "", targetChatId: "A", phase: "ready", kind: "initial-load",
        displayMode: "blocking", focusComposerOnReady: false, error: "",
      } });
      context.dispatch({ type: "SET_PLAN_EXPANDED", expanded: true });
      navigate("/agent/demo?chatId=A");
    });
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });
  async function go(chatId: string) { await act(async () => navigate(`/agent/demo?chatId=${chatId}`)); }
  async function finishTransition() {
    await act(async () => jest.advanceTimersByTime(32)); // layout restoration frames
    await act(async () => jest.advanceTimersByTime(160)); // shared minimum hold
    await act(async () => jest.advanceTimersByTime(80)); // shared fade
  }

  async function completedRunDeriveButton(
    withActiveRun = false,
    engine = "native",
    mode?: string,
    chatName?: string,
  ) {
    // The mocked Composer skips owner hydration. Supply the Chat owner and its
    // separate detail just as /api/chat and /api/agent would in the real shell.
    await act(async () => {
      context.dispatch({ type: "SET_CHAT_AGENT_BY_ID", chatId: "A", agentKey: "demo" });
      if (chatName !== undefined) {
        context.dispatch({ type: "UPSERT_CHAT", chat: { chatId: "A", agentKey: "demo", chatName } });
      }
      context.dispatch({ type: "SET_CURRENT_AGENT", agent: {
        key: "demo", name: "Demo", engine, mode: mode ?? (engine === "acp" ? "" : "CODER"),
        meta: engine === "acp" ? { engineId: "any/engine" } : {},
      } });
    });
    await act(async () => context.dispatch({ type: "APPLY_CONVERSATION_REPLAY", snapshot: {
      ...context.state,
      currentChatActiveRun: withActiveRun ? { chatId: "A", runId: "run_2", agentKey: "demo" } : null,
      events: [
        { type: "request.query", runId: "run_1", timestamp: 1 },
        { type: "run.complete", runId: "run_1", timestamp: 3 },
        ...(withActiveRun ? [{ type: "request.query", runId: "run_2", timestamp: 4 }] : []),
      ],
      timelineOrder: withActiveRun ? ["query", "answer", "next-query"] : ["query", "answer"],
      timelineNodes: new Map([
        ["query", { id: "query", kind: "message", role: "user", text: "question", ts: 1 }],
        ["answer", { id: "answer", kind: "content", role: "assistant", text: "answer", ts: 2 }],
        ["next-query", { id: "next-query", kind: "message", role: "user", text: "next question", ts: 4, runId: "run_2" }],
      ]) } }));
    await finishTransition();
    const button = container.querySelector('[data-material-icon="fork_chat"]')?.closest("button");
    expect(button).not.toBeNull();
    return button!;
  }

  it("keeps an external engine transcript readable without forking the private session", async () => {
    const button = await completedRunDeriveButton(false, "acp");
    expect(container.textContent).toContain("answer");
    expect(button.disabled).toBe(true);
    await act(async () => button.click());
    expect(deriveChat).not.toHaveBeenCalled();
  });

  it("only follows a branch receipt for the selected external answer", async () => {
    const button = await completedRunDeriveButton(false, "acp", "", "项目讨论");
    expect(button.disabled).toBe(true);
    await act(async () => context.dispatch({ type: "SET_ENGINE_FORK", fork: {
      chatId: "A", agentKey: "demo", engineId: "any/engine", latestOnly: false, runIds: new Set(["run_1"]),
    } }));
    expect(button.disabled).toBe(false);
    const failed = jest.spyOn(message, "error").mockImplementation(() => undefined);
    jest.spyOn(message, "success").mockImplementation(() => undefined);
    deriveChat.mockResolvedValueOnce({ data: { sourceChatId: "A", sourceRunId: "wrong", chatId: "B" } });
    await act(async () => button.click());
    expect(failed).toHaveBeenCalledTimes(1);
    expect(getChat).not.toHaveBeenCalled();
    expect(context.state.chatId).toBe("A");
    deriveChat.mockResolvedValueOnce({ data: { sourceChatId: "A", sourceRunId: "run_1", chatId: "B" } });
    await act(async () => button.click());
    expect(deriveChat).toHaveBeenLastCalledWith({ sourceChatId: "A", sourceRunId: "run_1", chatName: "项目讨论(2)" });
    expect(getChat).toHaveBeenCalledWith("B", false);
  });

  it("disables forking inside a BOT chat", async () => {
    const button = await completedRunDeriveButton(false, "native", "BOT");
    expect(button.disabled).toBe(true);
    await act(async () => button.click());
    expect(deriveChat).not.toHaveBeenCalled();
  });

  it("derives from a historical run while a later run is active, names it (2), and switches route without bouncing back", async () => {
    const pending = deferred();
    deriveChat.mockReturnValue(pending.promise);
    const derivedLoad = deferred();
    const staleSourceLoad = deferred();
    getChat.mockImplementation((id: string) =>
      id === "B" ? derivedLoad.promise : staleSourceLoad.promise,
    );
    const success = jest.spyOn(message, "success").mockImplementation(() => undefined);
    const button = await completedRunDeriveButton(true, "native", "CODER", "方案讨论");
    expect(button.disabled).toBe(false);
    expect(container.querySelectorAll('[data-material-icon="fork_chat"]')).toHaveLength(1);
    const events = jest.spyOn(window, "dispatchEvent");

    await act(async () => button.click());
    expect(button.disabled).toBe(true);
    expect(button.classList.contains("is-loading")).toBe(true);
    expect(deriveChat).toHaveBeenCalledWith({
      sourceChatId: "A",
      sourceRunId: "run_1",
      chatName: "方案讨论(2)",
    });
    expect(success).not.toHaveBeenCalled();

    await act(async () => pending.resolve({ data: { chatId: "B", agentKey: "demo" } }));
    const relevantEvents = events.mock.calls
      .map(([event]) => event)
      .filter((event) => event.type === "agent:refresh-chats" || event.type === "agent:load-chat");
    expect(relevantEvents.map((event) => event.type)).toEqual(["agent:refresh-chats", "agent:load-chat"]);
    expect((relevantEvents[1] as CustomEvent).detail).toEqual({
      chatId: "B",
      agentKey: "demo",
      focusComposerOnComplete: true,
    });
    expect(currentLocation).toBe("/agent/demo?chatId=B");
    expect(getChat).toHaveBeenLastCalledWith("B", false);
    expect(success).toHaveBeenCalledTimes(1);
    expect(context.state.chatTransition.targetChatId).toBe("B");
    expect(context.state.chatTransition.phase).toBe("loading");

    await act(async () => derivedLoad.resolve(response("B")));
    await act(async () => staleSourceLoad.resolve(response("A")));
    await finishTransition();
    expect(currentLocation).toBe("/agent/demo?chatId=B");
    expect(context.state.chatId).toBe("B");
    expect(context.state.chatTransition.targetChatId).toBe("B");
    expect(context.state.chatTransition.phase).toBe("ready");
  });

  it.each(["request error", "missing chatId"])("clears button loading and permits retry after %s", async (failure) => {
    const pending = deferred();
    deriveChat.mockReturnValue(pending.promise.then(() => {
      if (failure === "request error") throw new Error("request failed");
      return { data: {} };
    }));
    const error = jest.spyOn(message, "error").mockImplementation(() => undefined);
    const button = await completedRunDeriveButton();
    await act(async () => button.click());
    expect(button.classList.contains("is-loading")).toBe(true);

    await act(async () => pending.resolve(undefined));
    expect(error).toHaveBeenCalledTimes(1);
    expect(button.disabled).toBe(false);
    expect(button.classList.contains("is-loading")).toBe(false);
    expect(context.state.chatId).toBe("A");
    expect(getChat).not.toHaveBeenCalled();

    deriveChat.mockReturnValue(new Promise(() => {}));
    await act(async () => button.click());
    expect(deriveChat).toHaveBeenCalledTimes(2);
    expect(button.classList.contains("is-loading")).toBe(true);
  });

  it("submits the feedback form reason as comment and supports clearing the downvote", async () => {
    const pending = deferred();
    submitFeedback.mockReturnValueOnce(pending.promise).mockResolvedValue({});
    jest.spyOn(message, "success").mockImplementation(() => undefined);
    await completedRunDeriveButton();
    const feedbackButton = () => container.querySelector('[data-material-icon="thumb_down"]')!.closest("button")!;
    await act(async () => feedbackButton().click());
    const textarea = document.querySelector<HTMLTextAreaElement>('textarea[id="reason"]');
    expect(textarea).not.toBeNull();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, "  回答缺少依据  ");
      textarea!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => textarea!.closest("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));

    expect(submitFeedback).toHaveBeenCalledWith({ chatId: "A", runId: "run_1", type: "thumbs_down", comment: "回答缺少依据" });
    expect(context.state.downvotedRunKeys.has("run_1")).toBe(true);
    expect(feedbackButton().classList.contains("is-downvoted")).toBe(true);

    await act(async () => pending.resolve({}));
    await act(async () => feedbackButton().click());
    expect(submitFeedback).toHaveBeenLastCalledWith({ chatId: "A", runId: "run_1", type: "clear" });
    expect(context.state.downvotedRunKeys.has("run_1")).toBe(false);
  });
  function expectMasked() {
    expect(container.querySelector(".conversation-transition-overlay")).not.toBeNull();
    expect(container.querySelector('[data-conversation-skeleton="artifacts"]')).toBeNull();
    expect(container.querySelector('[data-conversation-skeleton="plan-tasks"]')).not.toBeNull();
    expect(container.querySelector(".floating-artifact")).toBeNull();
    expect(container.querySelector(".floating-plan")).toBeNull();
    expect(container.querySelector('[data-conversation-content="timeline"]')?.getAttribute("aria-hidden")).toBe("true");
    expect((container.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(true);
    expect(container.querySelector("#api-status")).toBeNull();
  }
  it("masks all old regions immediately, then releases them together after replay and hold/fade", async () => {
    expect(container.textContent).toContain("old-artifact-A.txt");
    expect(container.querySelector(".floating-plan")).not.toBeNull();
    const load = deferred(); getChat.mockReturnValueOnce(load.promise);
    await go("B");
    expectMasked();
    expect(context.state.chatTransition.targetChatId).toBe("B");
    await act(async () => load.resolve(response("B")));
    expect(context.state.chatId).toBe("B");
    expectMasked();
    await finishTransition();
    expect(container.querySelector(".conversation-transition-overlay")).toBeNull();
    expect(container.querySelector("[data-conversation-skeleton]")).toBeNull();
    expect(container.textContent).not.toContain("old-artifact-A.txt");
    expect(context.state.plan).toBeNull();
    expect(context.state.taskItemsById.size).toBe(0);
    expect((container.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(false);
  });
  it("applies history that arrives after 20 seconds without retrying", async () => {
    const load = deferred();
    getChat.mockReturnValueOnce(load.promise);
    await go("B");
    await act(async () => jest.advanceTimersByTime(20_000));
    expect(context.state.chatTransition.phase).toBe("loading");
    await act(async () => load.resolve(response("B")));
    await finishTransition();
    expect(context.state.chatTransition.phase).toBe("ready");
    expect(getChat).toHaveBeenCalledTimes(1);
  });
  it("times out at 30 seconds, ignores late results, and retries the same target with a fresh seq", async () => {
    const first = deferred(); getChat.mockReturnValueOnce(first.promise);
    await go("B");
    const seq = context.state.chatTransition.seq;
    await act(async () => jest.advanceTimersByTime(29_999));
    expect(context.state.chatTransition.phase).toBe("loading");
    await act(async () => jest.advanceTimersByTime(1));
    expect(context.state.chatTransition.phase).toBe("error");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("30");
    // Loading selects B immediately; a late response must not apply its content.
    expect(context.state.chatId).toBe("B");
    const timedOutState = context.state;
    await act(async () => first.resolve(artifactResponse("B", "late-artifact.txt")));
    expect(context.state).toBe(timedOutState);
    expect(context.state.artifacts).toEqual([]);
    expect(context.state.chatTransition.phase).toBe("error");
    getChat.mockResolvedValueOnce(response("B"));
    await act(async () => (container.querySelector('.conversation-transition-overlay button') as HTMLButtonElement).click());
    expect(context.state.chatTransition.seq).toBeGreaterThan(seq);
    expect(getChat).toHaveBeenLastCalledWith("B", false);
    expect(context.state.chatId).toBe("B");
    await finishTransition();
    expect(container.querySelector(".conversation-transition-overlay")).toBeNull();
  });
  it("discards B when A → B → C completes out of order", async () => {
    const b = deferred(), c = deferred();
    getChat.mockReturnValueOnce(b.promise).mockReturnValueOnce(c.promise);
    await go("B"); await go("C");
    await act(async () => c.resolve(response("C")));
    await act(async () => b.resolve(response("B")));
    expect(context.state.chatId).toBe("C");
    await finishTransition();
    expect(container.querySelector(".conversation-transition-overlay")).toBeNull();
  });
  it("loads persisted history while route Agent metadata is unavailable", async () => {
    getAgent.mockImplementation(() => new Promise(() => {}));
    getChat.mockResolvedValueOnce({ data: { ...response("B").data, agentKey: "deleted", events: [
      { type: "content.delta", messageId: "answer", delta: "preserved historical answer", timestamp: 1_776_474_697_581 },
    ] } });
    await act(async () => navigate("/agent/missing?chatId=B"));
    expect(getChat).toHaveBeenCalledWith("B", false);
    expect(context.state.chatId).toBe("B");
    expect(context.state.chatAgentById.get("B")).toBe("deleted");
    expect(context.state.agents.some((agent: any) => agent.key === "deleted")).toBe(false);
    await finishTransition();
    await act(async () => jest.advanceTimersByTime(CHAT_PREPARATION_TIMEOUT_MS));
    expect(context.state.chatTransition?.phase).not.toBe("error");
    expect(container.querySelector(".conversation-transition-overlay")).toBeNull();
  });
  it.each([401, 403, 404, 409])("keeps Chat error %s separate from Agent availability", async (status) => {
    const { ApiError } = require("@/shared/data");
    getChat.mockRejectedValue(new ApiError(`history failure ${status}`, { status }));
    await go("B");
    for (const delay of [180, 420, 800]) await act(async () => jest.advanceTimersByTime(delay));
    expect(context.state.chatTransition.phase).toBe("error");
    expect(context.state.chatTransition.error).toContain(`history failure ${status}`);
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
  });
  describe("Desktop New Chat", () => {
    let previousConfig: typeof globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__;
    beforeEach(() => {
      previousConfig = globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__;
      globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { ...previousConfig, DESKTOP_APP: true };
    });
    afterEach(() => { globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = previousConfig; });

    it.each([50, 3_000])("keeps the new chat layout while agent details take %i ms", async (latency) => {
      const pending = deferred();
      getAgent.mockReturnValue(pending.promise);
      await act(async () => navigate("/agent/next?newChat=1788739200000"));
      const skeleton = container.querySelector('main.timeline-empty-layout[aria-busy="true"]');
      expect(skeleton).not.toBeNull();
      await act(async () => jest.advanceTimersByTime(latency));
      expect(container.contains(skeleton)).toBe(true);
      expect(container.querySelector(".agent-route-loading-page")).toBeNull();
      expect(container.textContent).not.toContain("old timeline A");
      expect(container.querySelector('[data-testid="composer"]')).toBeNull();

      await act(async () => pending.resolve({ data: { key: "next", name: "Next", mode: "CODER" } }));
      expect(context.state.workerSelectionKey).toBe("agent:next");
      expect(container.contains(skeleton)).toBe(false);
      expect(container.querySelector('[data-testid="composer"]')).not.toBeNull();
    });

    it("recovers a late worker selection without restarting the new chat", async () => {
      await act(async () => navigate("/agent/demo?newChat=1788739200000"));
      const events = jest.spyOn(window, "dispatchEvent");
      await act(async () => context.dispatch({ type: "SET_WORKER_SELECTION_KEY", workerKey: "agent:other" }));
      expect(context.state.workerSelectionKey).toBe("agent:demo");
      expect(container.querySelector('[data-testid="composer"]')).not.toBeNull();
      expect(events.mock.calls.map(([event]) => event.type)).not.toContain("agent:start-new-conversation");
    });

    it("replaces the skeleton with the retry action when the request times out", async () => {
      getAgent.mockReturnValueOnce(deferred().promise);
      await act(async () => navigate("/agent/next?newChat=1788739200000"));
      await act(async () => jest.advanceTimersByTime(15_000));
      const retry = container.querySelector<HTMLButtonElement>("main button");
      expect(retry).not.toBeNull();
      getAgent.mockResolvedValue({ data: { key: "next", name: "Next", mode: "CODER" } });
      await act(async () => retry!.click());
      expect(context.state.workerSelectionKey).toBe("agent:next");
      expect(container.querySelector('[data-testid="composer"]')).not.toBeNull();
    });
  });
  it("does not treat a stale promotion marker as proof of a loaded conversation", async () => {
    await act(async () => navigate("/agent/demo?newChat=1788739200000"));
    getChat.mockResolvedValueOnce(response("B"));
    await act(async () => window.dispatchEvent(new CustomEvent("agent:new-chat-created", { detail: { chatId: "B", agentKey: "demo" } })));
    expect(getChat).toHaveBeenCalledTimes(1);
    expect(getChat).toHaveBeenCalledWith("B", false);
    expect(context.state.chatId).toBe("B");
  });
  it("promotes a coherent original live query without history replay", async () => {
    await act(async () => navigate("/agent/demo?newChat=1788739200001"));
    await act(async () => {
      context.querySessionsRef.current.set("live", { requestId: "live", chatId: "B", runId: "run-B", streaming: true, observationSource: "query", agentKey: "demo" });
      context.activeQuerySessionRequestIdRef.current = "live";
      context.dispatch({ type: "APPLY_CONVERSATION_REPLAY", snapshot: { ...context.state, chatId: "B" } });
      context.dispatch({ type: "SET_REQUEST_ID", requestId: "live" });
      context.dispatch({ type: "SET_STREAMING", streaming: true });
      window.dispatchEvent(new CustomEvent("agent:new-chat-created", { detail: { chatId: "B", agentKey: "demo" } }));
    });
    expect(getChat).not.toHaveBeenCalled();
    expect(container.querySelector(".conversation-transition-overlay")).toBeNull();
  });
  it("coalesces repeated history requests and does not reset the deadline", async () => {
    await go("B");
    const transition = context.state.chatTransition;
    await act(async () => {
      window.dispatchEvent(new CustomEvent("agent:load-chat", { detail: { chatId: "B" } }));
      window.dispatchEvent(new CustomEvent("agent:load-chat", { detail: { chatId: "B" } }));
    });
    expect(getChat).toHaveBeenCalledTimes(1);
    expect(context.state.chatTransition.seq).toBe(transition.seq);
    expect(context.state.chatTransition.deadlineAt).toBe(transition.deadlineAt);
  });
  it("settles a hung caller at the deadline without waiting for the transport", async () => {
    await go("B");
    let settled = false;
    void mockConversationActions.loadChat("B").then(() => { settled = true; });
    await act(async () => jest.advanceTimersByTime(CHAT_PREPARATION_TIMEOUT_MS));
    expect(settled).toBe(true);
    expect(context.state.chatTransition.phase).toBe("error");
  });
  it("ignores an old attempt arriving after the retry has committed", async () => {
    const old = deferred(); getChat.mockReturnValueOnce(old.promise);
    await go("B");
    await act(async () => jest.advanceTimersByTime(CHAT_PREPARATION_TIMEOUT_MS));
    getChat.mockResolvedValueOnce(response("B"));
    await act(async () => (container.querySelector('.conversation-transition-overlay button') as HTMLButtonElement).click());
    await finishTransition();
    const seq = context.state.chatTransition.seq;
    await act(async () => old.resolve(artifactResponse("B", "stale-attempt.txt")));
    expect(context.state.chatTransition.seq).toBe(seq);
    expect(context.state.chatTransition.phase).toBe("ready");
    expect(context.state.artifacts).toEqual([]);
  });
  it("does not allow an attach observer to skip the target history", async () => {
    context.querySessionsRef.current.set("attached", { requestId: "attached", chatId: "B", runId: "run-B", streaming: true, observationSource: "attach", agentKey: "demo", bufferedEvents: [], bufferedDebugLines: [] });
    context.activeQuerySessionRequestIdRef.current = "attached";
    getChat.mockResolvedValueOnce(response("B"));
    await go("B");
    expect(getChat).toHaveBeenCalledWith("B", false);
    expect(context.state.chatId).toBe("B");
  });
  it("keeps all regions masked through restoration when the target has an active run", async () => {
    const load = deferred(); getChat.mockReturnValueOnce(load.promise);
    await go("B");
    await act(async () => load.resolve({ data: { ...response("B").data, activeRun: { runId: "run-B", agentKey: "demo" } } }));
    expectMasked();
    expect(context.state.chatTransition.displayMode).toBe("blocking");
    await finishTransition();
    expect(container.querySelector(".conversation-transition-overlay")).toBeNull();
  });
  it("keeps same-chat refresh unmasked while resetting and replacing its content", async () => {
    const refresh = deferred();
    getChat.mockReturnValueOnce(refresh.promise);
    await act(async () => context.dispatch({ type: "SET_CURRENT_CHAT_ACTIVE_RUN", activeRun: { chatId: "A", runId: "run-A" } }));
    await act(async () => { void mockConversationActions.loadChat("A", { forceReload: true }); });
    expect(context.state.chatTransition.displayMode).toBe("background");
    expect(container.querySelector(".conversation-transition-overlay")).toBeNull();
    expect(context.state.chatId).toBe("A");
    expect(context.state.artifacts).toEqual([]);
    expect(container.textContent).not.toContain("old-artifact-A.txt");
    expect((container.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(false);
    await act(async () => refresh.resolve(artifactResponse("A", "fresh-artifact-A.txt")));
    expect(context.state.chatTransition.displayMode).toBe("background");
    expect(container.querySelector(".conversation-transition-overlay")).toBeNull();
    expect(context.state.artifacts).toHaveLength(1);
    expect(container.textContent).toContain("fresh-artifact-A.txt");
  });
});
