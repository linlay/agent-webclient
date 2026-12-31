/** @jest-environment jsdom */

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createInitialState } from "@/app/state/state";
import type { AppState } from "@/app/state/AppContext";
import type { ChatTransition } from "@/features/conversation/lib/conversationState";
import type { TimelineNode } from "@/features/timeline/lib/timelineState";
import {
  clearConversationScrollBookmarks,
  getConversationScrollBookmark,
  setConversationScrollBookmark,
} from "@/features/timeline/lib/conversationScrollBookmark";
import {
  AIRequestEventTypeEnum,
  AIRunEventTypeEnum,
} from "@/shared/contracts/agentEvents";
import { SELECTED_TEXT_TARGET_REVEAL_EVENT } from "@/shared/data/desktop/selectedTextLocate";
import { ConnectedConversationStage } from "@/features/timeline/components/ConnectedConversationStage";
import { useTimelineInteraction, type TimelineInteractionValue } from "./TimelineInteractionContext";
import * as bookmarks from "../lib/conversationScrollBookmark";
import { LOCAL_LAYOUT_TOGGLE_EVENT } from "@/shared/utils/localLayoutToggle";
import {
  TimelineTextSearchProvider,
  useTimelineTextSearch,
  type TimelineTextSearchContextValue,
} from "@/features/timeline/components/TimelineTextSearchProvider";
import { waitForCurrentThenHighlightAll } from "@/features/timeline/lib/timelineTextSearchDom";

