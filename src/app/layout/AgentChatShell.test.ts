import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nProvider } from "@/shared/i18n";
import { createInitialState } from "@/app/state/state";
import { AppShell } from "@/app/layout/AppShell";
import {
  AgentChatShell,
  GroupChatShell,
  claimNewChatAgentRefresh,
  consumeLiveSessionPromotion,
  createChatRouteKey,
  createExplicitNewChatRoute,
  createNewChatTimestamp,
  createNewChatRouteKey,
  createResolvedNewChatRoute,
  isAgentRouteAuthenticationError,
  parseComposerPrefillPayload,
  parseNewChatTimestamp,
  resolveNewChatResendRouteAction,
} from "@/app/layout/AgentChatShell";
import { ApiError } from "@/shared/data/api/http";
import type { Chat } from "@/features/chats/lib/chatState";
import type { WorkerRow } from "@/features/workers/lib/workerState";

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
  useNavigate: jest.fn(),
  useParams: jest.fn(),
  useSearchParams: jest.fn(),
}));

jest.mock("@/app/state/AppContext", () => ({
  useAppState: jest.fn(),
  useAppDispatch: jest.fn(),
  useOptionalAppContext: jest.fn(),
}));

jest.mock("@/app/layout/hooks/useAppRuntimes", () => ({
  useAppRuntimes: jest.fn(),
}));

jest.mock("@/app/layout/TopNav", () => ({
  TopNav: () => React.createElement("nav", { className: "top-nav" }, "top"),
}));

jest.mock("@/features/timeline/components/ConversationStage", () => ({
  ConversationStage: ({
    showEmptyState,
    surfaceMode,
    expectedChatId,
    deriveChatAction,
    onFeedback,
  }: {
    showEmptyState?: boolean;
    surfaceMode?: string;
    expectedChatId?: string;
    deriveChatAction: unknown;
    onFeedback: unknown;
  }) => {
    mockStageDeriveChatAction = deriveChatAction;
    mockStageOnFeedback = onFeedback;
    return React.createElement(
      "main",
      {
        className: "conversation-stage",
        "data-show-empty-state": String(showEmptyState ?? true),
        "data-surface-mode": surfaceMode,
        "data-expected-chat-id": expectedChatId,
      },
      "stage",
    );
  },
}));

jest.mock("@/features/timeline/components/ConnectedConversationStage", () => ({
  ConnectedConversationStage: ({
    showEmptyState,
    surfaceMode,
    expectedChatId,
    deriveChatAction,
    onFeedback,
  }: {
    showEmptyState?: boolean;
    surfaceMode?: string;
    expectedChatId?: string;
    deriveChatAction: unknown;
    onFeedback: unknown;
  }) => {
    mockStageDeriveChatAction = deriveChatAction;
    mockStageOnFeedback = onFeedback;
    return React.createElement(
      "main",
      {
        className: "conversation-stage",
        "data-show-empty-state": String(showEmptyState ?? true),
        "data-surface-mode": surfaceMode,
        "data-expected-chat-id": expectedChatId,
      },
      "stage",
    );
  },
}));

jest.mock("@/app/layout/BottomDock", () => ({
  BottomDock: () =>
    React.createElement("footer", { className: "bottom-dock" }, "dock"),
}));

jest.mock("@/features/timeline/components/TimelineTextSearchProvider", () => ({
  TimelineTextSearchProvider: ({ children }: { children: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children),
}));

jest.mock("@/app/layout/LeftSidebar", () => ({
  LeftSidebar: () =>
    React.createElement("aside", { className: "left-sidebar" }, "left"),
}));

jest.mock("@/features/chats/components/SidebarHistorySection", () => ({
  SidebarHistorySection: ({ open }: any) =>
    open
      ? React.createElement(
          "section",
          {
            className: "worker-history-modal",
          },
          "history",
        )
      : null,
}));

jest.mock("@/shared/data", () => ({
  getAgent: jest.fn(() =>
    Promise.resolve({
      data: { key: "demo-agent", name: "Demo Agent", role: "Worker" },
    }),
  ),
  getChats: jest.fn(() => Promise.resolve({ data: [] })),
}));

jest.mock("@/app/layout/sidebar/right/RightSidebar", () => ({
  RightSidebar: () =>
    React.createElement("aside", { className: "right-sidebar" }, "right"),
}));

jest.mock("@/app/layout/TerminalDock", () => ({
  TerminalDock: () =>
    React.createElement("section", { className: "terminal-dock" }, "terminal"),
}));

jest.mock("@/app/layout/CommandStatusOverlay", () => ({
  CommandStatusOverlay: () =>
    React.createElement("div", { className: "command-status-overlay" }, "status"),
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
    openCommandOverlay: jest.fn(),
    patchCommandOverlay: jest.fn(),
    closeCommandOverlay: jest.fn(),
  }),
  useCommandOverlayOpen: () => false,
}));

