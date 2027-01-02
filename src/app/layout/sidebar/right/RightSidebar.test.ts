import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createInitialState } from "@/app/state/AppContext";
import { RightSidebar } from "@/app/layout/sidebar/right/RightSidebar";
import { I18nProvider } from "@/shared/i18n";
import { getDocumentPreviewTabKey, type DocumentPreviewTabState } from "@/features/viewers/lib/documentPreview";
import { getViewerTargetKey, type ViewerTarget } from "@/features/viewers/lib/viewerTarget";

jest.mock("@/app/state/AppContext", () => {
  const actual = jest.requireActual("@/app/state/AppContext");
  return {
    ...actual,
    useAppDispatch: jest.fn(() => jest.fn()),
    useAppState: jest.fn(),
  };
});

jest.mock("antd", () => {
  const React = require("react");
  const mockTabsState: { current: any } = { current: null };
  const mockDropdownState: { current: any } = { current: null };

  return {
    __mockDropdownState: mockDropdownState,
    __mockTabsState: mockTabsState,
    App: {
      useApp: () => ({
        modal: { confirm: jest.fn(({ onOk }: any) => onOk?.()) },
        message: { success: jest.fn() },
      }),
    },
    Modal: {
      confirm: jest.fn(({ onOk }: any) => onOk?.()),
    },
    Dropdown: (props: any) => {
      mockDropdownState.current = props;
      return React.createElement("div", null, props.children);
    },
    Flex: ({ children, gap, ...props }: any) =>
      React.createElement("div", { ...props, "data-gap": gap }, children),
    Tooltip: ({ children }: any) => children,
    Typography: {
      Text: ({ children, ellipsis: _ellipsis, ...props }: any) =>
        React.createElement("span", props, children),
    },
    Tabs: (props: any) => {
      const { items = [], activeKey, className } = props;
      mockTabsState.current = props;
      return React.createElement(
        "div",
        { className, "data-active-key": activeKey },
        items.map((item: any) =>
          React.createElement(
            "section",
            {
              key: item.key,
              "data-tab-key": item.key,
              "data-closable": String(item.closable !== false),
            },
            item.icon,
            item.label,
            item.children,
          ),
        ),
      );
    },
  };
});

jest.mock("@/features/timeline/components/ViewEmbed", () => ({
  ViewEmbed: (props: any) => React.createElement("div", { "data-view-hash": props.view?.hash, "data-view-payload": props.payloadRaw }, "VIEW tab"),
}));

jest.mock("@/features/overview/components/OverviewTab", () => ({
  OverviewTab: () => React.createElement("div", null, "overview tab"),
}));

jest.mock("@/features/debug/components/DebugTab", () => ({
  DebugTab: () => React.createElement("div", null, "debug tab"),
}));

jest.mock("@/features/source/components/SourceDetailTab", () => ({
  SourceDetailTab: () => React.createElement("div", null, "source detail tab"),
}));

jest.mock("@/features/plan/components/PlanningPreviewTab", () => ({
  PlanningPreviewTab: () => React.createElement("div", null, "planning preview tab"),
}));

jest.mock("@/features/skills/components/SkillDetailView", () => ({
  SkillDetailView: () => React.createElement("div", null, "skill detail view"),
}));

jest.mock("@/features/viewers/components/ContentViewerPanel", () => ({
  ContentViewerPanel: () => React.createElement("div", null, "viewer tab"),
}));

jest.mock("@/features/viewers/components/OnlineDocumentPreviewTab", () => ({
  OnlineDocumentPreviewTab: () => React.createElement("div", null, "online preview tab"),
  OnlineDocumentPreviewTabContextMenu: jest.fn(({ children }) => children),
}));

jest.mock("@/features/viewers/components/ViewerTabContextMenu", () => ({
  ViewerTabContextMenu: jest.fn(({ children }) => children),
}));