// 高亮会在 React 托管的文本节点上插 mark，用例只关心「谁在滚动」，
// 这里整体替身掉 DOM 操作，避免污染和解基线。
jest.mock("@/features/timeline/lib/timelineTextSearchDom", () => ({
  clearHighlights: jest.fn(),
  highlightAllRendered: jest.fn(),
  waitForCurrentThenHighlightAll: jest.fn(),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

let mockState: AppState;
let mockStateRef: { current: AppState };
let mockAppContext: any;
let mockVirtuosoProps: any;
let mockMainChatRuntime: any;
let mockInteraction: TimelineInteractionValue;
const mockTransport = { steer: jest.fn() };
jest.mock("@/features/transport/hooks/useRealtimeTransport", () => ({
  useRunTransport: () => mockTransport,
}));

const mockDispatch = jest.fn();
const mockScrollToIndex = jest.fn();
const mockScrollBy = jest.fn();

jest.mock("@/app/state/AppContext", () => ({
  useAppState: () => mockState,
  useAppDispatch: () => mockDispatch,
  useOptionalAppContext: () => mockAppContext,
}));

jest.mock("@/features/workers/lib/currentWorker", () => ({
  resolveCurrentWorkerSummary: () => null,
}));

jest.mock("@/features/runs/lib/runRuntimeState", () => ({
  resolveMainChatRuntime: () => mockMainChatRuntime,
  isMainChatRuntimeObservedByLiveQuery: (runtime: any, targetChatId: string) => {
    const session = runtime?.session;
    return Boolean(
      (!runtime?.chatId || runtime.chatId === targetChatId) &&
        session?.streaming &&
        session.observationSource !== "attach" &&
        session.chatId === targetChatId,
    );
  },
}));

jest.mock("@/features/timeline/components/TimelineRow", () => ({
  TimelineRow: (props: { node?: { id?: string; text?: string } }) =>
    React.createElement(
      "div",
      { "data-testid": "timeline-row", "data-node-id": props.node?.id },
      props.node?.text,
      // 行内展开控件：舞台靠 aria-expanded 识别“原地长高”的点击。
      React.createElement(
        "button",
        { type: "button", "data-testid": "inline-expand", "aria-expanded": false },
        "+",
      ),
    ),
  TimelineActivityRow: (props: { text?: string }) =>
    React.createElement("div", { "data-testid": "timeline-activity-row" }, props.text),
  formatTimelineTime: () => ({ short: "", full: "" }),
}));

jest.mock("@/features/timeline/components/RunTerminalNotice", () => ({
  RunTerminalNotice: () => null,
}));

jest.mock("@/shared/icons/agent", () => ({
  AgentIcon: () => React.createElement("span"),
}));

jest.mock("@/shared/ui/MaterialIcon", () => ({
  MaterialIcon: (props: { name?: string }) =>
    React.createElement("span", { "data-icon": props.name }),
}));

jest.mock("@/shared/ui/UiButton", () => ({
  UiButton: ({ children, iconOnly: _iconOnly, ...props }: any) =>
    React.createElement("button", props, children),
}));

jest.mock("@/shared/components/logo-loading", () => ({
  LogoLoading: () => React.createElement("span"),
}));

jest.mock("@/shared/i18n", () => {
  const t = (key: string) => key;
  return { useI18n: () => ({ t }) };
});

jest.mock("antd", () => {
  const React = require("react");
  const passthrough = ({ children, ...props }: any) =>
    React.createElement("div", props, children);
  // 折叠面板：把 activeKey 摊到 DOM 上，用例才能断言面板到底展开了没有；
  // header 可点击，展开体只在 activeKey 命中时挂载（对齐 antd destroyOnHidden）。
  const collapse = ({ children, activeKey, onChange, items, ...props }: any) => {
    const activeKeys: string[] = activeKey || [];
    return React.createElement(
      "div",
      { ...props, "data-active-keys": JSON.stringify(activeKeys) },
      children,
      ...(items || []).map((item: any) =>
        React.createElement(
          "div",
          { key: item.key, "data-collapse-item": item.key },
          React.createElement(
            "button",
            {
              type: "button",
              "data-collapse-header": item.key,
              onClick: () =>
                onChange?.(
                  activeKeys.includes(item.key)
                    ? activeKeys.filter((key) => key !== item.key)
                    : [...activeKeys, item.key],
                ),
            },
            item.label,
          ),
          activeKeys.includes(item.key)
            ? React.createElement(
                "div",
                { "data-collapse-body": item.key },
                item.children,
              )
            : null,
        ),
      ),
    );
  };
  const Form = Object.assign(passthrough, { Item: passthrough });
  const Input = Object.assign(
    (props: any) => React.createElement("input", props),
    { TextArea: (props: any) => React.createElement("textarea", props) },
  );
  return {
    Button: ({ children, ...props }: any) =>
      React.createElement("button", props, children),
    Collapse: collapse,
    Dropdown: passthrough,
    Flex: passthrough,
    Form,
    Input,
    Popover: passthrough,
    Tooltip: passthrough,
    message: { error: jest.fn(), success: jest.fn() },
  };
});

jest.mock("react-virtuoso", () => {
  const React = require("react");
  const Virtuoso = React.forwardRef((props: any, ref: any) => {
    mockVirtuosoProps = props;
    mockInteraction = useTimelineInteraction()!;
    const scrollerRef = React.useRef(null);
    React.useImperativeHandle(ref, () => ({
      getState: (callback: (snapshot: unknown) => void) =>
        callback({ ranges: [], scrollTop: 0 }),
      scrollBy: mockScrollBy,
      scrollToIndex: mockScrollToIndex,
    }));
    React.useLayoutEffect(() => {
      props.scrollerRef?.(scrollerRef.current);
      return () => props.scrollerRef?.(null);
    }, [props.scrollerRef]);
    const Item = props.components?.Item || "div";
    const Footer = props.components?.Footer;
    return React.createElement(
      "div",
      { ref: scrollerRef, className: props.className, id: props.id },
      ...(props.data || []).map((item: unknown, index: number) =>
        React.createElement(
          Item,
          {
            key: props.computeItemKey?.(index, item) ?? index,
            item,
            "data-index": index,
            "data-item-index": index,
            "data-known-size": 0,
            style: {},
          },
          props.itemContent(index, item),
        ),
      ),
      Footer ? React.createElement(Footer, { key: "footer" }) : null,
    );
  });
  return { Virtuoso };
});

function createTransition(
  phase: ChatTransition["phase"],
  overrides: Partial<ChatTransition> = {},
): ChatTransition {
  return {
    seq: 1,
    sourceChatId: "chat-source",
    targetChatId: "chat-target",
    phase,
    kind: "history-switch",
    displayMode: "blocking",
    focusComposerOnReady: false,
    error: "",
    ...overrides,
  };
}

function createChatState(
  transition: ChatTransition | null = null,
): AppState {
  const node: TimelineNode = {
    id: "query-1",
    kind: "message",
    role: "user",
    text: "hello",
    ts: 1,
  };
  return {
    ...createInitialState(),
    chatId: "chat-target",
    timelineNodes: new Map([[node.id, node]]),
    timelineOrder: [node.id],
    chatLoadSeq: transition?.seq || 0,
    chatTransition: transition,
  };
}

/** 一个已结束、且正文不止一条节点的运行：时间线会把它折进折叠面板。 */
function createCompletedRunState(): AppState {
  const queryAt = 1_700_000_000_000;
  const nodes: TimelineNode[] = [
    { id: "user_1", kind: "message", role: "user", text: "hi", ts: queryAt },
    {
      id: "content_1",
      kind: "content",
      role: "assistant",
      text: "answer",
      ts: queryAt + 1_000,
    },
    {
      id: "content_2",
      kind: "content",
      role: "assistant",
      text: "more",
      ts: queryAt + 2_000,
    },
  ];
  return {
    ...createInitialState(),
    chatId: "chat-target",
    events: [
      { type: AIRequestEventTypeEnum.Query, timestamp: queryAt },
      {
        type: AIRunEventTypeEnum.Complete,
        timestamp: queryAt + 61_000,
        runId: "run_1",
      },
    ],
    timelineNodes: new Map(nodes.map((node) => [node.id, node])),
    timelineOrder: nodes.map((node) => node.id),
  };
}

/** 一串用户消息：每条都是一个可搜索节点，便于断言命中落点。 */
function createTextSearchState(texts: string[]): AppState {
  const nodes: TimelineNode[] = texts.map((text, index) => ({
    id: `u${index + 1}`,
    kind: "message",
    role: "user",
    text,
    ts: 1_700_000_000_000 + index,
  }));
  return {
    ...createInitialState(),
    chatId: "chat-target",
    timelineNodes: new Map(nodes.map((node) => [node.id, node])),
    timelineOrder: nodes.map((node) => node.id),
  };
}

let textSearchHandle: TimelineTextSearchContextValue | null = null;

const TextSearchHarness: React.FC = () => {
  textSearchHandle = useTimelineTextSearch();
  return React.createElement(ConnectedConversationStage, {
    surfaceMode: "main",
    onFeedback: async () => undefined,
    deriveChatAction: { isDisabled: () => false, execute: async () => undefined },
    expectedChatId: "chat-target",
  });
};

describe("ConversationStage scroll restoration", () => {
  let container: HTMLDivElement;
  let root: Root;
  let rafId = 0;
  let autoFlushAnimationFrames = true;
  const animationFrameCallbacks = new Map<number, FrameRequestCallback>();
  let reducedMotion = false;

  beforeEach(() => {
    jest.useFakeTimers();
    clearConversationScrollBookmarks();
    mockDispatch.mockReset();
    mockScrollToIndex.mockReset();
    mockScrollBy.mockReset();
    mockVirtuosoProps = null;
    mockMainChatRuntime = {
      chatId: "chat-target",
      session: null,
      running: false,
    };
    mockState = createChatState();
    mockStateRef = { current: mockState };
    mockAppContext = {
      stateRef: mockStateRef,
      querySessionsRef: { current: new Map() },
      chatQuerySessionIndexRef: { current: new Map() },
      activeQuerySessionRequestIdRef: { current: "" },
      conversationViewportRef: { current: null },
    };
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    autoFlushAnimationFrames = true;
    animationFrameCallbacks.clear();
    Object.defineProperty(window, "requestAnimationFrame", {
      configurable: true,
      value: (callback: FrameRequestCallback) => {
        const id = ++rafId;
        if (autoFlushAnimationFrames) {
          callback(0);
        } else {
          animationFrameCallbacks.set(id, callback);
        }
        return id;
      },
    });
    Object.defineProperty(window, "cancelAnimationFrame", {
      configurable: true,
      value: jest.fn((id: number) => animationFrameCallbacks.delete(id)),
    });
    reducedMotion = false;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: jest.fn(() => ({
        matches: reducedMotion,
        media: "(prefers-reduced-motion: reduce)",
        onchange: null,
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        addListener: jest.fn(),
        removeListener: jest.fn(),
        dispatchEvent: jest.fn(),
      })),
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    expect(jest.getTimerCount()).toBe(0);
    jest.useRealTimers();
    container.remove();
  });

  function renderStage(expectedChatId = "chat-target") {
    act(() => {
      root.render(
        React.createElement(ConnectedConversationStage, {
          surfaceMode: "main",
          onFeedback: async () => undefined,
          deriveChatAction: { isDisabled: () => false, execute: async () => undefined },
          expectedChatId,
        }),
      );
    });
  }

  function flushAnimationFrame() {
    const next = animationFrameCallbacks.entries().next().value as
      | [number, FrameRequestCallback]
      | undefined;
    if (!next) return;
    const [id, callback] = next;
    animationFrameCallbacks.delete(id);
    callback(0);
  }

  function scrollerElement(): HTMLElement {
    const scroller = container.querySelector<HTMLElement>("#messages");
    if (!scroller) throw new Error("conversation scroller missing");
    return scroller;
  }

  /** 让 scroller 像真实布局一样可滚动，便于区分“贴底”和“上滚”。 */
  function setScrollerMetrics(scrollHeight: number, clientHeight: number) {
    const scroller = scrollerElement();
    Object.defineProperties(scroller, {
      scrollHeight: { configurable: true, get: () => scrollHeight },
      clientHeight: { configurable: true, get: () => clientHeight },
    });
    return scroller;
  }

  function userScrollTo(scrollTop: number) {
    const scroller = scrollerElement();
    scroller.scrollTop = scrollTop;
    act(() => {
      scroller.dispatchEvent(new Event("scroll"));
    });
  }

  function userTouch(
    type: "touchstart" | "touchmove" | "touchend" | "touchcancel",
    clientY = 0,
  ) {
    const scroller = scrollerElement();
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "touches", {
      value:
        type === "touchend" || type === "touchcancel"
          ? []
          : [{ clientY }],
    });
    act(() => {
      scroller.dispatchEvent(event);
    });
  }

  function userWheel(deltaY: number) {
    const scroller = scrollerElement();
    const event = new Event("wheel", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "deltaY", { value: deltaY });
    act(() => {
      scroller.dispatchEvent(event);
    });
  }

  function seedCompatibleBookmark(
    overrides: Partial<NonNullable<ReturnType<typeof getConversationScrollBookmark>>>,
  ) {
    renderStage();
    act(() => mockVirtuosoProps.atBottomStateChange(false));
    act(() => root.unmount());
    const captured = getConversationScrollBookmark({
      surfaceMode: "main",
      chatId: "chat-target",
    });
    expect(captured).not.toBeNull();
    setConversationScrollBookmark(
      { surfaceMode: "main", chatId: "chat-target" },
      { ...captured!, ...overrides },
    );
    root = createRoot(container);
    mockDispatch.mockReset();
    mockScrollToIndex.mockReset();
    mockScrollBy.mockReset();
  }

  it("keeps actions current across deltas and refuses stale actions from a different chat", async () => {
    const node: TimelineNode = { id: "thought", kind: "thinking", ts: 1, runId: "run", text: "first" };
    mockState = { ...mockState, timelineNodes: new Map([[node.id, node]]), timelineOrder: [node.id],
      chatAgentById: new Map([[mockState.chatId, "owner"]]) };
    mockMainChatRuntime = { running: true, hasActiveRun: true, streaming: true, runId: "run" };
    renderStage();
    const interaction = mockInteraction;
    const latest = { ...node, text: "updated" };
    const timer = window.setTimeout(jest.fn(), 1000);
    mockState = { ...mockState, planningMode: true,
      timelineNodes: new Map([[node.id, latest]]),
      events: [{ type: AIRunEventTypeEnum.Start, runId: "run", timestamp: 1 }],
      reasoningNodeById: new Map([["reason", node.id]]),
      reasoningCollapseTimers: new Map([["reason", timer]]) };
    mockMainChatRuntime = { ...mockMainChatRuntime };
    renderStage();
    expect(mockInteraction).toBe(interaction);
    act(() => interaction.setExpanded!(node.id, true));
    expect(mockDispatch).toHaveBeenCalledWith({ type: "CLEAR_REASONING_COLLAPSE_TIMER", reasoningId: "reason" });
    expect(mockDispatch).toHaveBeenCalledWith({ type: "SET_TIMELINE_NODE", id: node.id, node: { ...latest, expanded: true } });
    mockTransport.steer.mockResolvedValueOnce({ data: { accepted: true } });
    await expect(interaction.continueWait!("run")).resolves.toBe(true);
    expect(mockTransport.steer).toHaveBeenCalledWith(expect.objectContaining({
      chatId: "chat-target", owner: { kind: "agent", agentKey: "owner" },
      runId: "run", planningMode: true, message: "", references: [],
    }));
    mockState = { ...mockState, chatId: "another" };
    renderStage("another");
    expect(mockInteraction.surfaceContext?.chatId).toBe("another");
    mockDispatch.mockClear();
    act(() => interaction.setExpanded!(node.id, false));
    expect(mockDispatch).not.toHaveBeenCalled();
    await expect(interaction.continueWait!("run")).resolves.toBe(false);
    expect(mockTransport.steer).toHaveBeenCalledTimes(1);
  });

  it("updates image runtime on recovery, first terminal, replay replacement and removal", () => {
    const node: TimelineNode = { id: "image", kind: "tool", ts: 1, runId: "r" };
    mockMainChatRuntime = { running: true, runId: "r", hasActiveRun: true, streaming: false };
    renderStage();
    const status = () => mockInteraction.getRunStatus!(node);
    expect(status()).toMatchObject({ active: true, recovering: true });
    mockMainChatRuntime = { ...mockMainChatRuntime, streaming: true };
    renderStage();
    expect(status()).toMatchObject({ active: true, recovering: false });
    mockMainChatRuntime = { ...mockMainChatRuntime, runId: "other" };
    mockState = { ...mockState, events: [
      { type: AIRunEventTypeEnum.Cancel, runId: "r", timestamp: 2 },
      { type: AIRunEventTypeEnum.Complete, runId: "r", timestamp: 3 },
    ] };
    renderStage();
    expect(status()).toMatchObject({ active: false, terminal: "run.cancel" });
    mockState = { ...mockState, events: [{ type: AIRunEventTypeEnum.Error, runId: "r", timestamp: 2 }] };
    renderStage();
    expect(status().terminal).toBe("run.error");
    mockState = { ...mockState, events: [] };
    renderStage();
    expect(status().terminal).toBeUndefined();
    const interaction = mockInteraction;
    mockState = { ...mockState, themeMode: mockState.themeMode === "light" ? "dark" : "light" };
    renderStage();
    expect(mockInteraction).not.toBe(interaction);
  });

  it("defers full signatures but checks equal-length edits, layout and chat before restoring a snapshot", () => {
    const signature = jest.spyOn(bookmarks, "createConversationDataSignature");
    try {
      const update = (text: string) => {
        const node = { ...mockState.timelineNodes.get("query-1")!, text };
        mockState = { ...mockState, timelineNodes: new Map([[node.id, node]]) };
        renderStage();
      };
      update("first");
      update("second");
      expect(signature).not.toHaveBeenCalled();
      mockAppContext.conversationViewportRef.current.captureCurrent();
      expect(signature).toHaveBeenCalledTimes(1);
      update("longer text");
      expect(mockVirtuosoProps.restoreStateFrom).toBeUndefined();
      expect(signature).toHaveBeenCalledTimes(1);
      update("edited");
      expect(mockVirtuosoProps.restoreStateFrom).toBeUndefined();
      expect(signature).toHaveBeenCalledTimes(2);
      update("second");
      expect(mockVirtuosoProps.restoreStateFrom).toEqual({ ranges: [], scrollTop: 0 });
      mockAppContext.conversationViewportRef.current.captureCurrent();
      expect(signature).toHaveBeenCalledTimes(3);
      const themeMode = mockState.themeMode;
      mockState = { ...mockState, themeMode: themeMode === "light" ? "dark" : "light" };
      renderStage();
      expect(mockVirtuosoProps.restoreStateFrom).toBeUndefined();
      mockState = { ...mockState, themeMode, chatId: "another" };
      renderStage("another");
      expect(mockVirtuosoProps.restoreStateFrom).toBeUndefined();
    } finally { signature.mockRestore(); }
  });

  it("invalidates a saved snapshot on process expansion even when all text stays unchanged", () => {
    mockState = createCompletedRunState();
    renderStage();
    mockAppContext.conversationViewportRef.current.captureCurrent();
    mockState = createCompletedRunState();
    renderStage();
    expect(mockVirtuosoProps.restoreStateFrom).toEqual({ ranges: [], scrollTop: 0 });
    const header = container.querySelector<HTMLButtonElement>('[data-collapse-header="run-entries"]')!;
    act(() => header.click());
    expect(container.textContent).toContain("answer");
    expect(mockVirtuosoProps.restoreStateFrom).toBeUndefined();
    mockAppContext.conversationViewportRef.current.captureCurrent();
    act(() => header.click());
    expect(mockVirtuosoProps.restoreStateFrom).toBeUndefined();
  });

  it("marks the focusable Main Chat message scroller for workspace arrow keys", () => {
    renderStage();

    expect(mockVirtuosoProps.id).toBe("messages");
    expect(
      mockVirtuosoProps["data-desktop-workspace-arrow-keys"],
    ).toBe("allow");
  });

  it("shows the running indicator only when scrolled away from live output", () => {
    mockState = { ...createChatState(), streaming: true };
    mockStateRef.current = mockState;
    renderStage();

    // 贴底时即使还在运行也不展示。
    expect(
      container.querySelector(".conversation-stage-scroll-to-bottom"),
    ).toBeNull();

    // 用户主动上滚：按钮立即出现，不等生长防抖。
    setScrollerMetrics(2_200, 600);
    userScrollTo(1_600);
    userScrollTo(900);
    act(() => mockVirtuosoProps.atBottomStateChange(false));

    const button = container.querySelector(
      ".conversation-stage-scroll-to-bottom",
    );
    expect(button).not.toBeNull();
    // 运行中展示 DotLoading，不画静态向下箭头。
    expect(button?.querySelector('[aria-label="leftSidebar.loading"]')).not.toBeNull();
    expect(button?.querySelector('[data-icon="arrow_downward"]')).toBeNull();
  });

  it("does not flash the scroll-to-bottom control while content growth is pinned", () => {
    mockState = { ...createChatState(), streaming: true };
    mockStateRef.current = mockState;
    renderStage();

    // 内容长高：Virtuoso 先报 atBottom=false，下一帧贴底又会回到 true。
    act(() => mockVirtuosoProps.atBottomStateChange(false));
    expect(
      container.querySelector(".conversation-stage-scroll-to-bottom"),
    ).toBeNull();

    act(() => mockVirtuosoProps.totalListHeightChanged(1_200));
    act(() => mockVirtuosoProps.atBottomStateChange(true));
    act(() => jest.advanceTimersByTime(300));
    expect(
      container.querySelector(".conversation-stage-scroll-to-bottom"),
    ).toBeNull();
  });

  it("reveals the scroll-to-bottom control when the shortfall persists", () => {
    mockState = { ...createChatState(), streaming: true };
    mockStateRef.current = mockState;
    renderStage();

    setScrollerMetrics(2_200, 600);
    act(() => mockVirtuosoProps.atBottomStateChange(false));
    act(() => jest.advanceTimersByTime(249));
    expect(
      container.querySelector(".conversation-stage-scroll-to-bottom"),
    ).toBeNull();
    act(() => jest.advanceTimersByTime(1));
    expect(
      container.querySelector(".conversation-stage-scroll-to-bottom"),
    ).not.toBeNull();
  });

  // sticky 只能在自己所在的滚动内容里生效，按钮必须挂在 conversation-stage 的
  // 定位层上，才不会随虚拟列表内容滚动。
  it("pins the scroll to bottom control outside the virtualized scroll content", () => {
    renderStage();
    setScrollerMetrics(2_200, 600);
    act(() => mockVirtuosoProps.atBottomStateChange(false));
    act(() => jest.advanceTimersByTime(250));

    const stage = container.querySelector(".conversation-stage");
    const scroller = container.querySelector(".conversation-stage-virtuoso");
    const control = container.querySelector(
      ".conversation-stage-scroll-to-bottom",
    );

    expect(control).not.toBeNull();
    expect(scroller?.contains(control)).toBe(false);
    expect(stage?.contains(control)).toBe(true);
    expect(
      control?.closest(".conversation-stage-scroll-to-bottom-dock"),
    ).not.toBeNull();
  });

  it("immediately overlays source content when the route targets another chat", () => {
    renderStage("chat-next");

    expect(container.querySelector(".conversation-transition-overlay")).not.toBeNull();
    expect(container.querySelector('[data-node-id="query-1"]')).not.toBeNull();
    expect(mockVirtuosoProps.followOutput(true)).toBe(false);
  });

  it("keeps a fast blocking history skeleton for 160ms and fades it for 80ms", () => {
    mockState = createChatState(createTransition("loading"));
    mockStateRef.current = mockState;
    renderStage();

    let overlay = container.querySelector<HTMLElement>(
      ".conversation-transition-overlay",
    );
    expect(overlay?.dataset.transitionPhase).toBe("visible");
    expect(overlay?.getAttribute("aria-busy")).toBe("true");

    mockState = createChatState(createTransition("ready"));
    mockStateRef.current = mockState;
    renderStage();
    overlay = container.querySelector<HTMLElement>(
      ".conversation-transition-overlay",
    );
    expect(overlay?.getAttribute("aria-busy")).toBe("false");

    act(() => jest.advanceTimersByTime(159));
    expect(
      container.querySelector<HTMLElement>(".conversation-transition-overlay")
        ?.dataset.transitionPhase,
    ).toBe("visible");

    act(() => jest.advanceTimersByTime(1));
    expect(
      container.querySelector<HTMLElement>(".conversation-transition-overlay")
        ?.dataset.transitionPhase,
    ).toBe("exiting");

    act(() => jest.advanceTimersByTime(79));
    expect(
      container.querySelector(".conversation-transition-overlay"),
    ).not.toBeNull();
    act(() => jest.advanceTimersByTime(1));
    expect(
      container.querySelector(".conversation-transition-overlay"),
    ).toBeNull();
  });

  it("starts the full fade as soon as a slow blocking history load is ready", () => {
    mockState = createChatState(createTransition("loading"));
    mockStateRef.current = mockState;
    renderStage();
    act(() => jest.advanceTimersByTime(700));

    mockState = createChatState(createTransition("ready"));
    mockStateRef.current = mockState;
    renderStage();

    expect(
      container.querySelector<HTMLElement>(".conversation-transition-overlay")
        ?.dataset.transitionPhase,
    ).toBe("exiting");
    act(() => jest.advanceTimersByTime(79));
    expect(
      container.querySelector(".conversation-transition-overlay"),
    ).not.toBeNull();
    act(() => jest.advanceTimersByTime(1));
    expect(
      container.querySelector(".conversation-transition-overlay"),
    ).toBeNull();
  });

  it("uses transitionend to remove an exiting history skeleton", () => {
    mockState = createChatState(createTransition("loading"));
    mockStateRef.current = mockState;
    renderStage();
    mockState = createChatState(createTransition("ready"));
    mockStateRef.current = mockState;
    renderStage();
    act(() => jest.advanceTimersByTime(160));

    const overlay = container.querySelector<HTMLElement>(
      ".conversation-transition-overlay",
    );
    expect(overlay?.dataset.transitionPhase).toBe("exiting");
    const transitionEnd = new Event("transitionend", { bubbles: true });
    Object.defineProperty(transitionEnd, "propertyName", { value: "opacity" });
    act(() => overlay?.dispatchEvent(transitionEnd));

    expect(
      container.querySelector(".conversation-transition-overlay"),
    ).toBeNull();
  });

  it("does not let an older history timer hide a newer target", () => {
    mockState = {
      ...createChatState(createTransition("loading", {
        targetChatId: "chat-b",
      })),
      chatId: "chat-source",
    };
    mockStateRef.current = mockState;
    renderStage("chat-b");

    mockState = {
      ...createChatState(createTransition("ready", {
        targetChatId: "chat-b",
      })),
      chatId: "chat-b",
    };
    mockStateRef.current = mockState;
    renderStage("chat-b");
    act(() => jest.advanceTimersByTime(100));

    mockState = {
      ...createChatState(createTransition("loading", {
        seq: 2,
        sourceChatId: "chat-b",
        targetChatId: "chat-c",
      })),
      chatId: "chat-b",
    };
    mockStateRef.current = mockState;
    renderStage("chat-c");
    mockState = {
      ...createChatState(createTransition("ready", {
        seq: 2,
        sourceChatId: "chat-b",
        targetChatId: "chat-c",
      })),
      chatId: "chat-c",
    };
    mockStateRef.current = mockState;
    renderStage("chat-c");

    act(() => jest.advanceTimersByTime(60));
    expect(
      container.querySelector<HTMLElement>(".conversation-transition-overlay")
        ?.dataset.transitionPhase,
    ).toBe("visible");
    act(() => jest.advanceTimersByTime(100));
    expect(
      container.querySelector<HTMLElement>(".conversation-transition-overlay")
        ?.dataset.transitionPhase,
    ).toBe("exiting");
  });

  it("shows errors immediately and restarts the minimum duration on retry", () => {
    mockState = createChatState(createTransition("loading"));
    mockStateRef.current = mockState;
    renderStage();
    act(() => jest.advanceTimersByTime(50));

    mockState = createChatState(createTransition("error", {
      error: "history failed",
    }));
    mockStateRef.current = mockState;
    renderStage();
    const errorOverlay = container.querySelector<HTMLElement>(
      ".conversation-transition-overlay",
    );
    expect(errorOverlay?.getAttribute("role")).toBe("alert");
    expect(errorOverlay?.getAttribute("aria-busy")).toBe("false");
    expect(container.textContent).toContain("history failed");
    act(() => jest.advanceTimersByTime(1_000));
    expect(
      container.querySelector(".conversation-transition-overlay"),
    ).not.toBeNull();

    mockState = createChatState(createTransition("loading", { seq: 2 }));
    mockStateRef.current = mockState;
    renderStage();
    mockState = createChatState(createTransition("ready", { seq: 2 }));
    mockStateRef.current = mockState;
    renderStage();
    act(() => jest.advanceTimersByTime(159));
    expect(
      container.querySelector<HTMLElement>(".conversation-transition-overlay")
        ?.dataset.transitionPhase,
    ).toBe("visible");
    act(() => jest.advanceTimersByTime(1));
    expect(
      container.querySelector<HTMLElement>(".conversation-transition-overlay")
        ?.dataset.transitionPhase,
    ).toBe("exiting");
  });

  it("removes an already visible skeleton immediately for background recovery", () => {
    mockState = createChatState(createTransition("loading"));
    mockStateRef.current = mockState;
    renderStage();
    act(() => jest.advanceTimersByTime(100));

    mockState = createChatState(createTransition("restoring", {
      sourceChatId: "chat-target",
      targetChatId: "chat-target",
      kind: "same-chat-reload",
      displayMode: "background",
    }));
    mockStateRef.current = mockState;
    renderStage();

    expect(
      container.querySelector(".conversation-transition-overlay"),
    ).toBeNull();
  });

  it("keeps reduced-motion skeletons opaque for the full 160ms", () => {
    reducedMotion = true;
    mockState = createChatState(createTransition("loading"));
    mockStateRef.current = mockState;
    renderStage();
    mockState = createChatState(createTransition("ready"));
    mockStateRef.current = mockState;
    renderStage();

    act(() => jest.advanceTimersByTime(159));
    expect(
      container.querySelector<HTMLElement>(".conversation-transition-overlay")
        ?.dataset.transitionPhase,
    ).toBe("visible");
    act(() => jest.advanceTimersByTime(1));
    expect(
      container.querySelector(".conversation-transition-overlay"),
    ).toBeNull();
  });

  it("masks an uncommitted live handoff until its data belongs to the Router target", () => {
    mockState = {
      ...createChatState(createTransition("loading", {
        sourceChatId: "chat-source",
        targetChatId: "chat-next",
      })),
      chatId: "chat-source",
    };
    mockStateRef.current = mockState;
    mockMainChatRuntime = {
      chatId: "chat-next",
      session: {
        requestId: "req-live",
        chatId: "chat-next",
        streaming: true,
        observationSource: "query",
      },
      running: true,
    };

    renderStage("chat-next");

    expect(container.querySelector(".conversation-transition-overlay")).not.toBeNull();
    expect(container.querySelector("[data-conversation-content]")?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelector('[data-node-id="query-1"]')).not.toBeNull();
    expect(mockVirtuosoProps.followOutput(true)).toBe(false);
    expect(mockDispatch).not.toHaveBeenCalledWith({
      type: "CLEAR_CHAT_TRANSITION",
    });
  });

  it("keeps the history overlay until an attached active run is hydrated", () => {
    mockState = {
      ...createChatState(createTransition("loading", {
        sourceChatId: "chat-source",
        targetChatId: "chat-next",
      })),
      chatId: "chat-source",
    };
    mockStateRef.current = mockState;
    mockMainChatRuntime = {
      chatId: "chat-next",
      session: {
        requestId: "req-attach",
        chatId: "chat-next",
        streaming: true,
        observationSource: "attach",
      },
      running: true,
    };

    renderStage("chat-next");

    expect(container.querySelector(".conversation-transition-overlay")).not.toBeNull();
    expect(mockDispatch).not.toHaveBeenCalledWith({
      type: "CLEAR_CHAT_TRANSITION",
    });
  });

  it("shows the replayed timeline while an attached active run restores in the background", () => {
    mockState = {
      ...createChatState(createTransition("loading", {
        sourceChatId: "chat-source",
        targetChatId: "chat-next",
        displayMode: "background",
      })),
      chatId: "chat-next",
      currentChatActiveRun: {
        chatId: "chat-next",
        runId: "run-attach",
      },
    };
    mockStateRef.current = mockState;
    mockMainChatRuntime = {
      chatId: "chat-next",
      session: {
        requestId: "req-attach",
        chatId: "chat-next",
        runId: "run-attach",
        streaming: true,
        observationSource: "attach",
      },
      running: true,
    };

    renderStage("chat-next");

    expect(container.querySelector(".conversation-transition-overlay")).toBeNull();
    expect(container.querySelector('[data-node-id="query-1"]')).not.toBeNull();
    expect(mockVirtuosoProps.followOutput(true)).toBe("auto");
  });

  it("does not open the history skeleton when an active run completes after restoration", () => {
    mockState = createChatState(createTransition("restoring", {
      displayMode: "background",
    }));
    mockState.currentChatActiveRun = {
      chatId: "chat-target",
      runId: "run-attach",
    };
    mockStateRef.current = mockState;

    renderStage();

    expect(container.querySelector(".conversation-transition-overlay")).toBeNull();

    mockState = createChatState(createTransition("ready", {
      displayMode: "background",
    }));
    mockState.currentChatActiveRun = null;
    mockStateRef.current = mockState;
    renderStage();
    expect(container.querySelector(".conversation-transition-overlay")).toBeNull();
    expect(container.querySelector('[data-node-id="query-1"]')).not.toBeNull();
  });

  it("still shows a transition error after an active run was moved to the background", () => {
    mockState = createChatState(createTransition("error", {
      displayMode: "background",
      error: "history failed",
    }));
    mockStateRef.current = mockState;

    renderStage();

    expect(container.querySelector(".conversation-transition-overlay")).not.toBeNull();
    expect(container.textContent).toContain("history failed");
  });

  it("restores a middle anchor with auto scrolling and only then marks ready", () => {
    seedCompatibleBookmark({
      anchorItemKey: "query_query-1",
      anchorIndex: 0,
      previousItemKey: null,
      nextItemKey: null,
      anchorOffset: 0,
      atBottom: false,
      snapshot: undefined,
    });
    const transition = createTransition("restoring", {
      focusComposerOnReady: true,
    });
    mockState = createChatState(transition);
    mockStateRef.current = mockState;
    const focusListener = jest.fn();
    window.addEventListener("agent:focus-composer", focusListener);

    renderStage();

    expect(mockScrollToIndex).toHaveBeenCalledWith({
      index: 0,
      behavior: "auto",
      align: "start",
    });
    expect(mockScrollToIndex).not.toHaveBeenCalledWith(
      expect.objectContaining({ behavior: "smooth" }),
    );
    expect(mockDispatch).toHaveBeenCalledWith({
      type: "ADVANCE_CHAT_TRANSITION",
      seq: 1,
      targetChatId: "chat-target",
      phase: "ready",
    });
    act(() => jest.advanceTimersByTime(2_000));
    expect(mockDispatch).not.toHaveBeenCalledWith(expect.objectContaining({
      type: "APPEND_DEBUG",
      line: expect.stringContaining("chat-scroll-restore-timeout"),
    }));
    expect(focusListener).toHaveBeenCalledTimes(1);
    window.removeEventListener("agent:focus-composer", focusListener);
  });

  it("restores a bottom bookmark instantly and stops following after manual upward scroll", () => {
    const transition = createTransition("restoring");
    mockState = createChatState(transition);
    mockStateRef.current = mockState;
    setConversationScrollBookmark(
      { surfaceMode: "main", chatId: "chat-target" },
      {
        anchorItemKey: "query_query-1",
        anchorIndex: 0,
        previousItemKey: null,
        nextItemKey: null,
        anchorOffset: 0,
        atBottom: true,
        dataSignature: "stale-data",
        layoutSignature: "stale-layout",
        savedAt: Date.now(),
      },
    );

    renderStage();

    expect(mockScrollToIndex).toHaveBeenCalledWith({
      index: "LAST",
      behavior: "auto",
      align: "end",
    });

    mockState = createChatState(null);
    mockStateRef.current = mockState;
    renderStage();
    expect(mockVirtuosoProps.followOutput(true)).toBe("auto");

    // 只有真实的 scrollTop 减小才算用户离开底部；单纯 atBottom 变 false
    // 可能是内容变高，不能因此关掉跟随。
    setScrollerMetrics(2_200, 600);
    userScrollTo(1_600);
    userScrollTo(200);
    expect(mockVirtuosoProps.followOutput(true)).toBe(false);
    act(() => jest.advanceTimersByTime(2_000));
    expect(mockDispatch).not.toHaveBeenCalledWith(expect.objectContaining({
      type: "APPEND_DEBUG",
      line: expect.stringContaining("chat-scroll-restore-timeout"),
    }));
  });

  it("re-pins the bottom when the timeline grows in place while following", () => {
    const transition = createTransition("restoring");
    mockState = createChatState(transition);
    mockStateRef.current = mockState;
    renderStage();

    mockState = createChatState(null);
    mockStateRef.current = mockState;
    renderStage();
    expect(mockVirtuosoProps.followOutput(true)).toBe("auto");

    mockScrollToIndex.mockReset();
    act(() => mockVirtuosoProps.totalListHeightChanged(1_200));
    expect(mockScrollToIndex).toHaveBeenCalledWith({
      index: "LAST",
      behavior: "auto",
      align: "end",
    });
  });

  it("treats any aria-expanded toggle as an in-place layout change", () => {
    const transition = createTransition("restoring");
    mockState = createChatState(transition);
    mockStateRef.current = mockState;
    renderStage();

    mockState = createChatState(null);
    mockStateRef.current = mockState;
    renderStage();

    setScrollerMetrics(2_000, 600);
    userScrollTo(1_400);
    expect(mockVirtuosoProps.followOutput(true)).toBe("auto");
    mockScrollToIndex.mockReset();

    const toggle = container.querySelector<HTMLButtonElement>(
      '[data-testid="inline-expand"]',
    );
    expect(toggle).not.toBeNull();
    act(() => toggle!.click());

    // 展开即交出视口：followOutput 必须切成布尔 false，virtuoso 内部的
    // “条目长高就贴底”只认布尔 false，返回 false 的函数挡不住它。
    expect(mockVirtuosoProps.followOutput).toBe(false);
    setScrollerMetrics(2_320, 600);
    act(() => mockVirtuosoProps.totalListHeightChanged(2_320));
    expect(mockScrollToIndex).not.toHaveBeenCalled();

    // 迟到的布局（图片、终端、iframe）也不能把视口拽回底部。
    act(() => jest.advanceTimersByTime(3_000));
    setScrollerMetrics(2_760, 600);
    act(() => mockVirtuosoProps.totalListHeightChanged(2_760));
    expect(mockScrollToIndex).not.toHaveBeenCalled();
  });

  it("treats a reported in-place expansion (thinking, tools, planning) as a layout change", () => {
    const transition = createTransition("restoring");
    mockState = createChatState(transition);
    mockStateRef.current = mockState;
    renderStage();

    mockState = createChatState(null);
    mockStateRef.current = mockState;
    renderStage();

    setScrollerMetrics(2_000, 600);
    userScrollTo(1_400);
    expect(mockVirtuosoProps.followOutput(true)).toBe("auto");
    mockScrollToIndex.mockReset();

    // 思考 / 工具 / 来源 / 等待 / 计划正文的折叠体通过共享事件上报，不依赖 DOM 形状。
    act(() => window.dispatchEvent(new Event(LOCAL_LAYOUT_TOGGLE_EVENT)));

    setScrollerMetrics(2_360, 600);
    act(() => mockVirtuosoProps.totalListHeightChanged(2_360));
    expect(mockScrollToIndex).not.toHaveBeenCalled();

    // 展开瞬间 Virtuoso 可能还按旧高度报“到底”：不能因此恢复跟随。
    act(() => mockVirtuosoProps.atBottomStateChange(true));
    act(() => mockVirtuosoProps.totalListHeightChanged(2_400));
    expect(mockScrollToIndex).not.toHaveBeenCalled();

    // 视口确实离开底部：亮出“回到底部”，由用户决定是否回去。
    act(() => mockVirtuosoProps.atBottomStateChange(false));
    act(() => jest.advanceTimersByTime(250));
    expect(
      container.querySelector(".conversation-stage-scroll-to-bottom"),
    ).not.toBeNull();
  });

  it("expands the process collapse downward instead of pinning it to the bottom", () => {
    mockState = {
      ...createCompletedRunState(),
      chatTransition: createTransition("restoring"),
      chatLoadSeq: 1,
    };
    mockStateRef.current = mockState;
    renderStage();

    mockState = createCompletedRunState();
    mockStateRef.current = mockState;
    renderStage();

    const scroller = setScrollerMetrics(2_000, 600);
    userScrollTo(1_400);
    expect(mockVirtuosoProps.followOutput(true)).toBe("auto");
    mockScrollToIndex.mockReset();

    // 点开“过程”折叠：内容在条目内部原地长高，新增高度应该向下延伸。
    const header = container.querySelector<HTMLButtonElement>(
      '[data-collapse-header="run-entries"]',
    );
    expect(header).not.toBeNull();
    act(() => header!.click());

    setScrollerMetrics(2_480, 600);
    act(() => mockVirtuosoProps.totalListHeightChanged(2_480));
    expect(mockScrollToIndex).not.toHaveBeenCalled();
    expect(scroller.scrollTop).toBe(1_400);

    // 展开后保持视口位置：再晚的高度变化也不拽回底部。
    act(() => jest.advanceTimersByTime(3_000));
    act(() => mockVirtuosoProps.totalListHeightChanged(2_720));
    expect(mockScrollToIndex).not.toHaveBeenCalled();
    expect(scroller.scrollTop).toBe(1_400);

    // 用户自己滚回真实底部：交还视口，followOutput 恢复成函数并重新跟随。
    act(() => {
      scroller.dispatchEvent(new Event("wheel"));
    });
    scroller.scrollTop = 2_120;
    act(() => {
      scroller.dispatchEvent(new Event("scroll"));
    });
    expect(typeof mockVirtuosoProps.followOutput).toBe("function");
    expect(mockVirtuosoProps.followOutput(true)).toBe("auto");
    mockScrollToIndex.mockReset();
    act(() => mockVirtuosoProps.totalListHeightChanged(2_760));
    expect(mockScrollToIndex).toHaveBeenCalledWith({
      index: "LAST",
      behavior: "auto",
      align: "end",
    });
  });

  it("does not resume following from programmatic scrolls during an expansion", () => {
    const transition = createTransition("restoring");
    mockState = createChatState(transition);
    mockStateRef.current = mockState;
    renderStage();

    mockState = createChatState(null);
    mockStateRef.current = mockState;
    renderStage();

    const scroller = setScrollerMetrics(2_000, 600);
    userScrollTo(1_400);
    expect(mockVirtuosoProps.followOutput(true)).toBe("auto");

    act(() => window.dispatchEvent(new Event(LOCAL_LAYOUT_TOGGLE_EVENT)));
    expect(mockVirtuosoProps.followOutput).toBe(false);
    mockScrollToIndex.mockReset();

    // 程序化滚动（虚拟列表测量补偿）在底部附近派发 scroll：不能被当成用户回到底部。
    act(() => {
      scroller.dispatchEvent(new Event("scroll"));
    });
    act(() => mockVirtuosoProps.totalListHeightChanged(2_080));
    expect(mockScrollToIndex).not.toHaveBeenCalled();
    expect(mockVirtuosoProps.followOutput).toBe(false);

    // 真正的用户滚动（滚轮）才交还视口并恢复正常跟随。
    act(() => {
      scroller.dispatchEvent(new Event("wheel"));
    });
    userScrollTo(1_400);
    expect(typeof mockVirtuosoProps.followOutput).toBe("function");
    expect(mockVirtuosoProps.followOutput(true)).toBe("auto");
  });

  it("restores the viewport when something scrolls right after an in-place expansion", () => {
    const transition = createTransition("restoring");
    mockState = createChatState(transition);
    mockStateRef.current = mockState;
    renderStage();

    mockState = createChatState(null);
    mockStateRef.current = mockState;
    renderStage();

    const scroller = setScrollerMetrics(2_000, 600);
    userScrollTo(1_400);
    mockScrollToIndex.mockReset();

    act(() => window.dispatchEvent(new Event(LOCAL_LAYOUT_TOGGLE_EVENT)));

    // 虚拟列表的测量补偿 / 原生滚动锚定把视口推到底部：保护期内必须还原。
    act(() => {
      scroller.scrollTop = 1_700;
      scroller.dispatchEvent(new Event("scroll"));
    });
    expect(scroller.scrollTop).toBe(1_400);
  });

  it("lets the user scroll during the expansion guard window", () => {
    const transition = createTransition("restoring");
    mockState = createChatState(transition);
    mockStateRef.current = mockState;
    renderStage();

    mockState = createChatState(null);
    mockStateRef.current = mockState;
    renderStage();

    const scroller = setScrollerMetrics(2_000, 600);
    userScrollTo(1_400);

    act(() => window.dispatchEvent(new Event(LOCAL_LAYOUT_TOGGLE_EVENT)));
    // 真实滚动意图（滚轮/拖滚动条/键盘）立即撤销保护，用户自己决定位置。
    act(() => {
      scroller.dispatchEvent(new Event("wheel"));
    });
    userScrollTo(900);
    expect(scroller.scrollTop).toBe(900);
  });

  it("keeps following when content growth alone reports not-at-bottom", () => {
    const transition = createTransition("restoring");
    mockState = createChatState(transition);
    mockStateRef.current = mockState;
    renderStage();

    mockState = createChatState(null);
    mockStateRef.current = mockState;
    renderStage();

    // 流式回答长高：Virtuoso 会先报 atBottom=false，但没有发生向上滚动。
    act(() => mockVirtuosoProps.atBottomStateChange(false));
    mockScrollToIndex.mockReset();
    act(() => mockVirtuosoProps.totalListHeightChanged(1_400));
    expect(mockScrollToIndex).toHaveBeenCalledWith({
      index: "LAST",
      behavior: "auto",
      align: "end",
    });
  });

  it("stops re-pinning after a manual upward scroll and resumes at the bottom", () => {
    const transition = createTransition("restoring");
    mockState = createChatState(transition);
    mockStateRef.current = mockState;
    renderStage();

    mockState = createChatState(null);
    mockStateRef.current = mockState;
    renderStage();

    const scroller = setScrollerMetrics(2_200, 600);
    userScrollTo(1_600);
    userScrollTo(900);
    mockScrollToIndex.mockReset();
    act(() => mockVirtuosoProps.totalListHeightChanged(1_900));
    expect(mockScrollToIndex).not.toHaveBeenCalled();

    // 回到真实底部后恢复跟随。
    scroller.scrollTop = 1_600;
    act(() => {
      scroller.dispatchEvent(new Event("scroll"));
    });
    mockScrollToIndex.mockReset();
    act(() => mockVirtuosoProps.totalListHeightChanged(2_000));
    expect(mockScrollToIndex).toHaveBeenCalledWith({
      index: "LAST",
      behavior: "auto",
      align: "end",
    });
  });

  it("keeps a slow touch scroll from being re-pinned on every streamed chunk", () => {
    const transition = createTransition("restoring");
    mockState = createChatState(transition);
    mockStateRef.current = mockState;
    renderStage();

    mockState = createChatState(null);
    mockStateRef.current = mockState;
    renderStage();

    setScrollerMetrics(2_200, 600);
    userScrollTo(1_600);
    mockScrollToIndex.mockReset();

    // 手机触摸把一次上滑拆成很多 1px 的 scroll 事件，单帧差值过不了 1px 阈值；
    // 没有累计判定时，下一次内容生长会把用户刚攒起来的位移整个抹掉。
    for (let offset = 1; offset <= 10; offset += 1) {
      userScrollTo(1_600 - offset);
    }
    act(() => mockVirtuosoProps.totalListHeightChanged(2_300));
    expect(mockScrollToIndex).not.toHaveBeenCalled();
  });

  it("stops following when the user touches down away from the bottom", () => {
    const transition = createTransition("restoring");
    mockState = createChatState(transition);
    mockStateRef.current = mockState;
    renderStage();

    mockState = createChatState(null);
    mockStateRef.current = mockState;
    renderStage();

    setScrollerMetrics(2_200, 600);
    userScrollTo(1_500);
    mockScrollToIndex.mockReset();

    userTouch("touchstart", 400);
    act(() => mockVirtuosoProps.totalListHeightChanged(2_400));
    expect(mockScrollToIndex).not.toHaveBeenCalled();
  });

  it("does not write scrollTop while a touch gesture holds the viewport", () => {
    const transition = createTransition("restoring");
    mockState = createChatState(transition);
    mockStateRef.current = mockState;
    renderStage();

    mockState = createChatState(null);
    mockStateRef.current = mockState;
    renderStage();

    setScrollerMetrics(2_200, 600);
    userScrollTo(1_600);
    mockScrollToIndex.mockReset();

    userTouch("touchstart", 400);
    act(() => mockVirtuosoProps.totalListHeightChanged(2_400));
    expect(mockScrollToIndex).not.toHaveBeenCalled();

    // 真实上滑：浏览器先把位置带到 1500，touchmove 才看到方向。
    userScrollTo(1_500);
    userTouch("touchmove", 410);
    userTouch("touchend");

    // 手指已抬起，但惯性期未结束：即使已经回到最底部也不立刻接管视口。
    userScrollTo(1_600);
    act(() => mockVirtuosoProps.totalListHeightChanged(2_500));
    expect(mockScrollToIndex).not.toHaveBeenCalled();

    // 惯性结束且确实停在底部，才恢复跟随。
    act(() => jest.advanceTimersByTime(600));
    act(() => mockVirtuosoProps.totalListHeightChanged(2_600));
    expect(mockScrollToIndex).toHaveBeenCalledWith({
      index: "LAST",
      behavior: "auto",
      align: "end",
    });
  });

  it("leaves follow on an upward touch drag even before the scroller moves", () => {
    const transition = createTransition("restoring");
    mockState = createChatState(transition);
    mockStateRef.current = mockState;
    renderStage();

    mockState = createChatState(null);
    mockStateRef.current = mockState;
    renderStage();

    setScrollerMetrics(2_200, 600);
    userScrollTo(1_600);
    mockScrollToIndex.mockReset();

    userTouch("touchstart", 400);
    userTouch("touchmove", 410);
    // 浏览器随后只滚了 8px，仍在 24px 容差内，但意图已经是阅读历史。
    userScrollTo(1_592);
    act(() => mockVirtuosoProps.totalListHeightChanged(2_400));
    expect(mockScrollToIndex).not.toHaveBeenCalled();
  });

  it("freezes streamed timeline updates while the user is scrolling", () => {
    const transition = createTransition("restoring");
    mockState = createChatState(transition);
    mockStateRef.current = mockState;
    renderStage();

    mockState = createChatState(null);
    mockStateRef.current = mockState;
    renderStage();

    setScrollerMetrics(2_200, 600);
    userScrollTo(1_600);
    userScrollTo(1_500);
    expect(container.textContent).toContain("hello");

    userTouch("touchstart", 400);
    userTouch("touchmove", 410);

    // 流式内容在滚动期间到达：DOM 必须停在冻结版本，不能换行。
    const node = mockState.timelineNodes.get("query-1");
    if (!node) throw new Error("query node missing");
    mockState = {
      ...mockState,
      timelineNodes: new Map([["query-1", { ...node, text: "streamed update" }]]),
    };
    mockStateRef.current = mockState;
    renderStage();
    expect(container.textContent).toContain("hello");
    expect(container.textContent).not.toContain("streamed update");

    // 松手并经过惯性期后解冻，一次性补上最新内容。
    userTouch("touchend");
    act(() => jest.advanceTimersByTime(600));
    renderStage();
    expect(container.textContent).toContain("streamed update");
  });

  it("stops following on an upward wheel away from the bottom", () => {
    const transition = createTransition("restoring");
    mockState = createChatState(transition);
    mockStateRef.current = mockState;
    renderStage();

    mockState = createChatState(null);
    mockStateRef.current = mockState;
    renderStage();

    setScrollerMetrics(2_200, 600);
    userScrollTo(1_200);
    mockScrollToIndex.mockReset();

    userWheel(-120);
    act(() => mockVirtuosoProps.totalListHeightChanged(2_300));
    expect(mockScrollToIndex).not.toHaveBeenCalled();
  });

  it("settles an explicit scroll-to-bottom request with auto correction", () => {
    mockState = createChatState(null);
    mockStateRef.current = mockState;
    renderStage();
    mockScrollToIndex.mockReset();

    mockState = {
      ...mockState,
      conversationScrollRequest: {
        id: 1,
        chatId: "chat-target",
        target: "bottom",
        reason: "user-click",
      },
    };
    mockStateRef.current = mockState;
    renderStage();

    expect(mockScrollToIndex).toHaveBeenCalledWith({
      index: "LAST",
      behavior: "smooth",
      align: "end",
    });

    const scroller = setScrollerMetrics(2_200, 600);
    scroller.scrollTop = 0;
    mockScrollToIndex.mockReset();
    act(() => jest.advanceTimersByTime(499));
    expect(mockScrollToIndex).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(1));
    expect(mockScrollToIndex).toHaveBeenCalledWith({
      index: "LAST",
      behavior: "auto",
      align: "end",
    });
  });

  it("marks an empty timeline ready without producing a timeout diagnostic", () => {
    const transition = createTransition("restoring");
    mockState = createChatState(transition);
    mockState = {
      ...mockState,
      timelineNodes: new Map(),
      timelineOrder: [],
    };
    mockStateRef.current = mockState;
    renderStage();

    expect(mockDispatch).toHaveBeenCalledWith({
      type: "ADVANCE_CHAT_TRANSITION",
      seq: 1,
      targetChatId: "chat-target",
      phase: "ready",
    });
    act(() => jest.advanceTimersByTime(2_000));
    expect(mockDispatch).not.toHaveBeenCalledWith(expect.objectContaining({
      type: "APPEND_DEBUG",
      line: expect.stringContaining("chat-scroll-restore-timeout"),
    }));
  });

  it("times out a history skeleton when the bottom position never stabilizes", () => {
    autoFlushAnimationFrames = false;
    const transition = createTransition("restoring");
    mockState = createChatState(transition);
    mockStateRef.current = mockState;
    setConversationScrollBookmark(
      { surfaceMode: "main", chatId: "chat-target" },
      {
        anchorItemKey: null,
        anchorIndex: -1,
        previousItemKey: null,
        nextItemKey: null,
        anchorOffset: 0,
        atBottom: true,
        dataSignature: "stale-data",
        layoutSignature: "stale-layout",
        savedAt: Date.now(),
      },
    );

    renderStage();
    const scroller = container.querySelector<HTMLElement>("#messages");
    let scrollTop = 0;
    Object.defineProperties(scroller, {
      clientHeight: { configurable: true, get: () => 300 },
      scrollHeight: { configurable: true, get: () => 1_000 },
      scrollTop: {
        configurable: true,
        get: () => scrollTop,
        set: (value: number) => {
          scrollTop = value;
        },
      },
    });

    act(() => flushAnimationFrame());
    expect(mockDispatch).not.toHaveBeenCalledWith(expect.objectContaining({
      type: "ADVANCE_CHAT_TRANSITION",
      phase: "ready",
    }));
    expect(container.querySelector(".conversation-transition-overlay")).not.toBeNull();
    act(() => jest.advanceTimersByTime(1_999));
    expect(mockDispatch).not.toHaveBeenCalledWith(expect.objectContaining({
      type: "ADVANCE_CHAT_TRANSITION",
      phase: "ready",
    }));
    expect(container.querySelector(".conversation-transition-overlay")).not.toBeNull();
    act(() => jest.advanceTimersByTime(1));
    expect(mockDispatch).toHaveBeenCalledWith({
      type: "APPEND_DEBUG",
      line: "[chat-scroll-restore-timeout] chatId=chat-target transitionSeq=1 mode=bottom targetIndex=0 targetKey=query_query-1 scrollTop=0 remainingErrorPx=700 elapsedMs=2000",
    });
    expect(mockDispatch).toHaveBeenCalledWith({
      type: "ADVANCE_CHAT_TRANSITION",
      seq: 1,
      targetChatId: "chat-target",
      phase: "ready",
    });
    expect(mockDispatch).not.toHaveBeenCalledWith(expect.objectContaining({
      type: "ADVANCE_CHAT_TRANSITION",
      phase: "error",
    }));
    expect(mockDispatch.mock.calls.filter(([action]) =>
      action.type === "ADVANCE_CHAT_TRANSITION" &&
      action.seq === 1 &&
      action.targetChatId === "chat-target" &&
      action.phase === "ready"
    )).toHaveLength(1);
    mockState = createChatState(createTransition("ready"));
    mockStateRef.current = mockState;
    renderStage();
    expect(
      container.querySelector<HTMLElement>(".conversation-transition-overlay")
        ?.dataset.transitionPhase,
    ).toBe("exiting");
    act(() => jest.advanceTimersByTime(80));
    expect(container.querySelector(".conversation-transition-overlay")).toBeNull();
  });

  it("re-enters the same restoration after dependency cleanup and completes when stable", () => {
    autoFlushAnimationFrames = false;
    const transition = createTransition("restoring");
    mockState = createChatState(transition);
    mockStateRef.current = mockState;
    renderStage();

    const changedNode = {
      ...mockState.timelineNodes.get("query-1")!,
      text: "hello after replay projection update",
    };
    mockState = {
      ...mockState,
      timelineNodes: new Map([[changedNode.id, changedNode]]),
    };
    mockStateRef.current = mockState;
    renderStage();

    act(() => flushAnimationFrame());
    expect(mockDispatch).not.toHaveBeenCalledWith(expect.objectContaining({
      type: "ADVANCE_CHAT_TRANSITION",
      phase: "ready",
    }));
    act(() => flushAnimationFrame());
    expect(mockDispatch).toHaveBeenCalledWith({
      type: "ADVANCE_CHAT_TRANSITION",
      seq: 1,
      targetChatId: "chat-target",
      phase: "ready",
    });
    expect(mockDispatch).not.toHaveBeenCalledWith(expect.objectContaining({
      type: "APPEND_DEBUG",
      line: expect.stringContaining("chat-scroll-restore-timeout"),
    }));
  });

  it("does not restart the 2000ms deadline when restoration dependencies keep changing", () => {
    autoFlushAnimationFrames = false;
    const transition = createTransition("restoring");
    mockState = createChatState(transition);
    mockStateRef.current = mockState;
    renderStage();
    const scroller = container.querySelector<HTMLElement>("#messages");
    Object.defineProperties(scroller, {
      clientHeight: { configurable: true, get: () => 300 },
      scrollHeight: { configurable: true, get: () => 1_000 },
      scrollTop: { configurable: true, get: () => 0 },
    });

    act(() => jest.advanceTimersByTime(700));
    const changedNode = {
      ...mockState.timelineNodes.get("query-1")!,
      text: "first dependency update",
    };
    mockState = {
      ...mockState,
      timelineNodes: new Map([[changedNode.id, changedNode]]),
    };
    mockStateRef.current = mockState;
    renderStage();

    act(() => jest.advanceTimersByTime(700));
    mockState = {
      ...mockState,
      themeMode: mockState.themeMode === "dark" ? "light" : "dark",
    };
    mockStateRef.current = mockState;
    renderStage();

    act(() => jest.advanceTimersByTime(599));
    expect(mockDispatch).not.toHaveBeenCalledWith(expect.objectContaining({
      type: "ADVANCE_CHAT_TRANSITION",
      phase: "ready",
    }));
    act(() => jest.advanceTimersByTime(1));
    expect(mockDispatch).toHaveBeenCalledWith({
      type: "APPEND_DEBUG",
      line: "[chat-scroll-restore-timeout] chatId=chat-target transitionSeq=1 mode=bottom targetIndex=0 targetKey=query_query-1 scrollTop=0 remainingErrorPx=700 elapsedMs=2000",
    });
    expect(mockDispatch).toHaveBeenCalledWith({
      type: "ADVANCE_CHAT_TRANSITION",
      seq: 1,
      targetChatId: "chat-target",
      phase: "ready",
    });
  });

  it("keeps only the remaining millisecond when cleanup happens at 1999ms", () => {
    autoFlushAnimationFrames = false;
    const transition = createTransition("restoring");
    mockState = createChatState(transition);
    mockStateRef.current = mockState;
    renderStage();
    const scroller = container.querySelector<HTMLElement>("#messages");
    Object.defineProperties(scroller, {
      clientHeight: { configurable: true, get: () => 300 },
      scrollHeight: { configurable: true, get: () => 1_000 },
      scrollTop: { configurable: true, get: () => 0 },
    });

    act(() => jest.advanceTimersByTime(1_999));
    const changedNode = {
      ...mockState.timelineNodes.get("query-1")!,
      text: "dependency update at the deadline",
    };
    mockState = {
      ...mockState,
      timelineNodes: new Map([[changedNode.id, changedNode]]),
    };
    mockStateRef.current = mockState;
    renderStage();

    expect(mockDispatch).not.toHaveBeenCalledWith(expect.objectContaining({
      type: "ADVANCE_CHAT_TRANSITION",
      phase: "ready",
    }));
    act(() => jest.advanceTimersByTime(1));
    expect(mockDispatch).toHaveBeenCalledWith({
      type: "APPEND_DEBUG",
      line: "[chat-scroll-restore-timeout] chatId=chat-target transitionSeq=1 mode=bottom targetIndex=0 targetKey=query_query-1 scrollTop=0 remainingErrorPx=700 elapsedMs=2000",
    });
    expect(mockDispatch).toHaveBeenCalledWith({
      type: "ADVANCE_CHAT_TRANSITION",
      seq: 1,
      targetChatId: "chat-target",
      phase: "ready",
    });
  });

  it("completes once when the timeout races a pending second stable frame", () => {
    autoFlushAnimationFrames = false;
    const transition = createTransition("restoring");
    mockState = createChatState(transition);
    mockStateRef.current = mockState;
    renderStage();
    const scroller = container.querySelector<HTMLElement>("#messages");
    Object.defineProperties(scroller, {
      clientHeight: { configurable: true, get: () => 300 },
      scrollHeight: { configurable: true, get: () => 1_000 },
      scrollTop: { configurable: true, get: () => 700 },
    });

    act(() => flushAnimationFrame());
    const pendingFrame = animationFrameCallbacks.entries().next().value as
      | [number, FrameRequestCallback]
      | undefined;
    expect(pendingFrame).toBeDefined();
    act(() => jest.advanceTimersByTime(2_000));
    act(() => pendingFrame?.[1](2_000));

    expect(mockDispatch.mock.calls.filter(([action]) =>
      action.type === "ADVANCE_CHAT_TRANSITION" &&
      action.seq === 1 &&
      action.targetChatId === "chat-target" &&
      action.phase === "ready"
    )).toHaveLength(1);
  });

  it("falls back to the final item when the bookmark signature is stale", () => {
    const transition = createTransition("restoring");
    mockState = createChatState(transition);
    mockStateRef.current = mockState;
    setConversationScrollBookmark(
      { surfaceMode: "main", chatId: "chat-target" },
      {
        anchorItemKey: "query_query-1",
        anchorIndex: 0,
        previousItemKey: null,
        nextItemKey: null,
        anchorOffset: 0,
        atBottom: false,
        dataSignature: "stale-data",
        layoutSignature: "stale-layout",
        savedAt: Date.now(),
      },
    );

    renderStage();

    expect(mockScrollToIndex).toHaveBeenCalledWith({
      index: "LAST",
      behavior: "auto",
      align: "end",
    });
    expect(mockDispatch).toHaveBeenCalledWith({
      type: "APPEND_DEBUG",
      line: "[chat-scroll-restore-fallback-bottom] chatId=chat-target transitionSeq=1 reason=signature-mismatch",
    });
  });

  it("cancels an older scroll restoration when a newer target replaces it", () => {
    autoFlushAnimationFrames = false;
    mockState = createChatState(createTransition("restoring", {
      targetChatId: "chat-b",
    }));
    mockState.chatId = "chat-b";
    mockStateRef.current = mockState;
    renderStage("chat-b");

    mockState = createChatState(createTransition("restoring", {
      seq: 2,
      sourceChatId: "chat-b",
      targetChatId: "chat-c",
    }));
    mockState.chatId = "chat-c";
    mockStateRef.current = mockState;
    renderStage("chat-c");

    act(() => flushAnimationFrame());
    act(() => flushAnimationFrame());
    act(() => jest.advanceTimersByTime(2_000));

    expect(mockDispatch).not.toHaveBeenCalledWith({
      type: "ADVANCE_CHAT_TRANSITION",
      seq: 1,
      targetChatId: "chat-b",
      phase: "ready",
    });
    expect(mockDispatch).toHaveBeenCalledWith({
      type: "ADVANCE_CHAT_TRANSITION",
      seq: 2,
      targetChatId: "chat-c",
      phase: "ready",
    });
  });

  it("expands the collapsed run that hides a located quote and scrolls to its row", () => {
    mockState = createCompletedRunState();
    mockStateRef.current = mockState;
    renderStage();

    const collapseKeys = () =>
      Array.from(container.querySelectorAll("[data-active-keys]")).map((node) =>
        node.getAttribute("data-active-keys"),
      );

    // 运行已结束且正文不止一条节点：折进折叠面板，其中的行不在 DOM 里。
    expect(collapseKeys()).toEqual(["[]"]);
    mockScrollToIndex.mockReset();

    const detail = { nodeId: "content_2", handled: false };
    act(() => {
      window.dispatchEvent(
        new CustomEvent(SELECTED_TEXT_TARGET_REVEAL_EVENT, { detail }),
      );
    });

    expect(detail.handled).toBe(true);
    expect(collapseKeys()).toEqual(['["run-entries"]']);
    // 立即跳到运行分组，避免和引用自身的居中滚动互相打架。
    expect(mockScrollToIndex).toHaveBeenCalledWith({
      index: 1,
      behavior: "auto",
      align: "center",
    });

    // 不属于当前时间线的节点不认领，交给引用自己的兜底。
    const unknown = { nodeId: "content-missing", handled: false };
    act(() => {
      window.dispatchEvent(
        new CustomEvent(SELECTED_TEXT_TARGET_REVEAL_EVENT, { detail: unknown }),
      );
    });
    expect(unknown.handled).toBe(false);
  });

  describe("text search", () => {
    const mockWaitForHighlight = waitForCurrentThenHighlightAll as jest.Mock;

    function renderTextSearchStage() {
      act(() => {
        root.render(
          React.createElement(
            TimelineTextSearchProvider,
            null,
            React.createElement(TextSearchHarness),
          ),
        );
      });
    }

    /** 打开搜索并输入命中多个节点的关键词。 */
    function searchFor(query: string) {
      renderTextSearchStage();
      act(() => textSearchHandle?.openSearch());
      act(() => textSearchHandle?.setQuery(query));
    }

    /** 用新时间线数据重渲染，模拟流式追加内容。 */
    function pushTimeline(texts: string[]) {
      mockState = { ...createTextSearchState(texts), streaming: true };
      mockStateRef.current = mockState;
      renderTextSearchStage();
    }

    beforeEach(() => {
      textSearchHandle = null;
      mockWaitForHighlight.mockClear();
      mockScrollToIndex.mockReset();
    });

    it("reveals the first match once the query yields hits", () => {
      searchFor("hello");

      expect(mockScrollToIndex).toHaveBeenCalledWith({
        index: 0,
        behavior: "smooth",
        align: "center",
      });
      expect(mockWaitForHighlight).toHaveBeenCalledTimes(1);
    });

    it("keeps the viewport while streamed content lands on other nodes", () => {
      mockState = createTextSearchState(["hello one", "hello two"]);
      mockStateRef.current = mockState;
      searchFor("hello");
      mockScrollToIndex.mockReset();
      mockWaitForHighlight.mockClear();

      // 流式追加的节点不含命中词：时间线数据变了，但当前命中位置没变。
      pushTimeline(["hello one", "hello two", "unrelated streamed text"]);

      expect(textSearchHandle?.total).toBe(2);
      expect(textSearchHandle?.activeIndex).toBe(0);
      expect(mockScrollToIndex).not.toHaveBeenCalled();
      expect(mockWaitForHighlight).not.toHaveBeenCalled();
    });

    it("keeps the active match when streaming adds more hits", () => {
      mockState = createTextSearchState(["hello one", "hello two"]);
      mockStateRef.current = mockState;
      searchFor("hello");
      act(() => textSearchHandle?.goNext());
      expect(textSearchHandle?.activeIndex).toBe(1);
      expect(mockScrollToIndex).toHaveBeenCalledWith({
        index: 1,
        behavior: "smooth",
        align: "center",
      });
      mockScrollToIndex.mockReset();
      mockWaitForHighlight.mockClear();

      // 新增命中把 total 抬到 3，不能因此把当前命中退回第一条。
      pushTimeline(["hello one", "hello two", "hello three"]);

      expect(textSearchHandle?.total).toBe(3);
      expect(textSearchHandle?.activeIndex).toBe(1);
      expect(mockScrollToIndex).not.toHaveBeenCalled();
      expect(mockWaitForHighlight).not.toHaveBeenCalled();
    });

    it("still reveals the next match when the user moves between hits", () => {
      mockState = createTextSearchState(["hello one", "hello two"]);
      mockStateRef.current = mockState;
      searchFor("hello");
      mockScrollToIndex.mockReset();
      mockWaitForHighlight.mockClear();

      act(() => textSearchHandle?.goNext());

      expect(mockScrollToIndex).toHaveBeenCalledWith({
        index: 1,
        behavior: "smooth",
        align: "center",
      });
      expect(mockWaitForHighlight).toHaveBeenCalledWith(
        "u2",
        "hello",
        expect.any(Set),
        "u2",
        1,
      );
    });
  });
});
