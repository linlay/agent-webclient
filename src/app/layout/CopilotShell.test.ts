import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createInitialState } from "@/app/state/state";
import {
  CopilotShell,
  createCopilotChatRoute,
} from "@/app/layout/CopilotShell";

const mockUiButtonProps: Array<Record<string, any>> = [];
const mockDiscardBTW = jest.fn();
const mockOpenCommandOverlay = jest.fn();
const mockOnFeedback = jest.fn();
let mockStageOnFeedback: unknown;
jest.mock("@/features/conversation/hooks/useRunFeedbackAction", () => ({
  useRunFeedbackAction: () => mockOnFeedback,
}));

const mockDeriveChatAction = { isDisabled: jest.fn(), execute: jest.fn() };
let mockStageDeriveChatAction: unknown;
jest.mock("@/features/conversation/hooks/useDeriveChatAction", () => ({
  useDeriveChatAction: () => mockDeriveChatAction,
}));

jest.mock("react-router-dom", () => ({
  useLocation: jest.fn(),
  useNavigate: jest.fn(),
  useParams: jest.fn(),
  useSearchParams: jest.fn(),
}));

jest.mock("@/app/state/AppContext", () => ({
  useAppState: jest.fn(),
  useAppDispatch: jest.fn(),
  useOptionalAppContext: jest.fn(() => null),
}));

jest.mock("@/app/layout/hooks/useAppRuntimes", () => ({
  useAppRuntimes: jest.fn(),
}));

jest.mock("@/shared/data", () => ({
  getAgent: jest.fn(),
}));

// Shell routing tests run effects synchronously; isolate search state, which has
// its own provider/control tests and must not set React state during SSR.
jest.mock("@/features/timeline/components/TimelineTextSearchProvider", () => ({
  TimelineTextSearchProvider: ({ children }: React.PropsWithChildren) => children,
}));
jest.mock("@/features/timeline/components/TimelineTextSearchControl", () => ({
  TimelineTextSearchControl: () => null,
}));

jest.mock("@/features/timeline/components/ConnectedConversationStage", () => ({
  ConnectedConversationStage: (props: {
    showEmptyState?: boolean;
    surfaceMode?: string;
    expectedChatId?: string;
    deriveChatAction: unknown;
    onFeedback: unknown;
  }) => {
    mockStageDeriveChatAction = props.deriveChatAction;
    mockStageOnFeedback = props.onFeedback;
    return React.createElement(
      "main",
      {
        className: "conversation-stage",
        "data-show-empty-state": String(props.showEmptyState),
        "data-surface-mode": props.surfaceMode,
        "data-expected-chat-id": props.expectedChatId,
      },
      "stage",
    );
  },
}));

jest.mock("@/app/layout/BottomDock", () => ({
  BottomDock: (props: { mode?: string }) =>
    React.createElement(
      "footer",
      { className: "bottom-dock", "data-mode": props.mode || "" },
      "dock",
    ),
}));

jest.mock("@/app/layout/LeftSidebar", () => ({
  LeftSidebar: () =>
    React.createElement("aside", { className: "left-sidebar" }, "left sidebar"),
}));

jest.mock("@/app/layout/sidebar/right/RightSidebar", () => ({
  RightSidebar: () =>
    React.createElement(
      "aside",
      { className: "right-sidebar" },
      "right sidebar",
    ),
}));

jest.mock("@/app/layout/TerminalDock", () => ({
  TerminalDock: () =>
    React.createElement("section", { className: "terminal-dock" }, "terminal"),
}));

jest.mock("@/app/layout/CommandStatusOverlay", () => ({
  CommandStatusOverlay: () => (
    React.createElement(
      "div",
      { className: "command-status-overlay" },
      "status overlay",
    )
  ),
}));

jest.mock("@/features/viewers/components/ContentViewerPanel", () => ({
  ContentViewerPanel: () => (
    React.createElement(
      "div",
      { className: "content-viewer-panel" },
      "attachment preview",
    )
  ),
}));

jest.mock("@/features/web-preview/components/WebPreviewPanel", () => ({
  WebPreviewPanel: ({ preview, refreshKey }: any) =>
    React.createElement("iframe", {
      className: "web-preview-panel",
      "data-refresh-key": String(refreshKey ?? 0),
      src: preview.url,
      title: preview.title,
    }),
}));

