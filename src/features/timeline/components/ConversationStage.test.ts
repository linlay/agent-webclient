import React from "react";
import { linkResponse } from "@/shared/data/api/linkIdentity";
import { buildWorkerRows } from "@/features/workers/lib/workerListFormatter";
import type { Agent } from "@/features/agents/lib/agentState";
import { renderToStaticMarkup } from "react-dom/server";
import { createInitialState } from "@/app/state/AppContext";
import type { TaskItemMeta } from "@/features/tasks/lib/tasksState";
import type { TimelineNode } from "@/features/timeline/lib/timelineState";
import type { WorkerConversationRow, WorkerRow } from "@/features/workers/lib/workerState";
import {
  buildTimelineAgentOptions,
  ConnectedConversationStage,
  dispatchTimelineAgentSwitch,
  filterTimelineAgentOptions,
  shouldEnableQueryAnchors,
  TimelineAgentSwitcher,
} from "@/features/timeline/components/ConnectedConversationStage";

jest.mock("@/features/transport/hooks/useRealtimeTransport", () => ({
  useRunTransport: () => ({ steer: jest.fn() }),
}));

let mockGreeting = "";
jest.mock("@/features/agents/hooks/useAgentWelcome", () => ({
  useAgentWelcome: () => ({ greeting: mockGreeting }),
}));

const mockOnFeedback = jest.fn();
const mockDeriveChatAction = { isDisabled: jest.fn(() => false), execute: jest.fn() };
type QueryActionMenu = {
  onClick: (info: { key: string }) => void;
  items: Array<{ key: string; label: React.ReactNode }>;
};
const mockQueryActionMenus: QueryActionMenu[] = [];

let mockCurrentWorker: {
  key: string;
  type: "agent" | "team";
  sourceId: string;
  displayName: string;
  role: string;
  raw: Record<string, unknown> | null;
  row: WorkerRow;
  relatedChats: WorkerConversationRow[];
} | null = null;
const mockUseAgentSkillsQuery = jest.fn(() => ({
  data: null,
  status: "idle",
}));

jest.mock("@/app/state/AppContext", () => {
  const actual = jest.requireActual("@/app/state/AppContext");
  return {
    ...actual,
    useAppState: jest.fn(),
    useAppDispatch: jest.fn(),
  };
});

jest.mock("@/features/workers/lib/currentWorker", () => ({
  resolveCurrentWorkerSummary: () => mockCurrentWorker,
}));

jest.mock("@/shared/data/query/queries", () => ({
  useAgentSkillsQuery: (...args: unknown[]) => mockUseAgentSkillsQuery(...args),
}));

jest.mock("react-virtuoso", () => {
  const React = require("react");
  const Virtuoso = React.forwardRef((props: any, ref: any) => {
    React.useImperativeHandle(ref, () => ({
      getState: (callback: (snapshot: unknown) => void) =>
        callback({ ranges: [], scrollTop: 0 }),
      scrollBy: jest.fn(),
      scrollToIndex: jest.fn(),
    }));
    const Item = props.components?.Item || "div";
    const Footer = props.components?.Footer;
    return React.createElement(
      "div",
      { className: props.className, id: props.id },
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
      Footer ? React.createElement(Footer) : null,
    );
  });
  return { Virtuoso };
});

jest.mock("@/shared/icons/agent", () => ({
  AgentIcon: () => React.createElement("span", { className: "agent-icon" }, "agent-icon"),
}));

jest.mock("@/features/timeline/components/TimelineRow", () => ({
  TimelineRow: (props: { node?: { text?: string; id?: string }; toolGroup?: { key?: string }; metaNode?: React.ReactNode }) =>
    React.createElement(
      "div",
      {
        "data-testid": "timeline-row",
        "data-node-id": props.node?.id || "",
        "data-tool-key": props.toolGroup?.key || "",
      },
      props.node?.text || "timeline-row",
      props.metaNode,
    ),
  formatTimelineTime: jest.fn(() => ({ short: "", full: "" })),
}));

jest.mock("antd", () => {
  const actual = jest.requireActual("antd");
  const React = require("react");
  return {
    ...actual,
    Dropdown: ({ children, menu }: { children: React.ReactNode; menu?: QueryActionMenu }) => {
      if (menu) mockQueryActionMenus.push(menu);
      return React.createElement(React.Fragment, null, children);
    },
    Popover: ({ children, content, open }: any) =>
      React.createElement(
        "span",
        null,
        children,
        open ? (typeof content === "function" ? content() : content) : null,
      ),
  };
});

const { useAppState, useAppDispatch } = jest.requireMock(
  "@/app/state/AppContext",
) as {
  useAppState: jest.Mock;
  useAppDispatch: jest.Mock;
};
const { formatTimelineTime: mockFormatTimelineTime } = jest.requireMock(
  "@/features/timeline/components/TimelineRow",
) as {
  formatTimelineTime: jest.Mock;
};

