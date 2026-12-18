/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { Simulate } from "react-dom/test-utils";
import { renderToStaticMarkup } from "react-dom/server";
import dayjs from "dayjs";
import { HistoryModal } from "@/features/chats/components/HistoryModal";
import type { HistoryFilter } from "@/features/chats/components/HistoryFilter";
import type { Chat } from "@/features/chats/lib/chatState";
import { I18nProvider, type Locale } from "@/shared/i18n";

const mockMarkUnread = jest.fn();
const mockConfirm = jest.fn();
const mockDispatch = jest.fn();
const mockArchiveChats = jest.fn();
const mockDeleteChat = jest.fn();
const mockWarning = jest.fn();
const mockExportMarkdown = jest.fn();
const mockExportHtml = jest.fn();
const mockSuccess = jest.fn();
const mockInfo = jest.fn();
const mockError = jest.fn();
const mockButtons: Array<Record<string, any>> = [];
const mockGetChats = jest.fn();
const mockSearchGlobal = jest.fn();
const mockGetOpenedChats = jest.fn();
jest.mock("@/shared/data/api/requests/chats", () => ({
  ...jest.requireActual("@/shared/data/api/requests/chats"),
  getOpenedChats: (...args: unknown[]) => mockGetOpenedChats(...args),
}));
let mockFilterProps: React.ComponentProps<typeof HistoryFilter>;
let mockActiveChatId = "";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("@/shared/data", () => ({
  ...jest.requireActual("@/shared/data"),
  markChatUnread: (id: string) => mockMarkUnread(id),
  getChats: (...args: unknown[]) => mockGetChats(...args),
  searchGlobal: (...args: unknown[]) => mockSearchGlobal(...args),
  archiveChats: (...args: unknown[]) => mockArchiveChats(...args),
  deleteChat: (...args: unknown[]) => mockDeleteChat(...args),
  downloadChatExport: (...args: unknown[]) => mockExportMarkdown(...args),
  downloadConversationHtmlExport: (...args: unknown[]) => mockExportHtml(...args),
}));

jest.mock("@/shared/ui/UiButton", () => {
  const original = jest.requireActual("@/shared/ui/UiButton");
  return {
    UiButton: (props: Record<string, any>) => {
      mockButtons.push(props);
      return React.createElement(original.UiButton, props);
    },
  };
});

jest.mock("antd", () => {
  const React = require("react");
  return {
    App: { useApp: () => ({ modal: jest.requireMock("antd").Modal }) },
    Flex: ({ children, className }: any) =>
      React.createElement("div", { className }, children),
    Input: React.forwardRef(({ prefix, className, variant, ...props }: any, ref: any) =>
      React.createElement(
        "div",
        { className: className || "ant-input-affix-wrapper" },
        prefix,
        React.createElement("input", { ...props, ref }),
      )),
    Tag: ({ children, ...props }: any) => React.createElement("span", props, children),
    Tooltip: ({ children }: any) =>
      React.createElement(React.Fragment, null, children),
  };
});

jest.mock("antd/es/app/useApp", () => ({
  __esModule: true,
  default: () => ({
    message: {
      error: (...args: unknown[]) => mockError(...args),
      success: (...args: unknown[]) => mockSuccess(...args),
      info: (...args: unknown[]) => mockInfo(...args),
      warning: (...args: unknown[]) => mockWarning(...args),
    },
    modal: {
      confirm: (...args: unknown[]) => mockConfirm(...args),
    },
  }),
}));

const stateChats: Chat[] = [];

jest.mock("@/app/state/provider", () => ({
  useAppContext: () => ({
    state: {
      chatId: mockActiveChatId,
      chats: stateChats,
      pendingUnreadIds: [],
      chatAgentById: new Map(),
      workerSelectionKey: "agent:alpha",
      agents: [
        { key: "alpha", name: "Alpha" },
        { key: "beta", name: "Beta" },
      ],
    },
    stateRef: { current: { chats: stateChats, pendingUnreadIds: [], wsStatus: "connected" } },
    dispatch: mockDispatch,
  }),
}));