jest.mock("@/features/debug/components/DebugTab", () => ({
  DebugTab: () =>
    React.createElement("div", { className: "debug-tab" }, "debug tab"),
}));

jest.mock("@/features/overview/components/OverviewTab", () => ({
  OverviewTab: () =>
    React.createElement("div", { className: "overview-tab" }, "overview tab"),
}));

jest.mock("@/features/source/components/SourceDetailTab", () => ({
  SourceDetailTab: () =>
    React.createElement(
      "div",
      { className: "source-detail-tab" },
      "source detail",
    ),
}));

jest.mock("@/features/plan/components/PlanningPreviewTab", () => ({
  PlanningPreviewTab: () =>
    React.createElement(
      "div",
      { className: "planning-preview-tab" },
      "planning preview",
    ),
}));

jest.mock("@/features/btw/components/BtwTab", () => ({
  BtwTab: () =>
    React.createElement("div", { className: "btw-tab" }, "side question"),
}));

jest.mock("@/features/btw/components/BtwProvider", () => ({
  useBTW: () => ({ discardBTW: mockDiscardBTW }),
}));

jest.mock("@/shared/ui/UiButton", () => ({
  UiButton: ({ children, className = "", ...props }: Record<string, any>) => {
    mockUiButtonProps.push({ children, className, ...props });
    return React.createElement(
      "button",
      {
        className,
        "aria-label": props["aria-label"],
        title: props.title,
        disabled: props.disabled || props.loading,
      },
      children,
    );
  },
}));

jest.mock("@/features/settings/components/SettingsModal", () => ({
  SettingsModal: () =>
    React.createElement("div", { className: "settings-modal" }, "settings"),
}));

jest.mock("@/features/memory/components/MemoryModal", () => ({
  MemoryModal: () =>
    React.createElement("div", { className: "memory-info-modal" }, "memory"),
}));