const globalWithStorage = globalThis as typeof globalThis & {
  CustomEvent?: typeof CustomEvent;
  window?: {
    dispatchEvent: jest.Mock;
    location: {
      pathname: string;
      search: string;
    };
  };
  localStorage?: {
    getItem: jest.Mock;
    setItem: jest.Mock;
    removeItem: jest.Mock;
  };
};

function createTimelineMap(nodes: TimelineNode[]): Map<string, TimelineNode> {
  return new Map(nodes.map((node) => [node.id, node]));
}

function createAgentWorkerRow(overrides: Partial<WorkerRow> = {}): WorkerRow {
  const sourceId = overrides.sourceId || "xiao-zhai";
  return {
    key: `agent:${sourceId}`,
    type: "agent",
    agentType: "agent",
    sourceId,
    displayName: "小宅",
    role: "生活助理",
    teamAgentLabels: [],
    latestChatId: "",
    latestRunId: "",
    latestUpdatedAt: 0,
    latestChatName: "",
    latestRunContent: "",
    hasHistory: false,
    latestRunSortValue: -1,
    searchText: `${sourceId} 小宅 生活助理`,
    ...overrides,
  };
}

describe("ConversationStage", () => {
  const originalLocalStorage = globalWithStorage.localStorage;
  const originalWindow = globalWithStorage.window;
  const originalCustomEvent = globalWithStorage.CustomEvent;

  beforeEach(() => {
    mockGreeting = "";
    mockCurrentWorker = null;
    mockQueryActionMenus.length = 0;
    mockDeriveChatAction.isDisabled.mockReset().mockReturnValue(false);
    mockDeriveChatAction.execute.mockReset();
    mockUseAgentSkillsQuery.mockReset();
    mockUseAgentSkillsQuery.mockReturnValue({ data: null, status: "idle" });
    mockFormatTimelineTime.mockReturnValue({ short: "", full: "" });
    globalWithStorage.window = {
      dispatchEvent: jest.fn(() => true),
      location: {
        pathname: "/",
        search: "?lang=zh-CN",
      },
    };
    globalWithStorage.CustomEvent = class TestCustomEvent<T = unknown> extends Event {
      detail: T;

      constructor(type: string, init?: CustomEventInit<T>) {
        super(type);
        this.detail = init?.detail as T;
      }
    } as typeof CustomEvent;
    globalWithStorage.localStorage = {
      getItem: jest.fn(() => null),
      setItem: jest.fn(),
      removeItem: jest.fn(),
    };
    useAppDispatch.mockReturnValue(jest.fn());
  });

  afterAll(() => {
    if (originalWindow) {
      globalWithStorage.window = originalWindow;
    } else {
      delete globalWithStorage.window;
    }
    if (originalCustomEvent) {
      globalWithStorage.CustomEvent = originalCustomEvent;
    } else {
      delete globalWithStorage.CustomEvent;
    }
    if (originalLocalStorage) {
      globalWithStorage.localStorage = originalLocalStorage;
      return;
    }
    delete globalWithStorage.localStorage;
  });

  it("shares the main message list with rooms without rendering a private timeline or run controls", () => {
    const query: TimelineNode = { id: "private", kind: "message", role: "user", text: "private draft", ts: 100 };
    useAppState.mockReturnValue({
      ...createInitialState(), chatId: "coincident-id",
      timelineNodes: createTimelineMap([query]), timelineOrder: [query.id],
    });
    const html = renderToStaticMarkup(React.createElement(ConnectedConversationStage, {
      onFeedback: mockOnFeedback, deriveChatAction: mockDeriveChatAction, surfaceMode: "main",
      mainChat: { mode: "work", kind: "group", group: {
        key: "alice-room", room: { chatId: "coincident-id", title: "Project", ownerId: "alice", unread: false },
        user: "alice", canMention: true, members: [], loaded: true, failed: false, older: false,
        loadingOlder: false, firstIndex: 100, close: jest.fn(), onExit: jest.fn(),
        earlier: jest.fn(), followOutput: () => false, onBottomChange: jest.fn(),
        posts: [{ id: 5, requestId: "msg", senderName: "Bob", senderId: "user2", message: "shared message", updatedAt: 100 }],
      } },
    }));
    expect(html).toContain('id="messages"');
    expect(html).toContain('class="conversation-stage-item"');
    expect(html).toContain("shared message");
    expect(html).toContain("Bob");
    expect(html).not.toContain("private draft");
    expect(mockQueryActionMenus).toHaveLength(0);
  });

  it("enables query anchors only when the scroll area is wide enough", () => {
    expect(shouldEnableQueryAnchors(959)).toBe(false);
    expect(shouldEnableQueryAnchors(960)).toBe(true);
    expect(shouldEnableQueryAnchors(998)).toBe(true);
  });

  // Virtuoso 只按条目 offsetHeight 记账；条目根内容的 margin 必须留在条目盒子里，
  // 否则 scrollToIndex(LAST, end) 贴底会停在真实底部之上（滚到底又往上跳）。
  it("wraps every virtual item in its own formatting context", () => {
    const row = createAgentWorkerRow();
    mockCurrentWorker = { ...row, raw: null, row, relatedChats: [] };
    const query: TimelineNode = {
      id: "user_1", kind: "message", role: "user", text: "hi", ts: 100,
    };
    useAppState.mockReturnValue({
      ...createInitialState(),
      chatId: "chat_1",
      workerSelectionKey: row.key,
      timelineNodes: createTimelineMap([query]),
      timelineOrder: [query.id],
    });

    const html = renderToStaticMarkup(
      React.createElement(ConnectedConversationStage, {
        onFeedback: mockOnFeedback, deriveChatAction: mockDeriveChatAction, surfaceMode: "main",
      }),
    );

    expect(html).toContain('class="conversation-stage-item"');
  });

  describe("query resend actions", () => {
    const references = [
      { type: "file", id: "file_1", name: "note.txt", url: "@chat/docs/note.txt" },
      { type: "skill", id: "skill_1" },
    ];

    beforeEach(() => {
      const row = createAgentWorkerRow();
      mockCurrentWorker = { ...row, raw: null, row, relatedChats: [] };
      const query: TimelineNode = {
        id: "user_1", kind: "message", role: "user", text: "请再回答一次",
        ts: 100, references,
      };
      useAppState.mockReturnValue({
        ...createInitialState(),
        chatId: "source_chat",
        workerSelectionKey: row.key,
        timelineNodes: createTimelineMap([query]),
        timelineOrder: [query.id],
      });
    });

    function clickQueryAction(key: string) {
      const menu = mockQueryActionMenus.find((candidate) =>
        candidate.items.some((item) => item.key === key),
      );
      expect(menu).toBeDefined();
      menu!.onClick({ key });
    }

    it.each(["main", "copilot"] as const)(
      "starts a new conversation before resending from %s while ordinary resend keeps the current chat",
      (surfaceMode) => {
        renderToStaticMarkup(React.createElement(ConnectedConversationStage, {
          onFeedback: mockOnFeedback, deriveChatAction: mockDeriveChatAction, surfaceMode,
        }));
        const dispatchEvent = globalWithStorage.window!.dispatchEvent;

        clickQueryAction("resend");
        expect(dispatchEvent.mock.calls.map(([event]) => ({ type: event.type, detail: event.detail })))
          .toEqual([{
            type: "agent:send-message",
            detail: { message: "请再回答一次", references },
          }]);
        dispatchEvent.mockClear();

        clickQueryAction("resendInNewChat");
        expect(dispatchEvent.mock.calls.map(([event]) => ({ type: event.type, detail: event.detail })))
          .toEqual([
            {
              type: "agent:start-new-conversation",
              detail: {
                agentKey: "xiao-zhai", preserveWorkerContext: true, focusComposerOnComplete: false,
              },
            },
            {
              type: "agent:send-message",
              detail: {
                agentKey: "xiao-zhai", message: "请再回答一次",
                references: [
                  { ...references[0], url: "/api/resource?file=source_chat%2Fdocs%2Fnote.txt" },
                  references[1],
                ],
              },
            },
          ]);
      },
    );

    it("uses the prepared route callback for an Agent chat resend", () => {
      const onResendInNewChat = jest.fn();
      renderToStaticMarkup(React.createElement(ConnectedConversationStage, {
        onFeedback: mockOnFeedback, deriveChatAction: mockDeriveChatAction,
        surfaceMode: "agent", onResendInNewChat,
      }));

      clickQueryAction("resendInNewChat");
      expect(onResendInNewChat).toHaveBeenCalledTimes(1);
      expect(onResendInNewChat).toHaveBeenCalledWith("请再回答一次", { references });
      expect(globalWithStorage.window!.dispatchEvent).not.toHaveBeenCalled();
    });
  });

  it.each([false, true])("renders the completed run action with injected disabled=%s", (disabled) => {
    mockDeriveChatAction.isDisabled.mockReturnValue(disabled);
    const state = createInitialState();
    const queryAt = 1_700_000_000_000;
    mockFormatTimelineTime.mockReturnValue({
      short: "今天 11:04",
      full: "2026/09/07 11:04",
    });
    const nodes: TimelineNode[] = [
      {
        id: "user_1",
        kind: "message",
        role: "user",
        text: "hi",
        ts: queryAt,
      },
      {
        id: "content_1",
        kind: "content",
        role: "assistant",
        text: "answer",
        ts: queryAt + 30_000,
      },
    ];
    useAppState.mockReturnValue({
      ...state,
      chatId: "chat_1",
      events: [
        { type: "request.query", timestamp: queryAt },
        {
          type: "run.complete",
          timestamp: queryAt + 61_000,
          runId: "run_1",
        },
      ],
      timelineNodes: createTimelineMap(nodes),
      timelineOrder: nodes.map((node) => node.id),
    });

    const html = renderToStaticMarkup(
      React.createElement(ConnectedConversationStage, { onFeedback: mockOnFeedback, deriveChatAction: mockDeriveChatAction, surfaceMode: "main" }),
    );

    expect(html).toContain("aria-label=\"派生新对话\"");
    expect(html).toContain("material-symbol-fork-chat");
    expect(html).toContain("耗时 1分1秒");
    expect(html.indexOf('data-material-icon="thumb_down"')).toBeLessThan(
      html.indexOf('data-material-icon="fork_chat"'),
    );
    const deriveButton = html.match(/<button\b[^>]*aria-label="派生新对话"[^>]*>/)?.[0];
    expect(deriveButton).toBeDefined();
    expect(deriveButton?.includes('disabled=""')).toBe(disabled);
    expect(mockDeriveChatAction.isDisabled).toHaveBeenCalledWith("run_1");
  });

  it.each(["run.complete", "run.cancel", "run.error"])("only offers read aloud for a successful answer (%s)", type => {
    const state = createInitialState();
    const nodes: TimelineNode[] = [
      { id: "user", kind: "message", role: "user", text: "hello", ts: 100, runId: "run" },
      { id: "answer", kind: "content", role: "assistant", contentId: "answer", text: "正文", ts: 150, runId: "run" },
    ];
    state.voiceChat.capabilities = {
      enabled: false, voices: [], readAloud: {
        enabled: true, version: 1, websocketPath: "/api/voice/read-aloud/ws",
        sampleRate: 24000, cacheBytes: 8388608, timeoutMs: 15000,
      },
    } as typeof state.voiceChat.capabilities;
    useAppState.mockReturnValue({
      ...state, chatId: "chat", events: [
        { type: "request.query", runId: "run", timestamp: 100 },
        { type, runId: "run", timestamp: 200 },
      ], timelineNodes: createTimelineMap(nodes), timelineOrder: nodes.map(node => node.id),
    });
    const original = Object.getOwnPropertyDescriptor(globalThis, "AudioContext");
    Object.defineProperty(globalThis, "AudioContext", { configurable: true, value: class {} });
    try {
      const html = renderToStaticMarkup(React.createElement(ConnectedConversationStage, {
        onFeedback: mockOnFeedback, deriveChatAction: mockDeriveChatAction, surfaceMode: "main",
      }));
      if (type === "run.complete") {
        expect(html).toContain('aria-label="朗读"');
        expect(html.indexOf('data-material-icon="thumb_down"')).toBeLessThan(html.indexOf('data-material-icon="volume_up"'));
        expect(html.indexOf('data-material-icon="volume_up"')).toBeLessThan(html.indexOf('data-material-icon="fork_chat"'));
      } else {
        expect(html).not.toContain('aria-label="朗读"');
      }
    } finally {
      if (original) Object.defineProperty(globalThis, "AudioContext", original);
      else Reflect.deleteProperty(globalThis, "AudioContext");
    }
  });

  it("renders one animated anchor line for each request query item", () => {
    const state = createInitialState();
    const nodes: TimelineNode[] = [
      { id: "user_1", kind: "message", role: "user", text: "hi", ts: 100 },
      {
        id: "content_1",
        kind: "content",
        role: "assistant",
        text: "answer",
        ts: 130,
      },
      { id: "user_2", kind: "message", role: "user", text: "next", ts: 200 },
      {
        id: "content_2",
        kind: "content",
        role: "assistant",
        text: "next answer",
        ts: 230,
      },
    ];
    useAppState.mockReturnValue({
      ...state,
      chatId: "chat_anchors",
      events: [
        { type: "request.query", timestamp: 100 },
        { type: "run.complete", timestamp: 180 },
        { type: "request.query", timestamp: 200 },
        { type: "run.complete", timestamp: 280 },
      ],
      timelineNodes: createTimelineMap(nodes),
      timelineOrder: nodes.map((node) => node.id),
    });

    const html = renderToStaticMarkup(
      React.createElement(ConnectedConversationStage, { onFeedback: mockOnFeedback, deriveChatAction: mockDeriveChatAction, surfaceMode: "main" }),
    );

    expect(html).toContain("timeline-query-anchor-row");
    expect(html).toContain("id=\"query-user_1\"");
    expect(html).toContain("data-query-anchor-id=\"query-user_1\"");
    expect(html).toContain("id=\"query-user_2\"");
    expect(html).toContain("data-query-anchor-id=\"query-user_2\"");
    expect(html.match(/timeline-query-anchor-row/g)).toHaveLength(2);
    expect(html).toContain("hi");
    expect(html).toContain("answer");
    expect(html).toContain("next");
    expect(html).toContain("next answer");
    expect(html).not.toContain("timeline-query-anchor-lines");
    expect(html).not.toContain("query-content_1");
    expect(html).not.toContain("query-content_2");
  });

  it("does not render query anchors for non-query timeline nodes", () => {
    const state = createInitialState();
    const nodes: TimelineNode[] = [
      {
        id: "steer_1",
        kind: "message",
        role: "user",
        messageVariant: "steer",
        text: "/steer",
        ts: 100,
      },
      {
        id: "content_1",
        kind: "content",
        role: "assistant",
        text: "answer",
        ts: 130,
      },
      {
        id: "tool_1",
        kind: "tool",
        toolName: "read_file",
        toolLabel: "Read File",
        text: "tool",
        ts: 150,
      },
    ];
    useAppState.mockReturnValue({
      ...state,
      chatId: "chat_no_anchors",
      events: [],
      timelineNodes: createTimelineMap(nodes),
      timelineOrder: nodes.map((node) => node.id),
    });

    const html = renderToStaticMarkup(
      React.createElement(ConnectedConversationStage, { onFeedback: mockOnFeedback, deriveChatAction: mockDeriveChatAction, surfaceMode: "main" }),
    );

    expect(html).not.toContain("timeline-query-anchor-rail");
    expect(html).not.toContain("timeline-query-anchor-row");
    expect(html).not.toContain("timeline-query-anchor-line");
    expect(html).not.toContain("data-query-anchor-id");
  });

  it("renders task group header and keeps task body collapsed by default", () => {
    const state = createInitialState();
    const nodes: TimelineNode[] = [
      { id: "user_1", kind: "message", role: "user", text: "hi", ts: 100 },
      {
        id: "content_1",
        kind: "content",
        text: "answer",
        taskId: "task_1",
        taskName: "Main agent task",
        taskGroupId: "group_1",
        subAgentKey: "",
        ts: 130,
      },
    ];
    const taskItemsById = new Map<string, TaskItemMeta>([
      ["task_1", {
        taskId: "task_1",
        taskName: "Main agent task",
        taskGroupId: "group_1",
        subAgentKey: "",
        runId: "run_1",
        status: "completed",
        startedAt: 110,
        endedAt: 180,
        durationMs: 70,
        updatedAt: 180,
        error: "",
      }],
    ]);
    useAppState.mockReturnValue({
      ...state,
      chatId: "chat_task_group",
      events: [
        { type: "request.query", timestamp: 100 },
        { type: "run.complete", timestamp: 200 },
      ],
      timelineNodes: createTimelineMap(nodes),
      timelineOrder: nodes.map((node) => node.id),
      taskItemsById,
    });

    const html = renderToStaticMarkup(
      React.createElement(ConnectedConversationStage, { onFeedback: mockOnFeedback, deriveChatAction: mockDeriveChatAction, surfaceMode: "main" }),
    );

    expect(html).toContain("timeline-task-group-header");
    expect(html).toContain("Main agent task");
    expect(html).toContain("已完成");
    expect(html).toContain("70毫秒");
    expect(html).toContain("aria-expanded=\"false\"");
    expect(html).not.toContain("Running 1 agents");
    expect(html).not.toContain("timeline-task-group-body");
  });

  it("renders sub-agent task nodes as collapsed task groups", () => {
    const state = createInitialState();
    const nodes: TimelineNode[] = [
      { id: "user_1", kind: "message", role: "user", text: "hi", ts: 100 },
      {
        id: "content_1",
        kind: "content",
        text: "child answer",
        taskId: "task_1",
        taskName: "Sub agent task",
        taskGroupId: "group_1",
        subAgentKey: "subagent_1",
        ts: 130,
      },
    ];
    const taskItemsById = new Map<string, TaskItemMeta>([
      ["task_1", {
        taskId: "task_1",
        taskName: "Sub agent task",
        taskGroupId: "group_1",
        subAgentKey: "subagent_1",
        runId: "run_1",
        status: "completed",
        startedAt: 110,
        endedAt: 180,
        durationMs: 70,
        updatedAt: 180,
        error: "",
      }],
    ]);
    useAppState.mockReturnValue({
      ...state,
      chatId: "chat_subagent_task_group",
      agents: [{ key: "subagent_1", name: "小智" }],
      events: [
        { type: "request.query", timestamp: 100 },
        { type: "run.complete", timestamp: 200 },
      ],
      timelineNodes: createTimelineMap(nodes),
      timelineOrder: nodes.map((node) => node.id),
      taskItemsById,
    });

    const html = renderToStaticMarkup(
      React.createElement(ConnectedConversationStage, { onFeedback: mockOnFeedback, deriveChatAction: mockDeriveChatAction, surfaceMode: "main" }),
    );

    expect(html).toContain("timeline-task-group-header");
    expect(html).toContain("agent-icon");
    expect(html).toContain("小智");
    expect(html).toContain("Sub agent task");
    expect(html).toContain("已完成");
    expect(html).not.toContain("Running 1 agents");
  });

  it("can hide the empty-state prompt for compact shells", () => {
    const state = createInitialState();
    useAppState.mockReturnValue({
      ...state,
      timelineNodes: new Map(),
      timelineOrder: [],
    });

    const html = renderToStaticMarkup(
      React.createElement(ConnectedConversationStage, { onFeedback: mockOnFeedback, deriveChatAction: mockDeriveChatAction,
        surfaceMode: "main",
        showEmptyState: false,
      }),
    );

    expect(html).toContain("conversation-stage");
    expect(html).not.toContain("timeline-empty");
    expect(html).not.toContain("今天有什么可以帮您");
  });

  it("renders the empty-state agent switch trigger with a subtle arrow", () => {
    const state = createInitialState();
    const currentRow = createAgentWorkerRow();
    const nextRow = createAgentWorkerRow({
      key: "agent:researcher",
      sourceId: "researcher",
      displayName: "小研",
      role: "研究员",
      searchText: "researcher 小研 研究员",
    });
    mockCurrentWorker = {
      key: currentRow.key,
      type: "agent",
      sourceId: currentRow.sourceId,
      displayName: currentRow.displayName,
      role: currentRow.role,
      raw: null,
      row: currentRow,
      relatedChats: [],
    };
    useAppState.mockReturnValue({
      ...state,
      agents: [
        { key: "xiao-zhai", name: "小宅", role: "生活助理" },
        { key: "researcher", name: "小研", role: "研究员" },
      ],
      workerRows: [currentRow, nextRow],
      workerIndexByKey: new Map([
        [currentRow.key, currentRow],
        [nextRow.key, nextRow],
      ]),
      workerSelectionKey: currentRow.key,
      timelineNodes: new Map(),
      timelineOrder: [],
    });

    const html = renderToStaticMarkup(
      React.createElement(ConnectedConversationStage, { onFeedback: mockOnFeedback, deriveChatAction: mockDeriveChatAction, surfaceMode: "main" }),
    );

    expect(html).toContain("timeline-empty");
    expect(html).toContain("timeline-agent-switcher-trigger");
    expect(html).toContain("小宅");
    expect(html).not.toContain("keyboard_arrow_down");
    expect(html).toContain("与 ");
    expect(html).toContain(" 对话");

    mockGreeting = "今天想和${agent}一起做点什么？";
    const custom = renderToStaticMarkup(
      React.createElement(ConnectedConversationStage, { onFeedback: mockOnFeedback, deriveChatAction: mockDeriveChatAction, surfaceMode: "main" }),
    );
    expect(custom).toContain("今天想和");
    expect(custom).toContain("一起做点什么？");
    expect(custom).toContain("timeline-agent-switcher-trigger");
    expect(custom).toContain("timeline-agent-switcher-trigger-name");
    expect(custom).not.toContain("keyboard_arrow_down");
    expect(custom).toContain("小宅");
    expect(custom).not.toContain("${agent}");
  });

  it("falls back to the static empty-state copy when there is no alternate agent", () => {
    const state = createInitialState();
    const currentRow = createAgentWorkerRow();
    mockCurrentWorker = {
      key: currentRow.key,
      type: "agent",
      sourceId: currentRow.sourceId,
      displayName: currentRow.displayName,
      role: currentRow.role,
      raw: null,
      row: currentRow,
      relatedChats: [],
    };
    useAppState.mockReturnValue({
      ...state,
      agents: [{ key: "xiao-zhai", name: "小宅", role: "生活助理" }],
      workerRows: [currentRow],
      workerIndexByKey: new Map([[currentRow.key, currentRow]]),
      workerSelectionKey: currentRow.key,
      timelineNodes: new Map(),
      timelineOrder: [],
    });

    const html = renderToStaticMarkup(
      React.createElement(ConnectedConversationStage, { onFeedback: mockOnFeedback, deriveChatAction: mockDeriveChatAction, surfaceMode: "main" }),
    );

    expect(html.replace(/<[^>]*>/g, "").replaceAll("agent-icon", "")).toContain("与 小宅 对话");
    expect(html).toContain("timeline-empty-agent-identity");
    expect(html).toContain("agent-icon");
    expect(html).not.toContain("timeline-agent-switcher-trigger");
  });
  it("shows the configured greeting instead of the default heading", () => {
    mockGreeting = "今天想做点什么？";
    const state = createInitialState();
    const currentRow = createAgentWorkerRow();
    mockCurrentWorker = {
      key: currentRow.key,
      type: "agent",
      sourceId: currentRow.sourceId,
      displayName: currentRow.displayName,
      role: currentRow.role,
      raw: null,
      row: currentRow,
      relatedChats: [],
    };
    useAppState.mockReturnValue({
      ...state,
      agents: [{ key: "xiao-zhai", name: "小宅", role: "生活助理" }],
      workerRows: [currentRow],
      workerIndexByKey: new Map([[currentRow.key, currentRow]]),
      workerSelectionKey: currentRow.key,
      timelineNodes: new Map(),
      timelineOrder: [],
    });

    const html = renderToStaticMarkup(
      React.createElement(ConnectedConversationStage, { onFeedback: mockOnFeedback, deriveChatAction: mockDeriveChatAction, surfaceMode: "main" }),
    );

    expect(html).toContain("今天想做点什么？");
    expect(html).not.toContain("与 小宅 对话");
    expect(html).not.toContain("timeline-agent-switcher-trigger");
  });
  it.each([
    ["${agent}与你一起工作", "小宅与你一起工作"],
    ["今天想和${agent}一起做点什么？", "今天想和小宅一起做点什么？"],
    ["${agent}和${agent}", "小宅和小宅"],
    ["未知 ${other} <script>text</script>", "未知 ${other} &lt;script&gt;text&lt;/script&gt;"],
  ])("renders greeting tokens as text without alternative agents: %s", (template, expected) => {
    mockGreeting = template;
    const state = createInitialState();
    const currentRow = createAgentWorkerRow();
    mockCurrentWorker = {
      key: currentRow.key,
      type: "agent",
      sourceId: currentRow.sourceId,
      displayName: currentRow.displayName,
      role: currentRow.role,
      raw: null,
      row: currentRow,
      relatedChats: [],
    };
    useAppState.mockReturnValue({
      ...state,
      agents: [{ key: "xiao-zhai", name: "小宅", role: "生活助理" }],
      workerRows: [currentRow],
      workerIndexByKey: new Map([[currentRow.key, currentRow]]),
      workerSelectionKey: currentRow.key,
      timelineNodes: new Map(),
      timelineOrder: [],
    });

    const html = renderToStaticMarkup(
      React.createElement(ConnectedConversationStage, { onFeedback: mockOnFeedback, deriveChatAction: mockDeriveChatAction, surfaceMode: "main" }),
    );

    expect(html.replace(/<[^>]*>/g, "").replaceAll("agent-icon", "")).toContain(expected);
    expect(html).not.toContain("${agent}");
    expect(html).not.toContain("与 小宅 对话");
    expect(html).not.toContain("timeline-agent-switcher-trigger");
  });

  it("shows separate New Chat options for the local and Cloud Bot zenmi", () => {
    const agents = linkResponse("/api/agents", [
      { key: "zenmi", name: "小宅", deviceName: "Local Desktop" },
      { key: "zenmi", name: "小宅", source: "remote", deviceId: "2a", deviceName: "Cloud Bot" },
      { key: "botLumi", name: "露米", source: "remote", deviceId: "2a", deviceName: "Cloud Bot" },
    ]) as Agent[];
    const workerRows = buildWorkerRows({ agents, chats: [] });
    const options = buildTimelineAgentOptions({ agents, workerRows, currentWorker: null });
    expect(options.map(({ key, name }) => [key, name])).toEqual([
      ["zenmi", "小宅"], ["~2a~zenmi", "小宅 @Cloud Bot"], ["~2a~botLumi", "露米 @Cloud Bot"],
    ]);
  });

  it("filters the agent switch menu by role and renders the empty result", () => {
    const currentRow = createAgentWorkerRow();
    const options = buildTimelineAgentOptions({
      agents: [
        { key: "xiao-zhai", name: "小宅", role: "生活助理" },
        { key: "researcher", name: "小研", role: "研究员" },
      ],
      workerRows: [
        currentRow,
        createAgentWorkerRow({
          key: "agent:researcher",
          sourceId: "researcher",
          displayName: "小研",
          role: "研究员",
          searchText: "researcher 小研 研究员",
        }),
      ],
      currentWorker: {
        key: currentRow.key,
        type: "agent",
        sourceId: currentRow.sourceId,
        displayName: currentRow.displayName,
        role: currentRow.role,
        raw: null,
        row: currentRow,
        relatedChats: [],
      },
    });

    expect(filterTimelineAgentOptions(options, "研究员").map((item) => item.key)).toEqual([
      "researcher",
    ]);

    const matchedHtml = renderToStaticMarkup(
      React.createElement(TimelineAgentSwitcher, {
        currentWorker: {
          key: currentRow.key,
          type: "agent",
          sourceId: currentRow.sourceId,
          displayName: currentRow.displayName,
          role: currentRow.role,
          raw: null,
          row: currentRow,
          relatedChats: [],
        },
        options,
        initialOpen: true,
        initialSearchText: "研究员",
      }),
    );
    expect(matchedHtml).toContain("timeline-agent-switcher-menu");
    expect(matchedHtml).toContain("小研");
    expect(matchedHtml).toContain("研究员");
    expect(matchedHtml).not.toContain("生活助理</span>");

    const emptyHtml = renderToStaticMarkup(
      React.createElement(TimelineAgentSwitcher, {
        currentWorker: {
          key: currentRow.key,
          type: "agent",
          sourceId: currentRow.sourceId,
          displayName: currentRow.displayName,
          role: currentRow.role,
          raw: null,
          row: currentRow,
          relatedChats: [],
        },
        options,
        initialOpen: true,
        initialSearchText: "不存在",
      }),
    );
    expect(emptyHtml).toContain("没有匹配的智能体");
  });

  it("sets hideRole true for coder and kbase agents in buildTimelineAgentOptions", () => {
    const currentRow = createAgentWorkerRow();
    // NB: agents in the fallback list need mode/type to signal coder/kbase.
    const options = buildTimelineAgentOptions({
      agents: [
        { key: "coder-1", name: "Coder", mode: "CODER" },
        { key: "kbase-1", name: "KB", mode: "KBASE" },
        { key: "normal", name: "Normal", role: "角色" },
      ],
      workerRows: [
        createAgentWorkerRow({
          key: "agent:coder-1",
          sourceId: "coder-1",
          displayName: "Coder",
          agentType: "coder",
          role: "不该显示",
          searchText: "coder-1 Coder",
        }),
        createAgentWorkerRow({
          key: "agent:kbase-1",
          sourceId: "kbase-1",
          displayName: "KB",
          agentType: "kbase",
          role: "不该显示",
          searchText: "kbase-1 KB",
        }),
        createAgentWorkerRow({
          key: "agent:normal",
          sourceId: "normal",
          displayName: "Normal",
          agentType: "agent",
          role: "角色",
          searchText: "normal Normal 角色",
        }),
      ],
      currentWorker: {
        key: currentRow.key,
        type: "agent",
        sourceId: currentRow.sourceId,
        displayName: currentRow.displayName,
        role: currentRow.role,
        raw: null,
        row: currentRow,
        relatedChats: [],
      },
    });

    const coderOption = options.find((o) => o.key === "coder-1");
    expect(coderOption?.hideRole).toBe(true);

    const kbaseOption = options.find((o) => o.key === "kbase-1");
    expect(kbaseOption?.hideRole).toBe(true);

    const normalOption = options.find((o) => o.key === "normal");
    expect(normalOption?.hideRole).toBeFalsy();

    // rendering: coder agent should not render the role span
    const html = renderToStaticMarkup(
      React.createElement(TimelineAgentSwitcher, {
        currentWorker: {
          key: currentRow.key,
          type: "agent",
          sourceId: currentRow.sourceId,
          displayName: currentRow.displayName,
          role: currentRow.role,
          raw: null,
          row: currentRow,
          relatedChats: [],
        },
        options,
        initialOpen: true,
      }),
    );
    expect(html).not.toContain("不该显示"); // coder/kbase 的角色不应该出现
    // regular agent should still show its role
    expect(html).toContain("角色");
  });

  it("dispatches the existing worker selection event when selecting an agent", () => {
    dispatchTimelineAgentSwitch({
      key: "researcher",
      name: "小研",
      role: "研究员",
      searchText: "researcher 小研 研究员",
    });

    expect(globalWithStorage.window?.dispatchEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "agent:select-worker",
        detail: {
          workerKey: "agent:researcher",
          agentKey: "researcher",
          focusComposerOnComplete: true,
          preferNewChat: true,
        },
      }),
    );
  });

 it("collapses related chat cards with their tool calls instead of duplicating them below the reply", () => {
  const state = createInitialState();
  const nodes: TimelineNode[] = [
    { id: "q", kind: "message", role: "user", text: "start", runId: "run", ts: 1700000000000 },
    { id: "tool", kind: "tool", toolName: "run_query", runId: "run", ts: 1700000000001,
      relatedChat: { chatId: "child", title: "独立讨论" } },
    { id: "answer", kind: "content", text: "已发起", runId: "run", ts: 1700000000002 },
  ];
  useAppState.mockReturnValue({ ...state, chatId: "parent",
    events: [{ type: "run.complete", runId: "run", timestamp: 1700000000003 }],
    timelineNodes: createTimelineMap(nodes), timelineOrder: nodes.map(node => node.id),
  });
  const html = renderToStaticMarkup(React.createElement(ConnectedConversationStage, { surfaceMode: "main", deriveChatAction: mockDeriveChatAction, onFeedback: mockOnFeedback }));
  expect(html).not.toContain("chatId=child");
  expect(html).toContain("已发起");
});

});