jest.mock("@/features/search/components/GlobalSearchOverlayProvider", () => ({
  GlobalSearchOverlayProvider: ({ children }: { children: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children),
  useGlobalSearchActions: () => ({
    openGlobalSearch: jest.fn(),
    closeGlobalSearch: jest.fn(),
  }),
  useGlobalSearchOpen: () => false,
}));

jest.mock("@/features/search/components/GlobalSearchOverlay", () => ({
  GlobalSearchOverlay: () => null,
}));

jest.mock("@/features/command-center/components/CommandOverlayHost", () => ({
  CommandOverlayHost: () =>
    React.createElement("div", { className: "command-modal" }, "command"),
}));

jest.mock("@/features/debug/components/EventPopover", () => ({
  EventPopover: () =>
    React.createElement("div", { className: "event-popover" }, "event"),
}));

jest.mock("@/features/display/components/DisplayOverlay", () => ({
  DisplayOverlay: () =>
    React.createElement("div", { className: "display-overlay" }),
}));

const { useNavigate, useParams, useSearchParams } = jest.requireMock("react-router-dom") as {
  useNavigate: jest.Mock;
  useParams: jest.Mock;
  useSearchParams: jest.Mock;
};

const { useAppState, useAppDispatch, useOptionalAppContext } = jest.requireMock(
  "@/app/state/AppContext",
) as {
  useAppState: jest.Mock;
  useAppDispatch: jest.Mock;
  useOptionalAppContext: jest.Mock;
};

const { useAppRuntimes } = jest.requireMock(
  "@/app/layout/hooks/useAppRuntimes",
) as {
  useAppRuntimes: jest.Mock;
};

const { getAgent } = jest.requireMock(
  "@/shared/data",
) as {
  getAgent: jest.Mock;
};

const refreshWorkerData = jest.fn(() => Promise.resolve());
const loadAgents = jest.fn(() => Promise.resolve());
const startNewConversation = jest.fn();

/** 模型选择字段齐全的路由 Agent 摘要，无需再拉取详情即可激活路由。 */
const routeReadyModelSelection = {
  modelKey: "gpt-5.5",
  reasoningEffort: "HIGH" as const,
};

const flushPromises = async () => {
  await Promise.resolve();
};

const globalWithDom = globalThis as typeof globalThis & {
  window?: {
    addEventListener: jest.Mock;
    dispatchEvent: jest.Mock;
    removeEventListener: jest.Mock;
    electronAPI?: {
      onFromMain: jest.Mock;
    };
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
  CustomEvent?: typeof CustomEvent;
};

describe("AgentChatShell", () => {
  it("accepts a complete one-shot composer Skill prefill", () => {
    expect(parseComposerPrefillPayload(new URLSearchParams(
      "composerDraft=Create+a+Skill&composerSkill=skill-creator",
    ))).toEqual({
      draft: "Create a Skill",
      skillId: "skill-creator",
    });
    expect(parseComposerPrefillPayload(new URLSearchParams(
      "composerDraft=Use+meeting&composerSkill=wecom%2Fmeeting",
    ))).toEqual({ draft: "Use meeting", skillId: "wecom/meeting" });
  });

  it("validates a single HTTP(S) URL prefill without normalizing its address", () => {
    const url = "https://example.com/docs?q=a%26b&author=O'Neil#intro";
    expect(parseComposerPrefillPayload(new URLSearchParams({ composerDraft: "", composerUrl: url })))
      .toEqual({ draft: "", url });
    for (const invalid of ["https:///example.com", "https://@example.com", "file:///tmp/notes", "https://example.com/a b", "https://example.com/<path>"]) {
      expect(parseComposerPrefillPayload(new URLSearchParams({ composerDraft: "Review", composerUrl: invalid })))
        .toBeNull();
    }
    expect(parseComposerPrefillPayload(new URLSearchParams([
      ["composerDraft", "Review"], ["composerUrl", url], ["composerUrl", url],
    ]))).toBeNull();
  });

  it("accepts a standalone composer draft without selecting a Skill", () => {
    expect(parseComposerPrefillPayload(new URLSearchParams(
      "composerDraft=Create+a+Skill",
    ))).toEqual({ draft: "Create a Skill" });
  });

  it("distinguishes an omitted draft from an explicit empty new-chat intent", () => {
    expect(parseComposerPrefillPayload(new URLSearchParams())).toBeNull();
    expect(parseComposerPrefillPayload(new URLSearchParams({ composerDraft: "" })))
      .toEqual({ draft: "" });
    expect(parseComposerPrefillPayload(new URLSearchParams({ composerDraft: "", composerSkill: "platform-admin" })))
      .toBeNull();
    expect(parseComposerPrefillPayload(new URLSearchParams({ composerDraft: "  " })))
      .toBeNull();
    expect(parseComposerPrefillPayload(new URLSearchParams("composerDraft=a&composerDraft=b")))
      .toBeNull();
    expect(parseComposerPrefillPayload(new URLSearchParams("composerDraft=a&composerSkill=skill-creator&composerSkill=platform-admin")))
      .toBeNull();
  });

  it.each(["bad/../key", "", " ", "UPPERCASE"])(
    "rejects an explicitly invalid composer Skill: %j",
    (skillId) => {
      expect(parseComposerPrefillPayload(new URLSearchParams({
        composerDraft: "Create a Skill",
        composerSkill: skillId,
      }))).toBeNull();
    },
  );

  it("rejects whitespace-only drafts and preserves the 2048-character limit", () => {
    expect(parseComposerPrefillPayload(new URLSearchParams())).toBeNull();
    expect(parseComposerPrefillPayload(new URLSearchParams({
      composerDraft: "  ",
      composerSkill: "skill-creator",
    }))).toBeNull();
    expect(parseComposerPrefillPayload(new URLSearchParams({
      composerDraft: "a".repeat(2048),
    }))).toEqual({ draft: "a".repeat(2048) });
    expect(parseComposerPrefillPayload(new URLSearchParams({
      composerDraft: "a".repeat(2049),
    }))).toBeNull();
  });

  it("classifies only an API 401 as an authentication failure", () => {
    expect(isAgentRouteAuthenticationError(new ApiError("unauthorized", { status: 401 }))).toBe(true);
    expect(isAgentRouteAuthenticationError(new ApiError("upstream", { status: 502 }))).toBe(false);
    expect(isAgentRouteAuthenticationError(new Error("network down"))).toBe(false);
  });
  const originalWindow = globalWithDom.window;
  const originalCustomEvent = globalWithDom.CustomEvent;
  const originalLocalStorage = globalWithDom.localStorage;
  const navigateMock = jest.fn();

  beforeEach(() => {
    mockStageDeriveChatAction = undefined;
    mockStageOnFeedback = undefined;
    globalWithDom.window = {
      addEventListener: jest.fn(),
      dispatchEvent: jest.fn(() => true),
      removeEventListener: jest.fn(),
      location: {
        pathname: "/agent/demo-agent",
        search: "",
      },
    };
    globalWithDom.CustomEvent = class TestCustomEvent<T = unknown> extends Event {
      detail: T;

      constructor(type: string, init?: CustomEventInit<T>) {
        super(type);
        this.detail = init?.detail as T;
      }
    } as typeof CustomEvent;
    globalWithDom.localStorage = {
      getItem: jest.fn(() => null),
      setItem: jest.fn(),
      removeItem: jest.fn(),
    };
    useParams.mockReturnValue({ agentKey: "demo-agent" });
    useSearchParams.mockReturnValue([new URLSearchParams("")]);
    useNavigate.mockReturnValue(navigateMock);
    navigateMock.mockClear();
    useAppState.mockReturnValue(createInitialState());
    useAppDispatch.mockReturnValue(jest.fn());
    useOptionalAppContext.mockReturnValue(null);
    useAppRuntimes.mockClear();
    startNewConversation.mockClear();
    useAppRuntimes.mockReturnValue({
      loadAgents,
      refreshWorkerData,
      startNewConversation,
    });
    loadAgents.mockReset();
    loadAgents.mockResolvedValue(undefined);
    refreshWorkerData.mockClear();
    getAgent.mockReset();
    getAgent.mockResolvedValue({
      data: {
        key: "demo-agent",
        name: "Demo Agent",
        role: "Worker",
        mode: "CODER",
      },
    });
  });

  afterAll(() => {
    if (originalWindow) {
      globalWithDom.window = originalWindow;
    } else {
      delete globalWithDom.window;
    }
    if (originalCustomEvent) {
      globalWithDom.CustomEvent = originalCustomEvent;
    } else {
      delete globalWithDom.CustomEvent;
    }
    if (originalLocalStorage) {
      globalWithDom.localStorage = originalLocalStorage;
    } else {
      delete globalWithDom.localStorage;
    }
  });

  it("keeps the personal Chat runtime inactive while a Desktop room is being verified", () => {
    useSearchParams.mockReturnValue([new URLSearchParams("groupUser=alice&roomId=g1")]);
    useAppState.mockReturnValue({ ...createInitialState(), chatId: "private" });
    const html = renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en-US", persistLocale: false },
      React.createElement(GroupChatShell)));
    expect(html).toContain("agent-route-loading-page");
    expect(html).not.toContain("conversation-stage");
    expect(useAppRuntimes).not.toHaveBeenCalled();
  });

  it("renders a loading page while the route agent is not ready", () => {
    const html = renderToStaticMarkup(React.createElement(I18nProvider, { locale: "zh-CN", persistLocale: false }, React.createElement(AgentChatShell)));

    expect(html).toContain("agent-route-loading-page");
    expect(html).toContain("正在加载智能体");
    expect(html).not.toContain("conversation-stage");
    expect(useAppRuntimes).toHaveBeenCalledTimes(1);
    expect(useAppRuntimes).toHaveBeenCalledWith({
      initialWorkerRefreshEnabled: false,
      targetChatId: "", routeReady: false,
    });
  });

  it("hydrates an unknown route agent before route activation", async () => {
    const dispatch = jest.fn();
    const dispatchEvent = globalWithDom.window?.dispatchEvent as jest.Mock;
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useAppState.mockReturnValue(createInitialState());
    useAppDispatch.mockReturnValue(dispatch);

    renderToStaticMarkup(React.createElement(AgentChatShell));

    expect(getAgent).toHaveBeenCalledWith("demo-agent");
    expect(dispatch).not.toHaveBeenCalledWith({
      type: "SET_WORKER_SELECTION_KEY",
      workerKey: "agent:demo-agent",
    });
    expect(dispatchEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({
        type: "agent:start-new-conversation",
      }),
    );

    await flushPromises();

    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_CURRENT_AGENT",
      agent: {
          key: "demo-agent",
          name: "Demo Agent",
          role: "Worker",
          mode: "CODER",
        },
    });

    useEffectSpy.mockRestore();
  });

  it("hydrates ACP route agent summaries before route activation", async () => {
    const dispatch = jest.fn();
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    getAgent.mockResolvedValueOnce({
      data: {
        key: "demo-agent",
        name: "Demo Agent",
        role: "Worker",
        mode: "", engine: "acp",
        meta: { engineId: "codex/agent" },
      },
    });
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [
        {
          key: "demo-agent",
          name: "Demo Agent",
          role: "Worker",
          mode: "", engine: "acp",
          meta: { engineId: "codex/agent" },
        },
      ],
    });
    useAppDispatch.mockReturnValue(dispatch);

    renderToStaticMarkup(React.createElement(AgentChatShell));

    expect(getAgent).toHaveBeenCalledWith("demo-agent");
    expect(dispatch).not.toHaveBeenCalledWith({
      type: "SET_WORKER_SELECTION_KEY",
      workerKey: "agent:demo-agent",
    });

    await flushPromises();

    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_CURRENT_AGENT",
      agent: expect.objectContaining({
          key: "demo-agent",
          mode: "", engine: "acp",
          meta: { engineId: "codex/agent" },
        }),
    });

    useEffectSpy.mockRestore();
  });

  it("shows a route error when route agent hydration fails", async () => {
    const dispatch = jest.fn();
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    getAgent.mockRejectedValueOnce(new Error("network down"));
    useAppState.mockReturnValue(createInitialState());
    useAppDispatch.mockReturnValue(dispatch);

    renderToStaticMarkup(React.createElement(AgentChatShell));
    await flushPromises();

    expect(dispatch).toHaveBeenCalledWith({
      type: "APPEND_DEBUG",
      line: "[loadAgent error] network down",
    });
    expect(dispatch).not.toHaveBeenCalledWith({
      type: "SET_CURRENT_AGENT",
      agent: expect.objectContaining({
          key: "demo-agent",
          mode: "CODER",
        }),
    });

    useEffectSpy.mockRestore();
  });

  it("renders the desktop chat layout without the left sidebar once the route agent is ready", () => {
    useAppState.mockReturnValue({
      ...createInitialState(),
      currentAgent: { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "REACT", ...routeReadyModelSelection },
      agents: [
        { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "REACT", ...routeReadyModelSelection },
      ],
      workerSelectionKey: "agent:demo-agent",
    });

    const html = renderToStaticMarkup(React.createElement(AgentChatShell));

    expect(html).toContain("layout-agent-route");
    expect(html).toContain("top-nav");
    expect(html).toContain("conversation-stage");
    expect(mockStageDeriveChatAction).toBe(mockDeriveChatAction);
    expect(mockStageOnFeedback).toBe(mockOnFeedback);
    expect(html).toContain('data-show-empty-state="true"');
    expect(html).toContain("bottom-dock");
    expect(html).not.toContain("right-sidebar");
    expect(html).not.toContain("terminal-dock");
    expect(html).not.toContain('<aside class="left-sidebar"');
    expect(useAppRuntimes).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["BOT", "work"], ["GENERAL", "chat"], ["CODER", "chat"], ["KBASE", "chat"],
  ])("uses the same main chat for %s with %s presentation", (mode, expected) => {
    const agent = { key: "selected", name: "Selected", mode };
    useAppState.mockReturnValue({
      ...createInitialState(), agents: [agent], workerSelectionKey: "agent:selected",
      currentAgent: { key: "previous", mode: mode === "BOT" ? "GENERAL" : "BOT" },
    });
    const html = renderToStaticMarkup(React.createElement(AppShell));
    expect(html).toContain(`data-main-chat-mode="${expected}"`);
    for (const region of ["top-nav", "conversation-stage", "bottom-dock"]) {
      expect(html.split(`class="${region}"`)).toHaveLength(2);
    }
  });

  it("injects the same conversation action into the main shell stage", () => {
    const html = renderToStaticMarkup(React.createElement(AppShell));
    expect(html).toContain("conversation-stage");
    expect(mockStageDeriveChatAction).toBe(mockDeriveChatAction);
    expect(mockStageOnFeedback).toBe(mockOnFeedback);
  });

  it("does not start a blank conversation for a bare agent route", () => {
    const dispatch = jest.fn();
    const dispatchEvent = globalWithDom.window?.dispatchEvent as jest.Mock;
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useAppState.mockReturnValue({
      ...createInitialState(),
      currentAgent: { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "CODER", ...routeReadyModelSelection },
      agents: [
        { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "CODER", ...routeReadyModelSelection },
      ],
      workerSelectionKey: "agent:demo-agent",
    });
    useAppDispatch.mockReturnValue(dispatch);

    renderToStaticMarkup(React.createElement(AgentChatShell));

    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_WORKER_SELECTION_KEY",
      workerKey: "agent:demo-agent",
    });
    expect(dispatchEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({
        type: "agent:start-new-conversation",
      }),
    );
    expect(dispatchEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({
        type: "agent:load-chat",
      }),
    );
    expect(loadAgents).not.toHaveBeenCalled();

    useEffectSpy.mockRestore();
  });

  it("dispatches a new blank conversation event after an explicit new chat route is ready", () => {
    const dispatch = jest.fn();
    const dispatchEvent = globalWithDom.window?.dispatchEvent as jest.Mock;
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useSearchParams.mockReturnValue([new URLSearchParams("newChat=1783680000000")]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      currentAgent: { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "CODER", ...routeReadyModelSelection },
      agents: [
        { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "CODER", ...routeReadyModelSelection },
      ],
      workerSelectionKey: "agent:demo-agent",
    });
    useAppDispatch.mockReturnValue(dispatch);

    renderToStaticMarkup(React.createElement(AgentChatShell));

    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_WORKER_SELECTION_KEY",
      workerKey: "agent:demo-agent",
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
    expect(loadAgents).toHaveBeenCalledTimes(1);

    useEffectSpy.mockRestore();
  });

  it("switches the worker and starts blank state when Desktop routes new chat to another agent", () => {
    const dispatch = jest.fn();
    const dispatchEvent = globalWithDom.window?.dispatchEvent as jest.Mock;
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useParams.mockReturnValue({ agentKey: "next-agent" });
    useSearchParams.mockReturnValue([
      new URLSearchParams("newChat=1783680000001"),
    ]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      currentAgent: { key: "next-agent", name: "Next Agent", role: "Worker", mode: "CODER", ...routeReadyModelSelection },
      agents: [
        { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "CODER", ...routeReadyModelSelection },
        { key: "next-agent", name: "Next Agent", role: "Worker", mode: "CODER", ...routeReadyModelSelection },
      ],
      workerSelectionKey: "agent:demo-agent",
    });
    useAppDispatch.mockReturnValue(dispatch);

    renderToStaticMarkup(React.createElement(AgentChatShell));

    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_WORKER_SELECTION_KEY",
      workerKey: "agent:next-agent",
    });
    expect(dispatchEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "agent:start-new-conversation",
        detail: expect.objectContaining({ agentKey: "next-agent" }),
      }),
    );

    useEffectSpy.mockRestore();
  });

  it("keeps explicit new chat activation usable when the agent refresh fails", async () => {
    const dispatchEvent = globalWithDom.window?.dispatchEvent as jest.Mock;
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    loadAgents.mockRejectedValueOnce(new Error("refresh failed"));
    useSearchParams.mockReturnValue([new URLSearchParams("newChat=1783680000000")]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      currentAgent: { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "CODER", ...routeReadyModelSelection },
      agents: [
        { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "CODER", ...routeReadyModelSelection },
      ],
      workerSelectionKey: "agent:demo-agent",
    });

    renderToStaticMarkup(React.createElement(AgentChatShell));
    await flushPromises();

    expect(loadAgents).toHaveBeenCalledTimes(1);
    expect(dispatchEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "agent:start-new-conversation",
      }),
    );

    useEffectSpy.mockRestore();
  });

  it.each(["skill-creator", "platform-admin"])("consumes an explicit draft with %s selected", (skillId) => {
    const dispatch = jest.fn();
    const dispatchEvent = globalWithDom.window?.dispatchEvent as jest.Mock;
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useSearchParams.mockReturnValue([
      new URLSearchParams(
        `newChat=1783680000000&composerDraft=Create+a+useful+Skill&composerSkill=${skillId}&lang=en`,
      ),
    ]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      currentAgent: { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "REACT", ...routeReadyModelSelection },
      agents: [
        { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "REACT", ...routeReadyModelSelection },
      ],
      workerSelectionKey: "agent:demo-agent",
    });
    useAppDispatch.mockReturnValue(dispatch);

    renderToStaticMarkup(React.createElement(AgentChatShell));

    expect(startNewConversation).toHaveBeenCalledWith(
      expect.objectContaining({
        composerDraft: "Create a useful Skill",
        references: [
          {id:skillId, type:"skill"},
        ],
      }),
    );
    expect(dispatchEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "agent:start-new-conversation" }),
    );
    expect(navigateMock).toHaveBeenCalledWith(
      "/agent/demo-agent?lang=en&newChat=1783680000000",
      { replace: true },
    );

    useEffectSpy.mockRestore();
  });

  it.each(["请介绍「企业微信」能帮我完成哪些任务。\n请保留 a & b?#。", ""])("consumes connector draft %j once with an explicit empty manual Skill selection and no send", (draft) => {
    const dispatchEvent = globalWithDom.window?.dispatchEvent as jest.Mock;
    const searchParams = new URLSearchParams({
      newChat: "1783680000000",
      composerDraft: draft,
      lang: "zh",
    });
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
        effect();
      });
    useSearchParams.mockReturnValue([searchParams]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      currentAgent: { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "REACT", ...routeReadyModelSelection },
      agents: [
        { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "REACT", ...routeReadyModelSelection },
      ],
      workerSelectionKey: "agent:demo-agent",
    });

    renderToStaticMarkup(React.createElement(AgentChatShell));

    expect(startNewConversation).toHaveBeenCalledTimes(1);
    expect(startNewConversation).toHaveBeenCalledWith({
      agentKey: "demo-agent",
      preserveWorkerContext: true,
      focusComposerOnComplete: true,
      composerDraft: draft,
      references: [],
    });
    expect(dispatchEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "agent:send-message" }),
    );
    expect(navigateMock).toHaveBeenCalledTimes(1);
    expect(navigateMock).toHaveBeenCalledWith(
      "/agent/demo-agent?lang=zh&newChat=1783680000000",
      { replace: true },
    );
    expect(searchParams.get("composerDraft")).toBe(draft);

    useEffectSpy.mockRestore();
  });


  it("waits for the share choice, ignores stale reads and stages only the chosen draft", async () => {
    const { createRoot } = require("react-dom/client") as typeof import("react-dom/client");
    const { JSDOM } = require("jsdom");
    const dom = new JSDOM("<main></main>", { url: "http://localhost/agent/demo-agent" });
    const host = dom.window.document.querySelector("main");
    const before = { window: globalThis.window, document: globalThis.document, CustomEvent: globalThis.CustomEvent,
      __AGENT_WEBCLIENT_RUNTIME_CONFIG__: globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ };
    Object.assign(globalThis, { window: dom.window, document: dom.window.document, CustomEvent: dom.window.CustomEvent,
      IS_REACT_ACT_ENVIRONMENT: true, __AGENT_WEBCLIENT_RUNTIME_CONFIG__: { DESKTOP_APP: true } });
    const root = createRoot(host);
    const reads: ((value: unknown) => void)[] = [];
    const read = jest.fn(() => new Promise(resolve => reads.push(resolve)));
    const pointer = { chatId: "shared/" + "a".repeat(64), chatName: "月费" };
    const importChat = jest.fn().mockResolvedValue(pointer);
    dom.window.__AGENT_WEBCLIENT_SHARED_CONVERSATION__ = {
      readSharedConversationContext: read, importSharedConversation: importChat,
    };
    const click = async (label: string) => React.act(async () => {
      const button = Array.from(host.querySelectorAll("button") as NodeListOf<HTMLButtonElement>)
        .find(item => item.textContent?.includes(label));
      expect(button).toBeDefined();
      button!.click();
    });
    const agent = { key: "demo-agent", interactionConfig: { attachment: { chatRecords: true } }, ...routeReadyModelSelection };
    const initial = { ...createInitialState(), chatId: "old", composerDraft: "keep",
      currentAgent: agent, workerSelectionKey: "agent:demo-agent" };
    useAppState.mockReturnValue(initial);
    const visit = async (id: string) => {
      useSearchParams.mockReturnValue([new URLSearchParams({ newChat: id, composerDraft: "",
        composerDesktopLink: "true", composerShare: "https://hub.test/share/" + id })]);
      await React.act(async () => root.render(React.createElement(I18nProvider, { locale: "zh-CN", persistLocale: false },
        React.createElement(AgentChatShell))));
    };
    const data = { title: "月费", turns: [[{ role: "user", text: "180 元" }]], hasAttachments: false };
    const active = (value: boolean) => dom.window.dispatchEvent(new CustomEvent("agent:desktop-live-surface-active", { detail: { active: value } }));
    try {
      await visit("1783680000000");
      expect(host.querySelector(".bottom-dock")).toBeNull();
      expect(host.textContent).toContain("继续聊天");
      expect(host.textContent).toContain("引用聊天");
      expect(read).not.toHaveBeenCalled();
      expect(importChat).not.toHaveBeenCalled();
      expect(startNewConversation).not.toHaveBeenCalled();
      await click("继续聊天");
      expect(read.mock.calls).toEqual([[]]);
      await React.act(async () => { active(false); active(true); reads[0](data); });
      expect(host.textContent).toContain("中断");
      await click("继续聊天");
      await visit("1783680000001");
      await click("继续聊天");
      await React.act(async () => { reads[1](data); reads[2]({ error: "unavailable" }); });
      expect(host.textContent).toContain("失效");
      expect(startNewConversation).not.toHaveBeenCalled();
      await click("继续聊天");
      await React.act(async () => reads[3](data));
      expect(startNewConversation).toHaveBeenCalledTimes(1);
      expect(startNewConversation.mock.calls[0][0]).toMatchObject({ composerDraft: "",
        references: [{ type: "selection", text: "来自分享《月费》\n\n用户：180 元" }] });
      expect(navigateMock).toHaveBeenCalledWith("/agent/demo-agent?newChat=1783680000001", { replace: true });
      await visit("1783680000002");
      await click("不带入");
      expect(startNewConversation.mock.calls[1][0]).toMatchObject({ composerDraft: "", references: [] });
      await visit("1783680000003");
      await click("引用聊天");
      expect(importChat.mock.calls).toEqual([[]]);
      expect(read).toHaveBeenCalledTimes(4);
      expect(startNewConversation).toHaveBeenCalledTimes(3);
      expect(startNewConversation.mock.calls[2][0].references).toEqual([
        { type: "chat", id: pointer.chatId, name: pointer.chatName },
      ]);
      await visit("1783680000004");
      await click("继续聊天");
      await React.act(async () => reads[4]({ title: "长", turns: [[{ role: "user", text: "x".repeat(50001) }]] }));
      expect(host.textContent).toContain("50,000");
      importChat.mockResolvedValueOnce(data);
      await click("引用聊天");
      expect(startNewConversation).toHaveBeenCalledTimes(3);
      expect(host.textContent).toContain("读取失败");
      await click("引用聊天");
      expect(importChat).toHaveBeenCalledTimes(3);
      expect(startNewConversation).toHaveBeenCalledTimes(4);
      for (const [index, state] of [
        { ...initial, currentAgent: { ...agent, tools: ["chat_query"], interactionConfig: { attachment: { chatRecords: false } } } },
        { ...initial, currentAgent: { ...agent, interactionConfig: undefined } },
        { ...initial, planningMode: true, currentAgent: { ...agent, chatRecordsDisabledInPlanning: true } },
      ].entries()) {
        useAppState.mockReturnValue(state);
        await visit(String(1783680000005 + index));
        await click("引用聊天");
        expect(host.textContent).toContain("不支持");
        expect(importChat).toHaveBeenCalledTimes(3);
      }
      useAppState.mockReturnValue({ ...initial, currentAgent: { ...agent, chatRecordsDisabledInPlanning: true } });
      await visit("1783680000008");
      let complete!: (result: typeof pointer) => void;
      importChat.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
      await click("引用聊天");
      await click("不带入");
      await React.act(async () => complete(pointer));
      expect(startNewConversation).toHaveBeenCalledTimes(5);
      expect(startNewConversation.mock.calls[4][0].references).toEqual([]);
    } finally {
      React.act(() => root.unmount());
      dom.window.close();
      Object.assign(globalThis, before);
      Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
    }
  });

  it("accepts a desktop-only Skill prefill with an empty prompt", () => {
    const params = new URLSearchParams({ composerDraft: "", composerSkill: "office/review" });
    expect(parseComposerPrefillPayload(params)).toBeNull();
    expect(parseComposerPrefillPayload(params, true)).toEqual({ draft: "", skillId: "office/review" });
  });

  it("stages an external URL, Skill and editable literal prompt once without sending", () => {
    const dispatchEvent = globalWithDom.window?.dispatchEvent as jest.Mock;
    const url = "https://example.com/docs?q=a%26b&author=O'Neil#intro";
    const draft = "/btw review this page";
    const previousRuntimeConfig = globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__;
    globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { DESKTOP_APP: true };
    const useEffectSpy = jest.spyOn(React, "useEffect").mockImplementation((effect) => {
      effect();
      effect();
    });
    useSearchParams.mockReturnValue([new URLSearchParams({
      newChat: "1783680000000", composerDraft: draft, composerUrl: url,
      composerSkill: "office/review", composerDesktopLink: "true",
    })]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      currentAgent: { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "REACT", ...routeReadyModelSelection },
      workerSelectionKey: "agent:demo-agent",
    });
    try {
      renderToStaticMarkup(React.createElement(AgentChatShell));
      expect(startNewConversation).toHaveBeenCalledTimes(1);
      expect(startNewConversation).toHaveBeenCalledWith({
        agentKey: "demo-agent", preserveWorkerContext: true, focusComposerOnComplete: true,
        composerDraft: draft,
        literalComposerDraft: true,
        references: [{ type: "url", url }, { type: "skill", id: "office/review" }],
      });
      expect(dispatchEvent).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: "agent:send-message" }),
      );
      expect(navigateMock).toHaveBeenCalledTimes(1);
      expect(navigateMock.mock.calls[0][0]).not.toMatch(/composerDraft|composerUrl|composerSkill|composerDesktopLink/);
    } finally {
      globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = previousRuntimeConfig;
      useEffectSpy.mockRestore();
    }
  });

  it("keeps user edits after the same one-shot draft effect runs again", () => {
    const effects: React.EffectCallback[] = [];
    const useEffectSpy = jest.spyOn(React, "useEffect").mockImplementation((effect) => {
      effects.push(effect);
    });
    let visibleDraft = "Previous draft";
    let visibleSkills = [{id:"skill-creator", type:"skill"}];
    startNewConversation.mockImplementation((detail) => {
      visibleDraft = detail.composerDraft;
      visibleSkills = detail.references;
    });
    useSearchParams.mockReturnValue([new URLSearchParams({ newChat: "1783680000000", composerDraft: "Use the connector" })]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      currentAgent: { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "REACT", ...routeReadyModelSelection },
      agents: [{ key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "REACT", ...routeReadyModelSelection }],
      workerSelectionKey: "agent:demo-agent",
    });
    try {
      renderToStaticMarkup(React.createElement(AgentChatShell));
      effects.forEach((effect) => effect());
      expect(visibleDraft).toBe("Use the connector");
      expect(visibleSkills).toEqual([]);

      visibleDraft = "User's edited question";
      visibleSkills = [{ key: "chosen-by-user", label: "Chosen by user" }];
      effects.forEach((effect) => effect());
      expect(startNewConversation).toHaveBeenCalledTimes(1);
      expect(visibleDraft).toBe("User's edited question");
      expect(visibleSkills).toEqual([{ key: "chosen-by-user", label: "Chosen by user" }]);
      expect(navigateMock).toHaveBeenCalledTimes(1);
    } finally {
      useEffectSpy.mockRestore();
      startNewConversation.mockReset();
    }
  });

  it.each(["", "true", "17836800000000"])("does not consume an explicit empty draft with invalid newChat=%j", (newChat) => {
    const useEffectSpy = jest.spyOn(React, "useEffect").mockImplementation((effect) => { effect(); });
    useSearchParams.mockReturnValue([new URLSearchParams({ newChat, composerDraft: "" })]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      currentAgent: { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "REACT", ...routeReadyModelSelection },
      agents: [{ key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "REACT", ...routeReadyModelSelection }],
      workerSelectionKey: "agent:demo-agent",
    });
    try {
      renderToStaticMarkup(React.createElement(AgentChatShell));
      expect(startNewConversation).not.toHaveBeenCalled();
      expect(navigateMock).not.toHaveBeenCalled();
      expect(globalWithDom.window?.dispatchEvent).not.toHaveBeenCalledWith(expect.objectContaining({ type: "agent:send-message" }));
    } finally {
      useEffectSpy.mockRestore();
    }
  });

  it.each(["newChat=1783680000000&lang=en", "lang=en"])("promotes a blank Agent route after a stable chat id (%s)", (search) => {
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useSearchParams.mockReturnValue([
      new URLSearchParams(search),
    ]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [
        { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "CODER" },
      ],
      workerSelectionKey: "agent:demo-agent",
    });

    renderToStaticMarkup(React.createElement(AgentChatShell));

    const registration = (globalWithDom.window?.addEventListener as jest.Mock).mock.calls.find(
      ([type]) => type === "agent:new-chat-created",
    );
    expect(registration).toBeDefined();
    const listener = registration?.[1] as EventListener;
    const NewChatCreatedEvent = globalWithDom.CustomEvent as typeof CustomEvent;
    listener(
      new NewChatCreatedEvent("agent:new-chat-created", {
        detail: { chatId: "chat-123", agentKey: "confirmed-agent" },
      }),
    );

    expect(navigateMock).toHaveBeenCalledWith(
      "/agent/confirmed-agent?lang=en&chatId=chat-123",
      { replace: true },
    );

    useEffectSpy.mockRestore();
  });

  it("builds no resolved route without a stable chat id", () => {
    expect(
      createResolvedNewChatRoute(
        "demo-agent",
        new URLSearchParams("newChat=1783680000000&lang=en"),
        "",
      ),
    ).toBe("");
  });

  it("replaces newChat while preserving host query parameters", () => {
    expect(
      createResolvedNewChatRoute(
        "demo-agent",
        new URLSearchParams(
          "newChat=1783680000000&lang=en&hostTheme=dark",
        ),
        "chat-123",
      ),
    ).toBe("/agent/demo-agent?lang=en&chatId=chat-123");
  });

  it("consumes a live-session promotion exactly once for its promoted chat route", () => {
    const promotions = new Set([
      createChatRouteKey("demo-agent", "chat-123"),
    ]);

    expect(
      consumeLiveSessionPromotion(promotions, "demo-agent", "chat-123"),
    ).toBe(true);
    expect(
      consumeLiveSessionPromotion(promotions, "demo-agent", "chat-123"),
    ).toBe(false);
    expect(
      consumeLiveSessionPromotion(promotions, "demo-agent", "chat-456"),
    ).toBe(false);
  });

  it("uses each timestamp as the retrigger key for explicit new chat routes", () => {
    expect(createNewChatRouteKey("demo-agent", "1783680000000")).toBe(
      "demo-agent\u00001783680000000",
    );
    expect(createNewChatRouteKey("demo-agent", "1783680000001")).not.toBe(
      createNewChatRouteKey("demo-agent", "1783680000000"),
    );
  });

  it("claims each explicit new chat agent refresh exactly once", () => {
    const refreshedRouteKeys = new Set<string>();

    expect(claimNewChatAgentRefresh(
      refreshedRouteKeys,
      "demo-agent",
      "1783680000000",
    )).toBe(true);
    expect(claimNewChatAgentRefresh(
      refreshedRouteKeys,
      "demo-agent",
      "1783680000000",
    )).toBe(false);
    expect(claimNewChatAgentRefresh(
      refreshedRouteKeys,
      "demo-agent",
      "1783680000001",
    )).toBe(true);
    expect(claimNewChatAgentRefresh(
      refreshedRouteKeys,
      "other-agent",
      "1783680000000",
    )).toBe(true);
    expect(claimNewChatAgentRefresh(
      refreshedRouteKeys,
      "demo-agent",
      "1",
    )).toBe(false);
  });

  it("only accepts positive 13-digit Unix millisecond timestamps for new chat routes", () => {
    expect(parseNewChatTimestamp("1783680000000")).toBe("1783680000000");
    expect(parseNewChatTimestamp("1")).toBe("");
    expect(parseNewChatTimestamp("01783680000000")).toBe("");
    expect(parseNewChatTimestamp("17836800000000")).toBe("");
    expect(parseNewChatTimestamp("not-a-timestamp")).toBe("");
  });

  it("creates monotonic 13-digit new Chat timestamps", () => {
    expect(createNewChatTimestamp(1_999_999_999_998)).toBe("1999999999998");
    expect(createNewChatTimestamp(1_999_999_999_998)).toBe("1999999999999");
  });

  it("creates an explicit new Chat route without the source chat id", () => {
    expect(createExplicitNewChatRoute(
      "demo-agent",
      new URLSearchParams("chatId=chat-old&lang=en&history=1"),
      "1783680000000",
    )).toBe("/agent/demo-agent?lang=en&newChat=1783680000000");
  });

  it("waits for route preparation before resetting or sending a resend", () => {
    const pending = {
      agentKey: "demo-agent",
      sourceChatId: "chat-old",
      newChat: "1783680000000",
      message: "retry this",
      routePrepared: false,
      sent: false,
      failed: false,
    };

    expect(resolveNewChatResendRouteAction(
      pending,
      "demo-agent",
      "1783680000000",
      false,
    )).toEqual({
      matches: true,
      waitForPreparation: true,
      shouldInitialize: true,
      shouldSend: false,
    });

    pending.routePrepared = true;
    expect(resolveNewChatResendRouteAction(
      pending,
      "demo-agent",
      "1783680000000",
      false,
    )).toEqual({
      matches: true,
      waitForPreparation: false,
      shouldInitialize: true,
      shouldSend: true,
    });

    pending.sent = true;
    expect(resolveNewChatResendRouteAction(
      pending,
      "demo-agent",
      "1783680000000",
      true,
    ).shouldSend).toBe(false);

    pending.failed = true;
    expect(resolveNewChatResendRouteAction(
      pending,
      "demo-agent",
      "1783680000000",
      false,
    ).waitForPreparation).toBe(true);
  });

  it("does not treat the legacy newChat URL as a new conversation request", () => {
    const dispatch = jest.fn();
    const dispatchEvent = globalWithDom.window?.dispatchEvent as jest.Mock;
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useSearchParams.mockReturnValue([
      new URLSearchParams("newChat=1&newChatRequest=123"),
    ]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [
        { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "CODER" },
      ],
      workerSelectionKey: "agent:demo-agent",
    });
    useAppDispatch.mockReturnValue(dispatch);

    renderToStaticMarkup(React.createElement(AgentChatShell));

    expect(dispatchEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({
        type: "agent:start-new-conversation",
      }),
    );
    expect(loadAgents).not.toHaveBeenCalled();

    useEffectSpy.mockRestore();
  });

  it("loads a chat when chatId is present in the query string", () => {
    const dispatch = jest.fn();
    const dispatchEvent = globalWithDom.window?.dispatchEvent as jest.Mock;
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useSearchParams.mockReturnValue([
      new URLSearchParams("chatId=chat-123&newChat=1783680000000&composerDraft="),
    ]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      currentAgent: { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "CODER", ...routeReadyModelSelection },
      agents: [
        { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "CODER", ...routeReadyModelSelection },
      ],
      workerSelectionKey: "agent:demo-agent",
    });
    useAppDispatch.mockReturnValue(dispatch);

    const html = renderToStaticMarkup(React.createElement(AgentChatShell));

    expect(startNewConversation).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalledWith({
      type: "SET_WORKER_SELECTION_KEY",
      workerKey: "agent:demo-agent",
    });
    expect(dispatch).not.toHaveBeenCalledWith({
      type: "SET_PENDING_NEW_CHAT_AGENT_KEY",
      agentKey: "demo-agent",
    });
    expect(useAppRuntimes).toHaveBeenCalledWith(expect.objectContaining({
      targetChatId: "chat-123",
    }));
    expect(dispatchEvent).not.toHaveBeenCalledWith(expect.objectContaining({ type: "agent:load-chat" }));
    expect(dispatchEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({
        type: "agent:start-new-conversation",
      }),
    );
    expect(loadAgents).not.toHaveBeenCalled();
    expect(html).toContain("conversation-stage");
    expect(html).toContain('data-show-empty-state="false"');
    expect(html).toContain('data-surface-mode="agent"');
    expect(html).toContain('data-expected-chat-id="chat-123"');

    useEffectSpy.mockRestore();
  });

  it("does not load history when the route target belongs to the original live query", () => {
    const dispatchEvent = globalWithDom.window?.dispatchEvent as jest.Mock;
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    const state = {
      ...createInitialState(),
      agents: [
        { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "CODER" },
      ],
      workerSelectionKey: "agent:demo-agent",
    };
    const liveSession = {
      requestId: "req-live",
      chatId: "chat-123",
      streaming: true,
      observationSource: "query",
    };
    useSearchParams.mockReturnValue([new URLSearchParams("chatId=chat-123")]);
    useAppState.mockReturnValue(state);
    useOptionalAppContext.mockReturnValue({
      stateRef: { current: state },
      activeQuerySessionRequestIdRef: { current: "req-live" },
      querySessionsRef: { current: new Map([["req-live", liveSession]]) },
    });

    renderToStaticMarkup(React.createElement(AgentChatShell));

    expect(dispatchEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({
        type: "agent:load-chat",
        detail: expect.objectContaining({ chatId: "chat-123" }),
      }),
    );

    useEffectSpy.mockRestore();
  });

  it("does not cover a visible route conversation while chat id binding catches up", () => {
    useSearchParams.mockReturnValue([new URLSearchParams("chatId=chat-123")]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [
        { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "CODER" },
      ],
      workerSelectionKey: "agent:demo-agent",
      timelineOrder: ["visible-node"],
    });

    const html = renderToStaticMarkup(React.createElement(AgentChatShell));

    expect(html).toContain("conversation-stage");
    expect(html).not.toContain("agent-route-loading-page");
  });

  it("keeps the timeline mounted for the shared surface to mask when route and state diverge", () => {
    useSearchParams.mockReturnValue([new URLSearchParams("chatId=chat-123")]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [
        { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "CODER" },
      ],
      chatId: "chat-from-live-stream",
      workerSelectionKey: "agent:demo-agent",
      timelineOrder: ["visible-node"],
    });

    const html = renderToStaticMarkup(React.createElement(AgentChatShell));

    expect(html).toContain("conversation-stage");
    expect(html).not.toContain("agent-route-loading-page");
  });

  it("loads existing Chat independently of missing route Agent metadata", () => {
    const dispatch = jest.fn();
    const effect = jest.spyOn(React, "useEffect").mockImplementation(callback => { callback(); });
    useSearchParams.mockReturnValue([new URLSearchParams("chatId=chat-123")]);
    useAppState.mockReturnValue(createInitialState());
    useAppDispatch.mockReturnValue(dispatch);
    const html = renderToStaticMarkup(React.createElement(AgentChatShell));
    expect(html).toContain("conversation-stage");
    expect(useAppRuntimes).toHaveBeenLastCalledWith(expect.objectContaining({
      targetChatId: "chat-123", routeReady: true,
    }));
    expect(getAgent).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "SET_AGENTS" }));
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "SET_WORKER_SELECTION_KEY" }));
    effect.mockRestore();
  });

  it("renders the chat layout after the route chat is loaded", () => {
    useSearchParams.mockReturnValue([new URLSearchParams("chatId=chat-123")]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [
        { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "CODER" },
      ],
      chatId: "chat-123",
      workerSelectionKey: "agent:demo-agent",
    });

    const html = renderToStaticMarkup(React.createElement(AgentChatShell));

    expect(html).toContain("layout-agent-route");
    expect(html).toContain("conversation-stage");
    expect(html).toContain('data-show-empty-state="false"');
    expect(html).not.toContain("agent-route-loading-page");
  });

  it("does not parse the removed history=1 route compatibility flag", () => {
    const dispatch = jest.fn();
    const dispatchEvent = globalWithDom.window?.dispatchEvent as jest.Mock;
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    const state = createInitialState();
    const workerRow: WorkerRow = {
      key: "agent:demo-agent",
      type: "agent",
      sourceId: "demo-agent",
      displayName: "Demo Agent",
      role: "Worker",
      teamAgentLabels: [],
      latestChatId: "chat-1",
      latestRunId: "run-1",
      latestUpdatedAt: 1000,
      latestChatName: "Chat 1",
      latestRunContent: "Preview",
      hasHistory: true,
      latestRunSortValue: 1000,
      searchText: "demo agent",
    };
    const chat: Chat = {
      chatId: "chat-1",
      chatName: "Chat 1",
      agentKey: "demo-agent",
      firstAgentKey: "demo-agent",
      updatedAt: 1000,
      lastRunId: "run-1",
      lastRunContent: "Preview",
    };
    useSearchParams.mockReturnValue([new URLSearchParams("history=1")]);
    useAppState.mockReturnValue({
      ...state,
      currentAgent: { key: "demo-agent", name: "Demo Agent", mode: "REACT", ...routeReadyModelSelection },
      agents: [{ key: "demo-agent", name: "Demo Agent", mode: "REACT", ...routeReadyModelSelection }],
      chats: [chat],
      workerSelectionKey: "agent:demo-agent",
      workerRows: [workerRow],
      workerIndexByKey: new Map([[workerRow.key, workerRow]]),
    });
    useAppDispatch.mockReturnValue(dispatch);

    const html = renderToStaticMarkup(React.createElement(AgentChatShell));

    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_WORKER_SELECTION_KEY",
      workerKey: "agent:demo-agent",
    });
    expect(dispatchEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "agent:open-worker-history" }),
    );
    expect(dispatchEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({
        type: "agent:start-new-conversation",
      }),
    );
    expect(html).not.toContain("worker-history-modal");

    useEffectSpy.mockRestore();
  });

  it("syncs the agent route when selecting a different agent", () => {
    const dispatch = jest.fn();
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useSearchParams.mockReturnValue([
      new URLSearchParams("chatId=chat-123&history=1&lang=en"),
    ]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [
        { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "REACT" },
        { key: "next-agent", name: "Next Agent", role: "Research", mode: "REACT" },
      ],
      workerSelectionKey: "agent:demo-agent",
    });
    useAppDispatch.mockReturnValue(dispatch);

    renderToStaticMarkup(React.createElement(AgentChatShell));

    const selectWorkerListener = globalWithDom.window?.addEventListener.mock.calls.find(
      ([type]) => type === "agent:select-worker",
    )?.[1] as ((event: Event) => void) | undefined;
    expect(selectWorkerListener).toEqual(expect.any(Function));

    selectWorkerListener?.(
      new CustomEvent("agent:select-worker", {
        detail: {
          workerKey: "agent:next-agent",
        },
      }),
    );

    expect(navigateMock).toHaveBeenCalledWith("/agent/next-agent?lang=en");

    useEffectSpy.mockRestore();
  });

  it.each([
    ["chatId=chat-123&lang=en", "demo-agent"],
    ["lang=en", "next-agent"],
  ])("opens the blank route for %s with agent %s", (search, targetAgentKey) => {
    const dispatch = jest.fn();
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useSearchParams.mockReturnValue([
      new URLSearchParams(search),
    ]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [
        { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "REACT" },
      ],
      workerSelectionKey: "agent:demo-agent",
    });
    useAppDispatch.mockReturnValue(dispatch);

    renderToStaticMarkup(React.createElement(AgentChatShell));

    const startNewConversationListener = globalWithDom.window?.addEventListener.mock.calls.find(
      ([type]) => type === "agent:start-new-conversation",
    )?.[1] as ((event: Event) => void) | undefined;
    expect(startNewConversationListener).toEqual(expect.any(Function));

    startNewConversationListener?.(
      new CustomEvent("agent:start-new-conversation", {
        detail: {
          agentKey: targetAgentKey,
          preserveWorkerContext: true,
          focusComposerOnComplete: true,
        },
      }),
    );

    expect(navigateMock).toHaveBeenCalledWith(`/agent/${targetAgentKey}?lang=en`);

    useEffectSpy.mockRestore();
  });

  it("routes an explicit Agent chat open and leaves bare or same-route loads local", () => {
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useSearchParams.mockReturnValue([
      new URLSearchParams("chatId=chat-main&lang=en"),
    ]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [
        { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "REACT" },
      ],
      workerSelectionKey: "agent:demo-agent",
    });

    renderToStaticMarkup(React.createElement(AgentChatShell));

    const loadChatListener = globalWithDom.window?.addEventListener.mock.calls.find(
      ([type]) => type === "agent:load-chat",
    )?.[1] as ((event: Event) => void) | undefined;
    expect(loadChatListener).toEqual(expect.any(Function));

    loadChatListener?.(new CustomEvent("agent:load-chat", { detail: { chatId: "chat-worker" } }));
    loadChatListener?.(new CustomEvent("agent:load-chat", {
      detail: { chatId: "chat-main", agentKey: "demo-agent", forceReload: true },
    }));
    expect(navigateMock).not.toHaveBeenCalled();

    loadChatListener?.(new CustomEvent("agent:load-chat", {
      detail: { chatId: "chat-worker", agentKey: "demo-agent" },
    }));
    expect(navigateMock).toHaveBeenCalledWith("/agent/demo-agent?lang=en&chatId=chat-worker");

    useEffectSpy.mockRestore();
  });

  it("leaves route theme query parameters to the base shell", () => {
    const dispatch = jest.fn();
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useSearchParams.mockReturnValue([new URLSearchParams("theme=dark")]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [
        { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "REACT" },
      ],
    });
    useAppDispatch.mockReturnValue(dispatch);

    renderToStaticMarkup(React.createElement(AgentChatShell));

    expect(dispatch).not.toHaveBeenCalledWith({
      type: "SET_THEME_MODE",
      themeMode: "dark",
    });

    useEffectSpy.mockRestore();
  });

  it("ignores themeMode as a route-level theme alias", () => {
    const dispatch = jest.fn();
    const useEffectSpy = jest
      .spyOn(React, "useEffect")
      .mockImplementation((effect: React.EffectCallback) => {
        effect();
      });
    useSearchParams.mockReturnValue([new URLSearchParams("themeMode=dark")]);
    useAppState.mockReturnValue({
      ...createInitialState(),
      agents: [
        { key: "demo-agent", name: "Demo Agent", role: "Worker", mode: "REACT" },
      ],
    });
    useAppDispatch.mockReturnValue(dispatch);

    renderToStaticMarkup(React.createElement(AgentChatShell));

    expect(dispatch).not.toHaveBeenCalledWith({
      type: "SET_THEME_MODE",
      themeMode: "dark",
    });

    useEffectSpy.mockRestore();
  });
});