jest.mock("@/features/command-center/components/CommandOverlayProvider", () => ({
  CommandOverlayProvider: ({ children }: { children: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children),
  useCommandOverlayActions: () => ({
    openCommandOverlay: mockOpenCommandOverlay,
    patchCommandOverlay: jest.fn(),
    closeCommandOverlay: jest.fn(),
  }),
  useCommandOverlayOpen: () => false,
}));

jest.mock("@/features/command-center/components/CommandOverlayHost", () => ({
  CommandOverlayHost: (props: { variant?: string }) =>
    React.createElement(
      "div",
      {
        className: "command-modal",
        "data-variant": props.variant || "default",
      },
      "command",
    ),
}));

jest.mock("@/features/search/components/GlobalSearchOverlay", () => ({
  GlobalSearchOverlay: () => null,
}));

jest.mock("@/features/shortcuts/components/GlobalShortcutLayer", () => ({
  GlobalShortcutLayer: () => null,
}));

jest.mock("@/features/debug/components/EventPopover", () => ({
  EventPopover: () =>
    React.createElement("div", { className: "event-popover" }, "event"),
}));

jest.mock("@/features/display/components/DisplayOverlay", () => ({
  DisplayOverlay: () =>
    React.createElement("div", { className: "display-overlay" }),
}));

jest.mock("@/shared/config/featureFlags", () => ({
  isDebugPanelEnabled: jest.fn(() => true),
  isSettingsMenuEnabled: jest.fn(() => true),
}));

jest.mock("@/shared/i18n", () => {
  const mockTranslate = (key: string, params?: Record<string, unknown>) =>
    params?.shortcut ? `${key} ${params.shortcut}` : key;

  return {
    t: mockTranslate,
    useI18n: () => ({
      t: mockTranslate,
    }),
  };
});

const { useAppState, useAppDispatch } = jest.requireMock(
  "@/app/state/AppContext",
) as {
  useAppState: jest.Mock;
  useAppDispatch: jest.Mock;
};

const { useAppRuntimes } = jest.requireMock(
  "@/app/layout/hooks/useAppRuntimes",
) as {
  useAppRuntimes: jest.Mock;
};

const { getAgent } = jest.requireMock("@/shared/data") as {
  getAgent: jest.Mock;
};

const { isDebugPanelEnabled } = jest.requireMock(
  "@/shared/config/featureFlags",
) as {
  isDebugPanelEnabled: jest.Mock;
};

const {
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} = jest.requireMock("react-router-dom") as {
  useLocation: jest.Mock;
  useNavigate: jest.Mock;
  useParams: jest.Mock;
  useSearchParams: jest.Mock;
};

const globalWithStorage = globalThis as typeof globalThis & {
  window?: {
    addEventListener: jest.Mock;
    dispatchEvent: jest.Mock;
    location: {
      pathname: string;
      search: string;
    };
    removeEventListener: jest.Mock;
  };
  CustomEvent?: typeof CustomEvent;
  localStorage?: {
    getItem: jest.Mock;
    setItem: jest.Mock;
    removeItem: jest.Mock;
  };
};

describe("CopilotShell", () => {
  const originalWindow = globalWithStorage.window;
  const originalCustomEvent = globalWithStorage.CustomEvent;
  const originalLocalStorage = globalWithStorage.localStorage;
  const navigate = jest.fn();

  afterEach(() => { jest.restoreAllMocks(); });

  beforeEach(() => {
    mockStageDeriveChatAction = undefined;
    mockStageOnFeedback = undefined;
    globalWithStorage.window = {
      addEventListener: jest.fn(),
      dispatchEvent: jest.fn(() => true),
      location: {
        pathname: "/copilot",
        search: "",
      },
      removeEventListener: jest.fn(),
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
    useSearchParams.mockReturnValue([new URLSearchParams("")]);
    useParams.mockReturnValue({});
    useLocation.mockReturnValue({ pathname: "/copilot" });
    useNavigate.mockReturnValue(navigate);
    navigate.mockClear();
    mockDiscardBTW.mockReset();
    mockOpenCommandOverlay.mockReset();
    mockUiButtonProps.length = 0;
    useAppState.mockReturnValue(createInitialState());
    useAppDispatch.mockReturnValue(jest.fn());
    useAppRuntimes.mockClear();
    getAgent.mockReset();
    getAgent.mockResolvedValue({ data: {} });
    isDebugPanelEnabled.mockReturnValue(true);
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

  it("renders the compact Copilot layout with stage and dock", () => {
    const html = renderToStaticMarkup(React.createElement(CopilotShell));

    expect(html).toContain("layout-copilot");
    expect(html).toContain("copilot-topbar");
    expect(html).toContain("conversation-stage");
    expect(mockStageDeriveChatAction).toBe(mockDeriveChatAction);
    expect(mockStageOnFeedback).toBe(mockOnFeedback);
    expect(html).toContain("bottom-dock");
    expect(html).toContain('data-show-empty-state="false"');
    expect(html).toContain('data-surface-mode="copilot"');
    expect(html).toContain('data-mode="copilot"');
    expect(html).toContain("command-modal");
    expect(html).toContain('data-variant="copilot"');
    expect(useAppRuntimes).toHaveBeenCalledTimes(1);
    expect(useAppRuntimes).toHaveBeenCalledWith({
      initialWorkerRefreshEnabled: true,
      targetChatId: "", routeReady: true,
    });
  });

  it("renders a single-line top bar without voice or mute controls", () => {
    const html = renderToStaticMarkup(React.createElement(CopilotShell));

    expect(html).toContain("copilot-topbar-row");
    expect(html).toContain("copilot-title-block");
    expect(html).toContain("copilot-worker-switch-btn");
    expect(html).toContain("swap_horiz");
    expect(html).toContain("edit_square");
    expect(html).toContain("history");
    expect(html).not.toContain("bug_report");
    expect(html).toContain("settings");
    expect(html).not.toContain(">call<");
    expect(html).not.toContain(">call_end<");
    expect(html).not.toContain("volume_up");
    expect(html).not.toContain("volume_off");
  });

  it("opens current Agent history in the Copilot drawer", () => {
    renderToStaticMarkup(React.createElement(CopilotShell));
    const historyButton = mockUiButtonProps.find(
      (props) => props["aria-label"] === "commandModal.history.title",
    );

    expect(historyButton).toBeDefined();
    historyButton?.onClick();
    expect(mockOpenCommandOverlay).toHaveBeenCalledWith({ type: "history" });
  });

  it("reserves top-bar space for the Desktop native Copilot close button", () => {
    useSearchParams.mockReturnValue([
      new URLSearchParams("wsSource=desktop-copilot"),
    ]);

    const html = renderToStaticMarkup(React.createElement(CopilotShell));

    expect(html).toContain("is-desktop-copilot-host");
  });

  it("does not reserve native close-button space outside the Desktop Copilot host", () => {
    const html = renderToStaticMarkup(React.createElement(CopilotShell));

    expect(html).not.toContain("is-desktop-copilot-host");
  });

  it("does not render desktop-only shell chrome", () => {
    const html = renderToStaticMarkup(React.createElement(CopilotShell));

    expect(html).not.toContain("left-sidebar");
    expect(html).not.toContain("right-sidebar");
    expect(html).not.toContain("terminal-dock");
  });

  it("hides the compact debug drawer trigger when debug is disabled", () => {
    isDebugPanelEnabled.mockReturnValue(false);

    const html = renderToStaticMarkup(React.createElement(CopilotShell));

    expect(html).not.toContain("bug_report");
  });

  it("does not render reused right-sidebar content", () => {
    useAppState.mockReturnValue({
      ...createInitialState(),
      rightSidebarOpen: true,
      rightSidebarOpenTab: "overview",
    });

    const html = renderToStaticMarkup(React.createElement(CopilotShell));

    expect(html).not.toContain("copilot-side-panel");
    expect(html).not.toContain("overview-tab");
  });

  it("does not render the side-question panel in copilot mode", () => {
    const dispatch = jest.fn();
    useAppState.mockReturnValue({
      ...createInitialState(),
      chatId: "chat_1",
      rightSidebarOpen: true,
      rightSidebarOpenTab: "btw",
    });
    useAppDispatch.mockReturnValue(dispatch);

    const html = renderToStaticMarkup(React.createElement(CopilotShell));

    expect(html).not.toContain("copilot-side-panel");
    expect(html).not.toContain("btw-tab");
  });

  it("does not render web previews in a copilot side panel", () => {
    useAppState.mockReturnValue({
      ...createInitialState(),
      rightSidebarOpen: true,
      rightSidebarOpenTab: "web",
      webPreviews: [
        { title: "百度", url: "https://www.baidu.com/" },
        { title: "Example", url: "https://example.com/" },
      ],
      webPreviewRefreshRevisionByUrl: new Map([
        ["https://www.baidu.com/", 4],
      ]),
      activeWebPreviewUrl: "https://www.baidu.com/",
    });

    const html = renderToStaticMarkup(React.createElement(CopilotShell));

    expect(html).not.toContain("copilot-side-panel");
    expect(html).not.toContain("copilot-web-preview-tabs");
  });

  it("does not auto-select the first loaded agent when agentKey is absent", () => {
    const dispatch = jest.fn();
    const dispatchEvent = globalWithStorage.window?.dispatchEvent as jest.Mock;
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [
        { key: "first-agent", name: "First Agent" },
        { key: "second-agent", name: "Second Agent" },
      ],
    });
    useAppDispatch.mockReturnValue(dispatch);

    renderToStaticMarkup(React.createElement(CopilotShell));

    expect(dispatch).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "SET_WORKER_SELECTION_KEY" }),
    );
    expect(dispatch).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "SET_PENDING_NEW_CHAT_AGENT_KEY" }),
    );
    expect(dispatchEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "agent:start-new-conversation" }),
    );
    expect(navigate).not.toHaveBeenCalled();

    useEffectSpy.mockRestore();
  });

  it("initializes the route agent conversation on /copilot/:agentKey without navigating", () => {
    const dispatch = jest.fn();
    const dispatchEvent = globalWithStorage.window?.dispatchEvent as jest.Mock;
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useLocation.mockReturnValue({ pathname: "/copilot/first-agent" });
    useParams.mockReturnValue({ agentKey: "first-agent" });
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [
        { key: "first-agent", name: "First Agent" },
        { key: "second-agent", name: "Second Agent" },
      ],
      workerSelectionKey: "agent:first-agent",
    });
    useAppDispatch.mockReturnValue(dispatch);

    renderToStaticMarkup(React.createElement(CopilotShell));

    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_WORKER_SELECTION_KEY",
      workerKey: "agent:first-agent",
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_PENDING_NEW_CHAT_AGENT_KEY",
      agentKey: "first-agent",
    });
    expect(dispatchEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "agent:start-new-conversation",
        detail: {
          agentKey: "first-agent",
          preserveWorkerContext: true,
          focusComposerOnComplete: true,
        },
      }),
    );
    expect(navigate).not.toHaveBeenCalled();

    useEffectSpy.mockRestore();
  });

  it("builds a canonical copilot chat route while preserving host parameters", () => {
    expect(
      createCopilotChatRoute(
        "zenmi",
        new URLSearchParams(
          "agentKey=legacy&lang=zh&theme=light&hostTheme=dark&wsSource=desktop-copilot&reference=%7B%22type%22%3A%22skill%22%2C%22id%22%3A%22poster-studio%22%7D&newChat=123&history=1",
        ),
        "d8c73338-7e4b-49ad-a134-bc15b16ef3ed",
      ),
    ).toBe(
      "/copilot/zenmi?lang=zh&theme=light&hostTheme=dark&wsSource=desktop-copilot&reference=%7B%22type%22%3A%22skill%22%2C%22id%22%3A%22poster-studio%22%7D&chatId=d8c73338-7e4b-49ad-a134-bc15b16ef3ed",
    );
  });

  it("promotes a new copilot live session to its stable chat URL without loading history", () => {
    const dispatchEvent = globalWithStorage.window?.dispatchEvent as jest.Mock;
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useLocation.mockReturnValue({ pathname: "/copilot/zenmi" });
    useParams.mockReturnValue({ agentKey: "zenmi" });
    useSearchParams.mockReturnValue([
      new URLSearchParams("lang=zh&theme=light"),
    ]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [{ key: "zenmi", name: "Zenmi" }],
      workerSelectionKey: "agent:zenmi",
    });

    renderToStaticMarkup(React.createElement(CopilotShell));

    const registration = (
      globalWithStorage.window?.addEventListener as jest.Mock
    ).mock.calls.find(([type]) => type === "agent:new-chat-created");
    expect(registration).toBeDefined();
    const listener = registration?.[1] as EventListener;
    listener(
      new CustomEvent("agent:new-chat-created", {
        detail: {
          agentKey: "zenmi",
          chatId: "d8c73338-7e4b-49ad-a134-bc15b16ef3ed",
        },
      }),
    );

    expect(navigate).toHaveBeenCalledWith(
      "/copilot/zenmi?lang=zh&theme=light&chatId=d8c73338-7e4b-49ad-a134-bc15b16ef3ed",
      { replace: true },
    );
    expect(dispatchEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "agent:load-chat" }),
    );

    useEffectSpy.mockRestore();
  });

  it("syncs an explicitly loaded copilot history chat without dispatching a second load", () => {
    const dispatchEvent = globalWithStorage.window?.dispatchEvent as jest.Mock;
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useLocation.mockReturnValue({ pathname: "/copilot/zenmi" });
    useParams.mockReturnValue({ agentKey: "zenmi" });
    useSearchParams.mockReturnValue([
      new URLSearchParams(
        "lang=zh&theme=light&reference=%7B%22type%22%3A%22skill%22%2C%22id%22%3A%22poster-studio%22%7D&chatId=old-chat",
      ),
    ]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [{ key: "zenmi", name: "Zenmi" }],
      workerSelectionKey: "agent:zenmi",
    });

    renderToStaticMarkup(React.createElement(CopilotShell));

    const registration = (
      globalWithStorage.window?.addEventListener as jest.Mock
    ).mock.calls.find(([type]) => type === "agent:load-chat");
    expect(registration).toBeDefined();
    const listener = registration?.[1] as EventListener;
    listener(
      new CustomEvent("agent:load-chat", {
        detail: { chatId: "history-chat" },
      }),
    );

    expect(navigate).toHaveBeenCalledWith(
      "/copilot/zenmi?lang=zh&theme=light&reference=%7B%22type%22%3A%22skill%22%2C%22id%22%3A%22poster-studio%22%7D&chatId=history-chat",
    );
    expect(
      dispatchEvent.mock.calls.filter(
        ([event]) => (event as Event).type === "agent:load-chat",
      ),
    ).toHaveLength(0);

    useEffectSpy.mockRestore();
  });

  it("clears the copilot chat URL when starting another conversation", () => {
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useLocation.mockReturnValue({ pathname: "/copilot/zenmi" });
    useParams.mockReturnValue({ agentKey: "zenmi" });
    useSearchParams.mockReturnValue([
      new URLSearchParams("lang=zh&theme=light&chatId=old-chat"),
    ]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [{ key: "zenmi", name: "Zenmi" }],
      workerSelectionKey: "agent:zenmi",
    });

    renderToStaticMarkup(React.createElement(CopilotShell));

    const registration = (
      globalWithStorage.window?.addEventListener as jest.Mock
    ).mock.calls.find(([type]) => type === "agent:start-new-conversation");
    expect(registration).toBeDefined();
    const listener = registration?.[1] as EventListener;
    listener(
      new CustomEvent("agent:start-new-conversation", {
        detail: { agentKey: "zenmi" },
      }),
    );

    expect(navigate).toHaveBeenCalledWith(
      "/copilot/zenmi?lang=zh&theme=light",
    );

    useEffectSpy.mockRestore();
  });

  it("updates the copilot URL when the user selects another agent on the bare route", () => {
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [
        { key: "first-agent", name: "First Agent" },
        { key: "second-agent", name: "Second Agent" },
      ],
    });

    renderToStaticMarkup(React.createElement(CopilotShell));
    const selectWorkerHandler = (
      globalWithStorage.window?.addEventListener as jest.Mock
    ).mock.calls.find(([type]) => type === "agent:select-worker")?.[1];
    selectWorkerHandler(
      new CustomEvent("agent:select-worker", {
        detail: { workerKey: "agent:second-agent" },
      }),
    );

    expect(navigate).toHaveBeenCalledWith("/copilot/second-agent");

    useEffectSpy.mockRestore();
  });

  it("updates the copilot URL when the user selects another agent on an agent route", () => {
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useLocation.mockReturnValue({ pathname: "/copilot/first-agent" });
    useParams.mockReturnValue({ agentKey: "first-agent" });
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [
        { key: "first-agent", name: "First Agent" },
        { key: "second-agent", name: "Second Agent" },
      ],
    });

    renderToStaticMarkup(React.createElement(CopilotShell));
    const selectWorkerHandler = (
      globalWithStorage.window?.addEventListener as jest.Mock
    ).mock.calls.find(([type]) => type === "agent:select-worker")?.[1];
    selectWorkerHandler(
      new CustomEvent("agent:select-worker", {
        detail: { workerKey: "agent:second-agent" },
      }),
    );

    expect(navigate).toHaveBeenCalledWith("/copilot/second-agent");

    useEffectSpy.mockRestore();
  });

  it("clears chat identity and preserves host parameters when selecting another agent", () => {
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useLocation.mockReturnValue({ pathname: "/copilot/first-agent" });
    useParams.mockReturnValue({ agentKey: "first-agent" });
    useSearchParams.mockReturnValue([
      new URLSearchParams(
        "lang=zh&theme=light&reference=%7B%22type%22%3A%22skill%22%2C%22id%22%3A%22poster-studio%22%7D&chatId=old-chat",
      ),
    ]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [
        { key: "first-agent", name: "First Agent" },
        { key: "second-agent", name: "Second Agent" },
      ],
    });

    renderToStaticMarkup(React.createElement(CopilotShell));
    const selectWorkerHandler = (
      globalWithStorage.window?.addEventListener as jest.Mock
    ).mock.calls.find(([type]) => type === "agent:select-worker")?.[1];
    selectWorkerHandler(
      new CustomEvent("agent:select-worker", {
        detail: { workerKey: "agent:second-agent" },
      }),
    );

    expect(navigate).toHaveBeenCalledWith(
      "/copilot/second-agent?lang=zh&theme=light",
    );

    useEffectSpy.mockRestore();
  });

  it("clears the copilot agent URL when the user selects a team", () => {
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useLocation.mockReturnValue({ pathname: "/copilot/first-agent" });
    useParams.mockReturnValue({ agentKey: "first-agent" });
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [
        { key: "first-agent", name: "First Agent" },
        { key: "second-agent", name: "Second Agent" },
      ],
    });

    renderToStaticMarkup(React.createElement(CopilotShell));
    const selectWorkerHandler = (
      globalWithStorage.window?.addEventListener as jest.Mock
    ).mock.calls.find(([type]) => type === "agent:select-worker")?.[1];
    selectWorkerHandler(
      new CustomEvent("agent:select-worker", {
        detail: { workerKey: "team:default" },
      }),
    );

    expect(navigate).toHaveBeenCalledWith("/copilot");

    useEffectSpy.mockRestore();
  });

  it("starts the requested agent conversation from the copilot path", () => {
    const dispatch = jest.fn();
    const dispatchEvent = globalWithStorage.window?.dispatchEvent as jest.Mock;
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useParams.mockReturnValue({ agentKey: "demo-agent" });
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [
        { key: "first-agent", name: "First Agent" },
        { key: "demo-agent", name: "Demo Agent" },
      ],
    });
    useAppDispatch.mockReturnValue(dispatch);

    renderToStaticMarkup(React.createElement(CopilotShell));

    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_WORKER_SELECTION_KEY",
      workerKey: "agent:demo-agent",
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_PENDING_NEW_CHAT_AGENT_KEY",
      agentKey: "demo-agent",
    });
    expect(dispatchEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "agent:start-new-conversation",
        detail: {
          agentKey: "demo-agent",
          preserveWorkerContext: true,
          focusComposerOnComplete: true,
        },
      }),
    );

    useEffectSpy.mockRestore();
  });

  it("waits for the requested route agent before selecting an initially missing worker", () => {
    const dispatch = jest.fn();
    const dispatchEvent = globalWithStorage.window?.dispatchEvent as jest.Mock;
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useParams.mockReturnValue({ agentKey: "missing-agent" });
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [
        { key: "first-agent", name: "First Agent" },
        { key: "demo-agent", name: "Demo Agent" },
      ],
    });
    useAppDispatch.mockReturnValue(dispatch);

    renderToStaticMarkup(React.createElement(CopilotShell));

    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({
      type: "SET_WORKER_SELECTION_KEY",
    }));
    expect(dispatchEvent).not.toHaveBeenCalledWith(expect.objectContaining({
      type: "agent:start-new-conversation",
    }));
    expect(getAgent).toHaveBeenCalledWith("missing-agent");
    expect(useAppRuntimes).toHaveBeenCalledWith({
      initialWorkerRefreshEnabled: false,
      targetChatId: "", routeReady: false,
    });

    // Once the asynchronous detail has populated the catalog, apply the route.
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [{ key: "missing-agent", name: "Loaded Agent" }],
    });
    renderToStaticMarkup(React.createElement(CopilotShell));
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_WORKER_SELECTION_KEY",
      workerKey: "agent:missing-agent",
    });
    expect(dispatchEvent).toHaveBeenCalledWith(expect.objectContaining({
      type: "agent:start-new-conversation",
      detail: {
        agentKey: "missing-agent",
        preserveWorkerContext: true,
        focusComposerOnComplete: true,
      },
    }));

    useEffectSpy.mockRestore();
  });

  it("starts the requested agent conversation from the copilot query", () => {
    const dispatch = jest.fn();
    const dispatchEvent = globalWithStorage.window?.dispatchEvent as jest.Mock;
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useParams.mockReturnValue({ agentKey: "demo-agent" });
    useSearchParams.mockReturnValue([new URLSearchParams()]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [
        { key: "first-agent", name: "First Agent" },
        { key: "demo-agent", name: "Demo Agent" },
      ],
    });
    useAppDispatch.mockReturnValue(dispatch);

    renderToStaticMarkup(React.createElement(CopilotShell));

    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_WORKER_SELECTION_KEY",
      workerKey: "agent:demo-agent",
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_PENDING_NEW_CHAT_AGENT_KEY",
      agentKey: "demo-agent",
    });
    expect(dispatchEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "agent:start-new-conversation",
        detail: {
          agentKey: "demo-agent",
          preserveWorkerContext: true,
          focusComposerOnComplete: true,
        },
      }),
    );

    useEffectSpy.mockRestore();
  });

  it("loads the requested chat from the copilot query", () => {
    const dispatch = jest.fn();
    const dispatchEvent = globalWithStorage.window?.dispatchEvent as jest.Mock;
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useParams.mockReturnValue({ agentKey: "demo-agent" });
    useSearchParams.mockReturnValue([new URLSearchParams("chatId=chat-123")]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [
        { key: "first-agent", name: "First Agent" },
        { key: "demo-agent", name: "Demo Agent" },
      ],
    });
    useAppDispatch.mockReturnValue(dispatch);

    renderToStaticMarkup(React.createElement(CopilotShell));

    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({
      type: "SET_WORKER_SELECTION_KEY",
    }));
    expect(useAppRuntimes).toHaveBeenCalledWith(expect.objectContaining({
      targetChatId: "chat-123",
    }));
    expect(dispatchEvent).not.toHaveBeenCalledWith(expect.objectContaining({ type: "agent:load-chat" }));
    expect(dispatchEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({
        type: "agent:start-new-conversation",
      }),
    );

    useEffectSpy.mockRestore();
  });
});