jest.mock("@/features/viewers/lib/viewerRuntime", () => ({
  downloadViewerTarget: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("@/features/web-preview/components/WebPreviewPanel", () => ({
  WebPreviewPanel: ({ preview, refreshKey }: any) =>
    React.createElement(
      "iframe",
      {
        "data-refresh-key": String(refreshKey ?? 0),
        src: preview.url,
        title: preview.title,
      },
    ),
}));

jest.mock("@/features/btw/components/BtwTab", () => ({
  BtwTab: () => React.createElement("div", null, "btw tab"),
}));

jest.mock("@/features/btw/components/BtwProvider", () => ({
  useBTW: jest.fn(),
}));

const { useAppDispatch, useAppState } = jest.requireMock("@/app/state/AppContext") as {
  useAppDispatch: jest.Mock;
  useAppState: jest.Mock;
};
const { useBTW } = jest.requireMock(
  "@/features/btw/components/BtwProvider",
) as {
  useBTW: jest.Mock;
};
const { __mockTabsState: mockTabsState } = jest.requireMock("antd") as {
  __mockTabsState: { current: any };
};
const { __mockDropdownState: mockDropdownState } = jest.requireMock("antd") as {
  __mockDropdownState: { current: any };
};

const globalWithFeatureFlags = globalThis as typeof globalThis & {
  __AGENT_WEBCLIENT_RUNTIME_CONFIG__?: Record<string, unknown>;
  localStorage?: {
    getItem: jest.Mock;
    setItem: jest.Mock;
    removeItem: jest.Mock;
  };
};

describe("RightSidebar", () => {
  const originalLocalStorage = globalWithFeatureFlags.localStorage;
  const dispatch = jest.fn();
  const discardBTW = jest.fn();
  const getSession = jest.fn();
  const newBranch = jest.fn(() => true);

  beforeEach(() => {
    delete globalWithFeatureFlags.__AGENT_WEBCLIENT_RUNTIME_CONFIG__;
    globalWithFeatureFlags.localStorage = {
      getItem: jest.fn(() => null),
      setItem: jest.fn(),
      removeItem: jest.fn(),
    };
    dispatch.mockReset();
    discardBTW.mockReset();
    getSession.mockReset();
    newBranch.mockReset();
    newBranch.mockReturnValue(true);
    getSession.mockReturnValue(null);
    mockTabsState.current = null;
    mockDropdownState.current = null;
    useAppDispatch.mockReturnValue(dispatch);
    useBTW.mockReturnValue({ discardBTW, getSession, newBranch });
    useAppState.mockReturnValue({
      ...createInitialState(),
      rightSidebarOpen: true,
      rightSidebarOpenTab: "debug",
    });
  });

  afterAll(() => {
    if (originalLocalStorage) {
      globalWithFeatureFlags.localStorage = originalLocalStorage;
      return;
    }
    delete globalWithFeatureFlags.localStorage;
  });

  function renderRightSidebar() {
    return renderToStaticMarkup(
      React.createElement(
        I18nProvider,
        { locale: "zh-CN", persistLocale: false },
        React.createElement(RightSidebar),
      ),
    );
  }

  it("does not render the debug tab by default", () => {
    const html = renderRightSidebar();

    expect(html).toContain("概览");
    expect(html).not.toContain("调试");
    expect(html).not.toContain("debug tab");
  });

  function renderDocumentPreviewTab() {
    const target: ViewerTarget = { type: "file", name: "report.xlsx", agentKey: "coder", path: "report.xlsx", contentKind: "office" };
    const preview: DocumentPreviewTabState = {
      key: getDocumentPreviewTabKey(target, "chat"), target, chatId: "chat",
      result: { previewId: "p1", sourceRevision: "r1", openMode: "iframe", url: "https://docs.test/s/p1", expiresAt: 12345 },
    };
    useAppState.mockReturnValue({ ...createInitialState(), rightSidebarOpen: true, rightSidebarOpenTab: "documentPreview",
      viewerTabs: [target], documentPreviewTabs: [preview], activeDocumentPreviewKey: preview.key });
    return { html: renderRightSidebar(), target, preview };
  }

  it("does not mount a legacy online preview tab in Desktop", () => {
    globalWithFeatureFlags.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { DESKTOP_APP: true };
    const { html, target } = renderDocumentPreviewTab();
    expect(html).not.toContain("在线预览");
    expect(html).not.toContain("online preview tab");
    expect(mockTabsState.current.items.map((item: { key: string }) => item.key)).toEqual(["overview", `viewer:${getViewerTargetKey(target)}`]);
  });

  it("opens a separate online preview tab and routes selection and close independently", () => {
    const { html, target, preview } = renderDocumentPreviewTab();
    expect(html).toContain("report.xlsx · 在线预览");
    const tabs = mockTabsState.current;
    const fileKey = `viewer:${getViewerTargetKey(target)}`;
    const previewKey = `documentPreview:${preview.key}`;
    expect(tabs.activeKey).toBe(previewKey);
    expect(tabs.items.map((item: any) => item.key)).toEqual(["overview", fileKey, previewKey]);
    tabs.items.find((item: any) => item.key === fileKey).children.props.onOpenOnlinePreview(preview);
    expect(dispatch).toHaveBeenLastCalledWith({ type: "OPEN_DOCUMENT_PREVIEW", preview });
    expect(tabs.items.find((item: any) => item.key === previewKey).children.props.onBack).toBeUndefined();
    tabs.onChange(previewKey);
    expect(dispatch).toHaveBeenLastCalledWith({ type: "ACTIVATE_DOCUMENT_PREVIEW", key: preview.key });
    tabs.onEdit(fileKey, "remove");
    expect(dispatch).toHaveBeenLastCalledWith({ type: "OPEN_RIGHT_SIDEBAR", tab: "documentPreview", removeViewerKey: getViewerTargetKey(target) });
    tabs.onEdit(previewKey, "remove");
    expect(dispatch).toHaveBeenLastCalledWith({ type: "CLOSE_DOCUMENT_PREVIEW", key: preview.key });
  });

  it("opens VIEW alongside existing tabs and uses the shared selection and close controls", () => {
    useAppState.mockReturnValue({
      ...createInitialState(), rightSidebarOpen: true, rightSidebarOpenTab: "viewPreview",
      activeViewPreviewKey: "view-1",
      viewPreviews: [{ key: "view-1", chatId: "chat", payloadRaw: '{"items":[]}', view: { source: "connector", connectorId: "demo", key: "report", hash: "frozen" } }],
    });
    const html = renderRightSidebar();
    expect(html).toContain('data-active-key="viewPreview:view-1"');
    expect(html).toContain('data-tab-key="overview"');
    expect(html).toContain('data-view-hash="frozen"');
    const tabs = mockTabsState.current;
    tabs.onChange("viewPreview:view-1");
    expect(dispatch).toHaveBeenLastCalledWith({ type: "ACTIVATE_VIEW_PREVIEW", key: "view-1" });
    tabs.onEdit("viewPreview:view-1", "remove");
    expect(dispatch).toHaveBeenLastCalledWith({ type: "CLOSE_VIEW_PREVIEW", key: "view-1" });
  });

  it("only reserves the minimum main-content width when sizing the sidebar", () => {
    const html = renderRightSidebar();

    expect(html).toContain('aria-valuemax="1274"');
  });

  it("renders the debug panel outside the tab list when enabled by env", () => {
    globalWithFeatureFlags.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
      DEBUG_PANEL_ENABLED: "true",
    };

    const html = renderRightSidebar();

    expect(html).not.toContain("调试");
    expect(html).toContain("debug tab");
  });

  it("does not add the side-question tab when the active chat has no BTW session", () => {
    useAppState.mockReturnValue({
      ...createInitialState(),
      chatId: "chat_1",
      rightSidebarOpen: true,
      rightSidebarOpenTab: "btw",
    });

    const html = renderRightSidebar();

    expect(getSession).toHaveBeenCalledWith("chat_1");
    expect(html).not.toContain('data-tab-key="btw"');
    expect(html).not.toContain("btw tab");
    expect(html).toContain('data-active-key="overview"');
  });

  it("adds a closable side-question tab for the active chat session", () => {
    getSession.mockReturnValue({ parentChatId: "chat_1" });
    useAppState.mockReturnValue({
      ...createInitialState(),
      chatId: "chat_1",
      rightSidebarOpen: true,
      rightSidebarOpenTab: "btw",
    });

    const html = renderRightSidebar();

    expect(html).toContain('data-tab-key="btw"');
    expect(html).toContain('data-closable="true"');
    expect(html).toContain("顺便问");
    expect(html).toContain("btw tab");
  });

  it("discards the active BTW session and returns to overview when its tab closes", () => {
    getSession.mockReturnValue({ parentChatId: "chat_1" });
    useAppState.mockReturnValue({
      ...createInitialState(),
      chatId: "chat_1",
      rightSidebarOpen: true,
      rightSidebarOpenTab: "btw",
    });
    renderRightSidebar();

    mockTabsState.current.onEdit("btw", "remove");

    expect(discardBTW).toHaveBeenCalledWith("chat_1");
    expect(dispatch).toHaveBeenCalledWith({
      type: "OPEN_RIGHT_SIDEBAR",
      tab: "overview",
    });
  });

  it("only collapses the sidebar from the global close button", () => {
    getSession.mockReturnValue({ parentChatId: "chat_1" });
    useAppState.mockReturnValue({
      ...createInitialState(),
      chatId: "chat_1",
      rightSidebarOpen: true,
      rightSidebarOpenTab: "btw",
    });
    renderRightSidebar();

    mockTabsState.current.tabBarExtraContent.props.onClick();

    expect(discardBTW).not.toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledWith({ type: "CLOSE_RIGHT_SIDEBAR" });
  });

  it("renders and activates a web preview tab", () => {
    useAppState.mockReturnValue({
      ...createInitialState(),
      rightSidebarOpen: true,
      rightSidebarOpenTab: "web",
      webPreviews: [
        { title: "百度", url: "https://www.baidu.com/" },
        { title: "Example", url: "https://example.com/" },
      ],
      webPreviewRefreshRevisionByUrl: new Map([
        ["https://www.baidu.com/", 3],
      ]),
      activeWebPreviewUrl: "https://www.baidu.com/",
    });

    const html = renderRightSidebar();

    expect(html).toContain('data-active-key="web:https://www.baidu.com/"');
    expect(html).toContain('src="https://www.baidu.com/"');
    expect(html).toContain('data-refresh-key="3"');
    expect(html).toContain("百度");

    mockTabsState.current.onChange("web:https://example.com/");
    expect(dispatch).toHaveBeenCalledWith({
      type: "OPEN_RIGHT_SIDEBAR",
      tab: "web",
      activeWebPreviewUrl: "https://example.com/",
    });
  });

  it("closes a web preview tab and returns to overview after the last one", () => {
    useAppState.mockReturnValue({
      ...createInitialState(),
      rightSidebarOpen: true,
      rightSidebarOpenTab: "web",
      webPreviews: [
        { title: "百度", url: "https://www.baidu.com/" },
      ],
      activeWebPreviewUrl: "https://www.baidu.com/",
    });
    renderRightSidebar();

    mockTabsState.current.onEdit(
      "web:https://www.baidu.com/",
      "remove",
    );

    expect(dispatch).toHaveBeenCalledWith({
      type: "OPEN_RIGHT_SIDEBAR",
      tab: "overview",
      removeWebPreviewUrl: "https://www.baidu.com/",
    });
  });

  it("routes the web tab context-menu refresh through shared preview state", () => {
    useAppState.mockReturnValue({
      ...createInitialState(),
      rightSidebarOpen: true,
      rightSidebarOpenTab: "web",
      webPreviews: [
        { title: "百度", url: "https://www.baidu.com/" },
      ],
      activeWebPreviewUrl: "https://www.baidu.com/",
    });
    renderRightSidebar();

    const DefaultTabBar = ({ children }: any) =>
      children(
        React.createElement(
          "span",
          { key: "web:https://www.baidu.com/" },
          "web",
        ),
      );
    renderToStaticMarkup(
      mockTabsState.current.renderTabBar({}, DefaultTabBar),
    );
    const refreshItem = mockDropdownState.current.menu.items.find(
      (item: { key: string }) => item.key === "refresh",
    );
    refreshItem.onClick();

    expect(dispatch).toHaveBeenCalledWith({
      type: "REFRESH_WEB_PREVIEW",
      url: "https://www.baidu.com/",
    });
  });

  it("binds the viewer menu to the right-clicked tab even when another viewer is active", () => {
    const activeTarget = {
      type: "resource", name: "active.pdf", url: "artifacts/active.pdf",
      downloadUrl: "artifacts/active.pdf", contentKind: "pdf",
    };
    const clickedTarget = {
      type: "resource", name: "manual.docx", url: "references/manual.docx",
      downloadUrl: "references/manual.docx", contentKind: "office",
    };
    useAppState.mockReturnValue({
      ...createInitialState(),
      chatId: "chat_1",
      rightSidebarOpen: true,
      rightSidebarOpenTab: "viewer",
      viewerTabs: [activeTarget, clickedTarget],
      activeViewerKey: "resource:artifacts/active.pdf",
    });
    renderRightSidebar();
    const DefaultTabBar = ({ children }: any) => children(React.createElement(
      "span", { key: "viewer:resource:references/manual.docx" }, "manual.docx",
    ));
    renderToStaticMarkup(mockTabsState.current.renderTabBar({}, DefaultTabBar));
    const { ViewerTabContextMenu } = jest.requireMock(
      "@/features/viewers/components/ViewerTabContextMenu",
    );
    const props = ViewerTabContextMenu.mock.calls.at(-1)[0];
    expect(props.target).toBe(clickedTarget);
    expect(props.chatId).toBe("chat_1");
    props.onDownload();
    expect(jest.requireMock("@/features/viewers/lib/viewerRuntime").downloadViewerTarget)
      .toHaveBeenCalledWith(clickedTarget, { chatId: "chat_1", teamChat: false });
    props.onClose();
    expect(dispatch).toHaveBeenCalledWith({
      type: "OPEN_RIGHT_SIDEBAR", tab: "viewer", removeViewerKey: "resource:references/manual.docx",
    });
  });

  it("renders running status in the BTW tab label and exposes BTW actions in the tab context menu", () => {
    getSession.mockReturnValue({
      parentChatId: "chat_1",
      btwId: "btw_1",
      status: "running",
      projection: {
        timelineOrder: ["answer_1"],
        timelineNodes: new Map([
          ["answer_1", { id: "answer_1", kind: "content", text: "latest answer" }],
        ]),
        events: [],
        taskItemsById: {},
      },
    });
    useAppState.mockReturnValue({
      ...createInitialState(),
      chatId: "chat_1",
      rightSidebarOpen: true,
      rightSidebarOpenTab: "btw",
    });

    const html = renderRightSidebar();
    expect(html).toContain("progress_activity");
    expect(html).toContain("tw:animate-ui-spin");

    const DefaultTabBar = ({ children }: any) =>
      children(React.createElement("span", { key: "btw" }, "顺便问"));
    renderToStaticMarkup(mockTabsState.current.renderTabBar({}, DefaultTabBar));
    const items = mockDropdownState.current.menu.items;
    expect(items.map((item: any) => item.key)).toEqual([
      "copyLatestAnswer",
      "openStandalone",
      "newBranch",
      "copyTitle",
      "close-divider",
      "togglePin",
      "close",
      "closeOthers",
    ]);
    expect(items.find((item: any) => item.key === "copyLatestAnswer").disabled).toBe(false);
    expect(items.find((item: any) => item.key === "openStandalone").disabled).toBe(false);
    expect(items.find((item: any) => item.key === "newBranch").disabled).toBe(true);

    getSession.mockReturnValue({
      parentChatId: "chat_1",
      btwId: "btw_1",
      status: "idle",
      projection: {
        timelineOrder: [],
        timelineNodes: new Map(),
        events: [],
        taskItemsById: {},
      },
    });
    renderRightSidebar();
    renderToStaticMarkup(mockTabsState.current.renderTabBar({}, DefaultTabBar));
    const idleItems = mockDropdownState.current.menu.items;
    expect(idleItems.find((item: any) => item.key === "copyLatestAnswer").disabled).toBe(true);
    const newBranchItem = idleItems.find((item: any) => item.key === "newBranch");
    expect(newBranchItem.disabled).toBe(false);
    newBranchItem.onClick();
    expect(newBranch).toHaveBeenCalledWith("chat_1");
  });

  it("renders pinned indicator, annotation count badge, and dirty dot on viewer tabs", () => {
    const annotatedTarget: ViewerTarget = {
      type: "file", name: "notes.md", agentKey: "coder", path: "docs/notes.md", contentKind: "text",
      documentKind: "document-markdown",
    };
    const dirtyTarget: ViewerTarget = {
      type: "file", name: "draft.ts", agentKey: "coder", path: "src/draft.ts", contentKind: "text",
      documentKind: "document-code",
    };
    const annotatedKey = getViewerTargetKey(annotatedTarget);
    const dirtyKey = getViewerTargetKey(dirtyTarget);
    useAppState.mockReturnValue({
      ...createInitialState(),
      chatId: "chat_1",
      rightSidebarOpen: true,
      rightSidebarOpenTab: "viewer",
      viewerTabs: [annotatedTarget, dirtyTarget],
      activeViewerKey: annotatedKey,
      pinnedRightSidebarTabKeys: [`viewer:${annotatedKey}`],
    });
    const html = renderRightSidebar();
    expect(html).toContain('data-tab-key="viewer:' + annotatedKey + '" data-closable="false"');
    expect(html).toContain('data-tab-key="viewer:' + dirtyKey + '" data-closable="true"');
    expect(html).toContain("right-sidebar-tab-pin-icon");
    expect(html).toContain('alt="notes.md"');
    expect(html).toContain('alt="draft.ts"');
    expect(html).not.toContain('data-material-icon="visibility"');

    const tabs = mockTabsState.current;
    const annotatedPanel = tabs.items.find((i: any) => i.key === `viewer:${annotatedKey}`).children;
    expect(annotatedPanel.props.onDocumentStateChange).toBeDefined();
    tabs.onEdit(`viewer:${annotatedKey}`, "remove");
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("supports hiding overview tab and exposing a restore button", () => {
    useAppState.mockReturnValue({
      ...createInitialState(),
      rightSidebarOpen: true,
      rightSidebarOpenTab: "web",
      overviewTabHidden: true,
      webPreviews: [{ title: "Example", url: "https://example.com/" }],
      activeWebPreviewUrl: "https://example.com/",
    });
    const html = renderRightSidebar();
    expect(html).not.toContain('data-tab-key="overview"');
    const extraHtml = renderToStaticMarkup(mockTabsState.current.tabBarExtraContent);
    expect(extraHtml).toContain("显示概览");
    const showOverviewBtn = mockTabsState.current.tabBarExtraContent.props.children[0].props.children;
    showOverviewBtn.props.onClick();
    expect(dispatch).toHaveBeenCalledWith({ type: "OPEN_RIGHT_SIDEBAR", tab: "overview" });

    const DefaultTabBar = ({ children }: any) =>
      children(React.createElement("span", { key: "web:https://example.com/" }, "Example"));
    renderToStaticMarkup(mockTabsState.current.renderTabBar({}, DefaultTabBar));
    const keys = mockDropdownState.current.menu.items.map((item: any) => item.key);
    expect(keys).toEqual(["refresh", "openInBrowser", "copy", "fullscreen", "copyTitle", "togglePin", "close", "closeOthers"]);
  });

  it("renders file type icons for viewer and online document preview tabs", () => {
    const docTarget: ViewerTarget = {
      type: "resource",
      name: "产品说明书",
      url: "artifacts/run-1/guide.pdf",
      downloadUrl: "artifacts/run-1/guide.pdf",
      contentKind: "pdf",
      source: {
        kind: "artifact",
        agentKey: "assistant",
        chatId: "chat_1",
        resourceId: "res_1",
        relativePath: "artifacts/run-1/guide.pdf",
      },
    };
    const previewTab: DocumentPreviewTabState = {
      key: getDocumentPreviewTabKey(docTarget),
      target: {
        type: "resource",
        name: "方案汇报.docx",
        url: "artifacts/run-1/deck.docx",
        downloadUrl: "artifacts/run-1/deck.docx",
        contentKind: "office",
      },
      status: "ready",
      previewUrl: "https://preview.example.com/view",
    };
    useAppState.mockReturnValue({
      ...createInitialState(),
      chatId: "chat_1",
      rightSidebarOpen: true,
      rightSidebarOpenTab: "viewer",
      viewerTabs: [docTarget],
      activeViewerKey: getViewerTargetKey(docTarget),
      documentPreviewTabs: [previewTab],
    });
    const html = renderRightSidebar();
    expect(html).toContain('alt="guide.pdf"');
    expect(html).toContain('alt="方案汇报.docx"');
    expect(html).not.toContain(">visibility<");
    expect(html).not.toContain(">preview<");
  });
});