jest.mock("@/features/chats/components/HistoryFilter", () => ({
  HistoryFilter: (props: React.ComponentProps<typeof HistoryFilter>) => {
    mockFilterProps = props;
    return React.createElement(
      "button",
      {
        type: "button",
        className: "history-filter-trigger",
        "data-filtered-count": props.filteredCount,
        "data-total-count": props.totalCount,
      },
      props.agentKey,
    );
  },
}));

function createHistoryChat(overrides: Partial<Chat> = {}): Chat {
  return {
    chatId: "chat-1",
    chatName: "A compact history title",
    agentKey: "alpha",
    updatedAt: 100,
    lastRunId: "run-1",
    lastRunContent: "This is a longer preview that Copilot clamps with CSS.",
    read: { isRead: false },
    ...overrides,
  };
}

function renderHistoryModal(
  chats: Chat[],
  props: Partial<React.ComponentProps<typeof HistoryModal>> = {},
  locale: Locale = "zh-CN",
) {
  stateChats.length = 0;
  stateChats.push(...chats);
  return renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      { locale, persistLocale: false },
      React.createElement(HistoryModal, {
        onSelectChat: jest.fn(),
        ...props,
      }),
    ),
  );
}

describe("HistoryModal", () => {
  it("includes Chats opened by the selected Agent even when another Agent owns them", async () => {
    mockGetChats.mockResolvedValue({ data: [] });
    const child = createHistoryChat({ chatId: "child", agentKey: "beta", chatName: "Child opened by Alpha" });
    stateChats.splice(0, stateChats.length, child);
    mockGetOpenedChats.mockResolvedValue({ data: [child] });
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(React.createElement(I18nProvider, { locale: "zh-CN", persistLocale: false },
      React.createElement(HistoryModal, { initialAgentKey: "alpha", includeOpenedChats: true, onSelectChat: () => {} }))));
    try {
      expect(mockGetOpenedChats).toHaveBeenCalledWith("alpha");
      expect(host.textContent).toContain("Child opened by Alpha");
    } finally { await act(async () => root.unmount()); }
  });

  it("opens all history explicitly even when a project is selected", () => {
    const html = renderHistoryModal([createHistoryChat(), createHistoryChat({ chatId: "beta-chat", agentKey: "beta", chatName: "Beta history" })], { initialAgentKey: "" });
    expect(html).toContain("Beta history");
    expect(mockFilterProps.agentKey).toBe("");
  });

  it("opens the requested project's history instead of the current worker", () => {
    const html = renderHistoryModal([createHistoryChat({ chatName: "Alpha history" }), createHistoryChat({ chatId: "beta-chat", agentKey: "beta", chatName: "Beta history" })], { initialAgentKey: "beta" });
    expect(html).toContain("Beta history");
    expect(html).not.toContain("Alpha history");
    expect(mockFilterProps.agentKey).toBe("beta");
  });
  beforeEach(() => {
    jest.clearAllMocks();
    mockArchiveChats.mockReset();
    mockDeleteChat.mockReset();
    mockExportHtml.mockReset().mockResolvedValue({ status: "saved" });
    mockExportMarkdown.mockReset().mockResolvedValue({ status: "saved" });
    mockButtons.length = 0;
    mockActiveChatId = "";
    mockGetChats.mockResolvedValue({ data: [] });
    mockSearchGlobal.mockResolvedValue({ data: { results: [] } });
  });

  it("marks the history row without selecting it or showing a success message", async () => {
    const chat = { ...createHistoryChat(), lastRunId: "r1", read: { isRead: true } };
    mockMarkUnread.mockResolvedValue({ data: { chatId: chat.chatId, read: { isRead: false }, changed: true } });
    renderHistoryModal([chat]);
    const button = mockButtons.find(props => props.children?.props?.name === "draft");
    expect(button?.disabled).toBe(false);
    button!.onClick();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(mockMarkUnread).toHaveBeenCalledWith(chat.chatId);
    expect(mockSuccess).not.toHaveBeenCalled();
    expect(mockDispatch.mock.calls.map(([action]) => action.type)).toEqual([
      "SET_CHAT_UNREAD_PENDING", "SET_CHAT_UNREAD_PENDING",
    ]);
  });

  const clickAction = (icon: string) => {
    const button = mockButtons.find((props) => props.children?.props?.name === icon);
    expect(button).toBeDefined();
    const stopPropagation = jest.fn();
    button?.onClick({ stopPropagation });
    expect(stopPropagation).toHaveBeenCalled();
  };

  it.each([
    ["inventory_2", "CHAT_ARCHIVED"],
    ["delete", "CHAT_DELETED"],
  ])("confirms %s and resets only after the corresponding operation succeeds", async (icon, actionType) => {
    mockActiveChatId = "chat-1";
    mockArchiveChats.mockResolvedValue({ data: { results: [{ success: true }] } });
    renderHistoryModal([createHistoryChat()]);
    clickAction(icon);
    expect(mockArchiveChats).not.toHaveBeenCalled();
    expect(mockDeleteChat).not.toHaveBeenCalled();
    const config = mockConfirm.mock.calls[0][0];
    expect(config.content).toBe("A compact history title");
    expect(Boolean(config.okButtonProps?.danger)).toBe(icon === "delete");
    await config.onOk();
    expect(mockDispatch.mock.calls.map(([action]) => action.type)).toEqual([
      actionType, "CLEAR_CHAT_TRANSITION", "SET_CHAT_ID", "SET_RUN_ID", "RESET_ACTIVE_CONVERSATION",
    ]);
    if (icon === "delete") {
      expect(mockDeleteChat).toHaveBeenCalledWith({ chatId: "chat-1" });
      expect(mockArchiveChats).not.toHaveBeenCalled();
    } else {
      expect(mockArchiveChats).toHaveBeenCalledWith({ chatIds: ["chat-1"] });
      expect(mockDeleteChat).not.toHaveBeenCalled();
    }
  });

  it("keeps failed archive confirmation open, with no removal or active-chat reset", async () => {
    mockActiveChatId = "chat-1";
    mockArchiveChats.mockResolvedValue({ data: { results: [{ success: false, error: "denied" }] } });
    renderHistoryModal([createHistoryChat()]);
    clickAction("inventory_2");
    await expect(mockConfirm.mock.calls[0][0].onOk()).rejects.toThrow("denied");
    expect(mockDispatch.mock.calls).toEqual([[{
      type: "APPEND_DEBUG", line: "[archive chat error] denied",
    }]]);
    expect(mockError).not.toHaveBeenCalled();
  });

  it.each(["export", "html"])("keeps the %s export action and history notification", async (icon) => {
    renderHistoryModal([createHistoryChat()]);
    clickAction(icon);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(icon === "html" ? mockExportHtml : mockExportMarkdown).toHaveBeenCalledWith("chat-1");
    expect(mockSuccess).toHaveBeenCalled();
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it.each(["canceled", "started"])("reports %s exports without saved feedback", async (status) => {
    mockExportMarkdown.mockResolvedValue({ status });
    renderHistoryModal([createHistoryChat()]);
    clickAction("export");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockSuccess).not.toHaveBeenCalled();
    expect(mockError).not.toHaveBeenCalled();
    if (status === "started") expect(mockInfo).toHaveBeenCalled();
    else expect(mockInfo).not.toHaveBeenCalled();
  });

  it("keeps the modal layout contract instead of using the page layout", () => {
    const html = renderHistoryModal([createHistoryChat()]);

    expect(html).toContain("command-modal-section");
    expect(html).not.toContain("management-page-console");
  });

  it("renders the filter trigger directly beside search", () => {
    const html = renderHistoryModal([createHistoryChat()]);

    expect(html).toContain("history-modal-title");
    expect(html).toContain('placeholder="搜索对话"');
    expect(html).toContain("history-filter-trigger");
    expect(html).toContain('data-filtered-count="1"');
    expect(html).toContain('data-total-count="1"');
    expect(html).not.toContain("history-filter-popover");
    expect(html).not.toContain("ant-range-picker");
    expect(html).toContain('data-material-icon="refresh"');
    expect(html).not.toContain("共 1 条对话");
  });

  it("only lists chats that belong to the selected worker", () => {
    const html = renderHistoryModal([
      createHistoryChat(),
      createHistoryChat({
        chatId: "chat-2",
        chatName: "Another agent chat",
        agentKey: "beta",
      }),
    ]);

    expect(html).toContain("A compact history title");
    expect(html).not.toContain("Another agent chat");
  });

  it("switches between one agent and all agents, fetching the complete catalog", async () => {
    stateChats.splice(0, stateChats.length,
      createHistoryChat(),
      createHistoryChat({ chatId: "chat-beta", chatName: "Beta history", agentKey: "beta" }),
    );
    const container = document.createElement("div");
    const root = createRoot(container);
    const scrollIntoView = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = jest.fn();
    try {
      await act(async () => root.render(React.createElement(I18nProvider,
        { locale: "zh-CN", persistLocale: false },
        React.createElement(HistoryModal, { onSelectChat: jest.fn() }),
      )));
      expect(mockGetChats).toHaveBeenLastCalledWith({ agentKey: "alpha" });
      expect(container.textContent).not.toContain("Beta history");

      await act(async () => mockFilterProps.onAgentChange("beta"));
      expect(mockGetChats).toHaveBeenLastCalledWith({ agentKey: "beta" });
      expect(container.textContent).toContain("Beta history");
      expect(container.textContent).not.toContain("A compact history title");

      await act(async () => mockFilterProps.onAgentChange(""));
      expect(mockGetChats).toHaveBeenLastCalledWith({});
      expect(container.textContent).toContain("Beta history");
      expect(container.textContent).toContain("A compact history title");
    } finally {
      act(() => root.unmount());
      HTMLElement.prototype.scrollIntoView = scrollIntoView;
    }
  });

  it("filters chats by update date range", async () => {
    const base = dayjs("2026-01-10");
    stateChats.splice(0, stateChats.length,
      createHistoryChat({ chatId: "chat-old", chatName: "Older chat", updatedAt: base.subtract(3, "day").valueOf() }),
      createHistoryChat({ chatId: "chat-new", chatName: "Newer chat", updatedAt: base.valueOf() }),
    );
    const container = document.createElement("div");
    const root = createRoot(container);
    const scrollIntoView = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = jest.fn();
    try {
      await act(async () => root.render(React.createElement(I18nProvider,
        { locale: "zh-CN", persistLocale: false },
        React.createElement(HistoryModal, { onSelectChat: jest.fn() }),
      )));
      expect(container.textContent).toContain("Older chat");
      expect(container.textContent).toContain("Newer chat");

      await act(async () => mockFilterProps.onDateRangeChange([base, null]));
      expect(container.textContent).not.toContain("Older chat");
      expect(container.textContent).toContain("Newer chat");

      await act(async () => mockFilterProps.onDateRangeChange([null, base.subtract(1, "day")]));
      expect(container.textContent).toContain("Older chat");
      expect(container.textContent).not.toContain("Newer chat");

      await act(async () => mockFilterProps.onReset());
      expect(container.textContent).toContain("Older chat");
      expect(container.textContent).toContain("Newer chat");
    } finally {
      act(() => root.unmount());
      HTMLElement.prototype.scrollIntoView = scrollIntoView;
    }
  });

  it("ignores late search responses after switching to another agent or all agents", async () => {
    jest.useFakeTimers();
    const pendingSearches: Array<(value: unknown) => void> = [];
    mockSearchGlobal.mockImplementation(() => new Promise((resolve) => pendingSearches.push(resolve)));
    stateChats.splice(0, stateChats.length, createHistoryChat());
    const container = document.createElement("div");
    const root = createRoot(container);
    const scrollIntoView = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = jest.fn();
    try {
      await act(async () => root.render(React.createElement(I18nProvider,
        { locale: "zh-CN", persistLocale: false },
        React.createElement(HistoryModal, { onSelectChat: jest.fn() }),
      )));
      act(() => Simulate.change(container.querySelector("input")!, {
        target: { value: "search" },
      } as unknown as React.ChangeEvent<HTMLInputElement>));
      act(() => jest.advanceTimersByTime(250));
      expect(mockSearchGlobal).toHaveBeenLastCalledWith({ query: "search", agentKey: "alpha", limit: 30 });
      await act(async () => mockFilterProps.onAgentChange("beta"));
      act(() => jest.advanceTimersByTime(250));
      await act(async () => pendingSearches[0]({ data: { results: [
        { chatId: "stale-alpha", chatName: "Stale alpha search", agentKey: "alpha" },
      ] } }));
      expect(container.textContent).not.toContain("Stale alpha search");

      await act(async () => mockFilterProps.onAgentChange(""));
      expect(mockGetChats).toHaveBeenLastCalledWith({});
      await act(async () => pendingSearches[1]({ data: { results: [
        { chatId: "stale-beta", chatName: "Stale beta search", agentKey: "beta" },
      ] } }));
      expect(container.textContent).not.toContain("Stale beta search");
    } finally {
      act(() => root.unmount());
      HTMLElement.prototype.scrollIntoView = scrollIntoView;
      jest.useRealTimers();
    }
  });

  it("renders mark-all-read as a text button without a numeric count", () => {
    const html = renderHistoryModal([createHistoryChat()]);

    expect(html).not.toContain("command-history-toolbar");
    expect(html).not.toContain("history-modal-count");
    expect(html).toContain("一键已读");
  });

  it("renders localized history controls in English", () => {
    const html = renderHistoryModal([createHistoryChat()], {}, "en-US");

    expect(html).toContain("Mark all as read");
    expect(html).toContain('placeholder="Search Chat"');
  });

  it("renders the agent name and persistent time outside the hover actions", () => {
    const html = renderHistoryModal([createHistoryChat()]);

    expect(html).toContain("history-list-item");
    expect(html).toContain("history-list-agent-name");
    expect(html).toContain("Alpha");
    expect(html).toContain("history-list-action-time");
    expect(html).toContain("history-list-actions");
  });

  it("hides the filter trigger in the drawer variant", () => {
    const html = renderHistoryModal([createHistoryChat()], {
      titleBarVariant: "drawer",
    });

    expect(html).toContain('aria-label="返回"');
    expect(html).toContain('data-material-icon="chevron_left"');
    expect(html).not.toContain("history-filter-trigger");
    expect(html).not.toContain("history-filter-popover");
    expect(html).toContain("history-modal-title");
  });

  it("shows unread, running, and awaiting statuses together when all are present", () => {
    const html = renderHistoryModal([
      createHistoryChat({
        read: { isRead: false },
        hasActiveRun: true,
        hasPendingAwaiting: true,
        awaiting: { mode: "question" },
      }),
    ]);

    expect(html).toContain('class="history-list-unread-dot" role="img" aria-label="未读"');
    expect(html).not.toContain(">未读<");
    expect(html).toContain("运行中");
    expect(html).toContain("等待回答");
    expect(html).toContain("history-list-status");
  });

  it("uses readable preview text instead of chatId when chatName is missing", () => {
    const html = renderHistoryModal([
      createHistoryChat({
        chatId: "6a9dc04b-2dcf-4d8f-812e-c521ee143000",
        chatName: "",
        lastRunContent: "Readable conversation preview",
      }),
    ]);

    expect(html).toContain("Readable conversation preview");
    expect(html).not.toContain("6a9dc04b-2dcf-4d8f-812e-c521ee143000");
  });

  it("uses the untitled label when chatName and preview are missing", () => {
    const html = renderHistoryModal([
      createHistoryChat({
        chatId: "6a9dc04b-2dcf-4d8f-812e-c521ee143000",
        chatName: "",
        lastRunContent: "",
      }),
    ]);

    expect(html).toContain("(无标题)");
    expect(html).toContain("(无预览)");
    expect(html).not.toContain("6a9dc04b-2dcf-4d8f-812e-c521ee143000");
  });

  it("shows the empty state when no chats match the worker", () => {
    const html = renderHistoryModal([]);

    expect(html).toContain("当前对象暂无匹配历史对话。");
  });

  const renderInteractiveHistoryModal = async (chats: Chat[]) => {
    stateChats.length = 0;
    stateChats.push(...chats);
    const scrollIntoView = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = jest.fn();
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(React.createElement(I18nProvider,
      { locale: "zh-CN", persistLocale: false },
      React.createElement(HistoryModal, { onSelectChat: jest.fn() }),
    )));
    return {
      container,
      cleanup: async () => {
        await act(async () => root.unmount());
        HTMLElement.prototype.scrollIntoView = scrollIntoView;
      },
    };
  };

  const enterSelectMode = async (container: HTMLElement) => {
    const toggle = mockButtons.find((props) => String(props.className || "").includes("history-batch-toggle"));
    expect(toggle).toBeDefined();
    await act(async () => { toggle?.onClick({ stopPropagation: jest.fn() }); });
    expect(container.querySelector(".history-batch-bar")).not.toBeNull();
  };

  const clickBatchButton = async (container: HTMLElement, label: string) => {
    const button = Array.from(container.querySelectorAll(".history-batch-bar button"))
      .find((item) => item.textContent?.includes(label) || item.getAttribute("aria-label")?.includes(label));
    expect(button).toBeDefined();
    await act(async () => { Simulate.click(button!); });
  };

  it("deletes the selected chats one by one and keeps skipped chats selected", async () => {
    mockDeleteChat.mockImplementation(async ({ chatId }: { chatId: string }) => {
      if (chatId === "chat-2") {
        throw Object.assign(new Error("active run found for chat"), { status: 409 });
      }
      return { data: { chatId, deleted: true } };
    });
    const { container, cleanup } = await renderInteractiveHistoryModal([
      createHistoryChat(),
      createHistoryChat({ chatId: "chat-2", chatName: "Running chat", hasActiveRun: true }),
    ]);
    try {
      await enterSelectMode(container);
      expect(container.querySelectorAll('[role="checkbox"]')).toHaveLength(2);
      expect(container.querySelector(".history-list-actions")).toBeNull();

      await clickBatchButton(container, "全选");
      expect(container.querySelectorAll('[role="checkbox"][aria-checked="true"]')).toHaveLength(2);

      await clickBatchButton(container, "删除");
      expect(mockDeleteChat).not.toHaveBeenCalled();
      const config = mockConfirm.mock.calls[0][0];
      expect(Boolean(config.okButtonProps?.danger)).toBe(true);
      await act(async () => { await config.onOk(); });

      expect(mockDeleteChat.mock.calls.map(([params]) => params)).toEqual([
        { chatId: "chat-1" },
        { chatId: "chat-2" },
      ]);
      expect(mockDispatch.mock.calls.map(([action]) => action)).toContainEqual({ type: "CHAT_DELETED", chatId: "chat-1" });
      expect(mockDispatch.mock.calls.map(([action]) => action)).not.toContainEqual({ type: "CHAT_DELETED", chatId: "chat-2" });
      expect(mockWarning).toHaveBeenCalledWith("已删除 1 条，1 条运行中已跳过");
      expect(container.querySelectorAll('[role="checkbox"][aria-checked="true"]')).toHaveLength(1);
    } finally {
      await cleanup();
    }
  });

  it("limits select-all and batch delete to the currently filtered chats", async () => {
    mockDeleteChat.mockResolvedValue({ data: { chatId: "chat-1", deleted: true } });
    const { container, cleanup } = await renderInteractiveHistoryModal([
      createHistoryChat(),
      createHistoryChat({ chatId: "chat-beta", chatName: "Beta history", agentKey: "beta" }),
    ]);
    try {
      await enterSelectMode(container);
      expect(container.querySelectorAll('[role="checkbox"]')).toHaveLength(1);

      await clickBatchButton(container, "全选");
      await clickBatchButton(container, "删除");
      await act(async () => { await mockConfirm.mock.calls[0][0].onOk(); });

      expect(mockDeleteChat).toHaveBeenCalledTimes(1);
      expect(mockDeleteChat).toHaveBeenCalledWith({ chatId: "chat-1" });
      expect(mockSuccess).toHaveBeenCalledWith("已删除 1 条对话");
    } finally {
      await cleanup();
    }
  });

  it("toggles a single chat selection instead of opening it in select mode", async () => {
    const { container, cleanup } = await renderInteractiveHistoryModal([createHistoryChat()]);
    try {
      await enterSelectMode(container);
      const row = container.querySelector('[role="checkbox"]')!;
      await act(async () => { Simulate.click(row); });
      expect(row.getAttribute("aria-checked")).toBe("true");
      await act(async () => { Simulate.click(row); });
      expect(row.getAttribute("aria-checked")).toBe("false");
      expect(mockDeleteChat).not.toHaveBeenCalled();
    } finally {
      await cleanup();
    }
  });
});
