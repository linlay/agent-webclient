import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createInitialState } from "@/app/state/AppContext";
import { TopNav } from "@/app/layout/TopNav";

const mockUseTerminalAgentStatuses = jest.fn(() => new Map());
let mockTextSearch: Record<string, unknown> | null = null;

jest.mock("@/features/terminal/hooks/useActiveTerminalAgents", () => ({
    useTerminalAgentStatuses: (enabled?: boolean) => mockUseTerminalAgentStatuses(enabled)
}));

jest.mock("@/features/timeline/components/TimelineTextSearchProvider", () => ({
    useTimelineTextSearch: () => mockTextSearch,
}));

jest.mock("@/features/transport/hooks/useRealtimeTransport", () => ({
	useTerminalTransport: () => ({ subscribeStatus: jest.fn(() => jest.fn()) }),
    useOptionalTerminalTransport: () => ({ subscribeStatus: jest.fn(() => jest.fn()) })
}));

jest.mock("@/app/state/AppContext", () => {
	const actual = jest.requireActual("@/app/state/AppContext");
	return {
		...actual,
		useAppState: jest.fn(),
		useAppContext: () => useOptionalAppContext(),
		useAppDispatch: jest.fn(),
    useOptionalAppContext: jest.fn()
	};
});

const { useAppState, useAppDispatch, useOptionalAppContext } = jest.requireMock(
	"@/app/state/AppContext",
) as {
	useAppState: jest.Mock;
	useAppDispatch: jest.Mock;
	useOptionalAppContext: jest.Mock;
};

jest.mock("antd", () => {
	const actual = jest.requireActual("antd");
	return {
		...actual,
    Popover: ({ open, children, content, classNames }: {
			open?: boolean;
			children?: React.ReactNode;
			content?: React.ReactNode;
        classNames?: {
            root?: string;
        };
    }) => React.createElement("div", { className: classNames?.root }, children, open ? content : null)
	};
});

const globalWithStorage = globalThis as typeof globalThis & {
	localStorage?: {
		getItem: jest.Mock;
		setItem: jest.Mock;
		removeItem: jest.Mock;
	};
	__AGENT_WEBCLIENT_RUNTIME_CONFIG__?: Record<string, unknown>;
};

function createMockTextSearch({ open, searchable = true }: { open: boolean; searchable?: boolean }) {
	return {
		open,
		query: open ? "部署" : "",
		setQuery: jest.fn(),
		total: 0,
		activeIndex: -1,
		goNext: jest.fn(),
		goPrev: jest.fn(),
		openSearch: jest.fn(),
		closeSearch: jest.fn(),
		refreshHighlights: jest.fn(),
		matches: { total: 0, matches: [] },
		searchableNodeIds: searchable ? new Set(["node_1"]) : new Set<string>(),
	};
}

describe("TopNav", () => {
	const originalLocalStorage = globalWithStorage.localStorage;

  it("reserves Desktop header space only for the Desktop Agent surface", () => {
    const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", { configurable: true, value: {
      location: { search: "?desktopSidebarCollapsed=1&desktopHeaderLeftInset=128" },
    } });
    globalWithStorage.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { DESKTOP_APP: true };
    try {
      const agent = renderToStaticMarkup(React.createElement(TopNav, { surface: "agent" }));
      expect(agent).toContain('style="padding-left:128px"');
      expect(agent).toContain('data-desktop-sidebar-collapsed="true"');
      expect(renderToStaticMarkup(React.createElement(TopNav))).not.toContain("padding-left:128px");
      delete globalWithStorage.__AGENT_WEBCLIENT_RUNTIME_CONFIG__;
      expect(renderToStaticMarkup(React.createElement(TopNav, { surface: "agent" }))).not.toContain("padding-left:128px");
    } finally {
      if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
      else Reflect.deleteProperty(globalThis, "window");
    }
  });

	beforeEach(() => {
    mockTextSearch = null;
		globalWithStorage.localStorage = {
			getItem: jest.fn(() => null),
			setItem: jest.fn(),
    removeItem: jest.fn()
		};
		useAppDispatch.mockReturnValue(jest.fn());
		useAppState.mockReturnValue(createInitialState());
		useOptionalAppContext.mockReturnValue(null);
		mockUseTerminalAgentStatuses.mockClear();
		delete globalWithStorage.__AGENT_WEBCLIENT_RUNTIME_CONFIG__;
	});

	afterAll(() => {
		if (originalLocalStorage) {
			globalWithStorage.localStorage = originalLocalStorage;
			return;
		}
		delete globalWithStorage.localStorage;
	});

	it("keeps websocket connection errors out of the main chat status", () => {
		const state = createInitialState();
		useAppState.mockReturnValue({
			...state,
			wsStatus: "error",
    wsErrorMessage: "WebSocket 握手失败，请检查 Access Token 是否有效，并确认后端已启用 /ws。"
		});

		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).toContain('id="api-status"');
		expect(html).toContain(">待命<");
		expect(html).toContain("is-idle");
		expect(html).not.toContain("WebSocket 握手失败");
	});

  it("shows only a status dot in the mobile top nav", () => {
    const state = createInitialState();
    useAppState.mockReturnValue(state);

    const idleHtml = renderToStaticMarkup(React.createElement(TopNav, { mobile: true }));
    expect(idleHtml).toContain("mobile-status-dot is-idle");
    expect(idleHtml).toContain('title="待命"');
    expect(idleHtml).not.toContain(">待命<");

    useAppState.mockReturnValue({
      ...state,
      events: [{ type: "run.error" }] as any,
    });
    const errorHtml = renderToStaticMarkup(React.createElement(TopNav, { mobile: true }));
    expect(errorHtml).toContain("mobile-status-dot is-error");
    expect(errorHtml).not.toContain(">运行异常<");
  });

  it("keeps the mobile navigation button and puts the usage control in the title card", () => {
    const state = createInitialState();
    state.workerSelectionKey = "agent:demo";
    state.currentAgent = { key: "demo", name: "Demo", mode: "GENERAL" };
    useAppState.mockReturnValue(state);

    const navigationHtml = renderToStaticMarkup(React.createElement(TopNav, { mobile: true }));
    expect(navigationHtml).toContain('aria-label="打开导航"');
    expect(navigationHtml).not.toContain('aria-label="打开用量统计"');

    useAppState.mockReturnValue({
      ...state,
      usageSnapshot: {
        type: "usage.snapshot",
        chatId: "chat_1",
        runId: "run_1",
        usage: { chat: { totalTokens: 3700 } },
      },
    });
    const usageHtml = renderToStaticMarkup(React.createElement(TopNav, { mobile: true }));
    expect(usageHtml.match(/aria-label="打开用量统计"/g)).toHaveLength(1);
    // 左侧槽位始终是打开导航，用量入口不占用它。
    expect(usageHtml).toContain('aria-label="打开导航"');
    const cardIndex = usageHtml.indexOf("current-worker-card");
    expect(usageHtml.indexOf('aria-label="打开导航"')).toBeLessThan(cardIndex);
    // 用量入口在标题卡片内，排在名称与状态点之后。
    expect(usageHtml.indexOf('aria-label="打开用量统计"')).toBeGreaterThan(cardIndex);
    expect(usageHtml.indexOf('aria-label="打开用量统计"'))
      .toBeGreaterThan(usageHtml.indexOf("mobile-status-dot"));
  });

  it.each(["GENERAL", "BOT"])("mobile keeps the start-new-conversation action beside the right sidebar button (%s)", mode => {
    const state = createInitialState();
    state.chatId = "chat_demo";
    state.workerSelectionKey = "agent:demo";
    state.currentAgent = { key: "demo", name: "Demo", mode };
    useAppState.mockReturnValue(state);
    const html = renderToStaticMarkup(React.createElement(TopNav, { mobile: true }));
    expect(html).toContain('aria-label="打开导航"');
    // 移动端不再提供“更多操作”入口。
    expect(html).not.toContain('aria-label="更多操作"');
    expect(html).not.toContain("more_horiz");
    if (mode === "BOT") expect(html).not.toContain('aria-label="开始新对话"');
    else {
      expect(html).toContain('aria-label="开始新对话"');
      // 新对话是顶栏直接动作，并排在右侧栏按钮左侧。
      expect(html.indexOf('aria-label="开始新对话"'))
        .toBeLessThan(html.indexOf('aria-label="打开右侧栏"'));
    }
  });

  it("hides the start-new-conversation action while no conversation is open", () => {
    const state = createInitialState();
    state.workerSelectionKey = "agent:demo";
    state.currentAgent = { key: "demo", name: "Demo", mode: "GENERAL" };
    useAppState.mockReturnValue(state);
    expect(state.chatId).toBe("");
    const html = renderToStaticMarkup(React.createElement(TopNav, { mobile: true }));
    expect(html).toContain('aria-label="打开右侧栏"');
    expect(html).not.toContain('aria-label="开始新对话"');
    expect(html).not.toContain('aria-label="更多操作"');
  });

  it("keeps only the new-conversation and right-sidebar actions in the mobile top bar", () => {
    const state = createInitialState();
    state.chatId = "chat_demo";
    state.workerSelectionKey = "agent:demo";
    state.currentAgent = { key: "demo", name: "Demo", mode: "GENERAL", workspaceDir: "/work/demo" };
    state.agents = [{ key: "demo", name: "Demo", mode: "GENERAL" }];
    state.agentAvailability = { demo: "available" };
    state.currentAgent.interactionConfig = { showTerminal: true };
    useAppState.mockReturnValue(state);
    globalWithStorage.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
      DEBUG_PANEL_ENABLED: "true",
      VOICE_ENABLED: "true",
    };

    const html = renderToStaticMarkup(React.createElement(TopNav, { mobile: true }));

    expect(html).not.toContain("mobile-topbar-menu");
    expect(html).not.toContain('aria-label="更多操作"');

    const actionsHtml = html.slice(
      html.indexOf('class="mobile-topbar-actions"'),
      html.indexOf("</nav>"),
    );
    // 顶栏操作槽只有新对话与右侧栏两个按钮，桌面端的项目、终端、语音与调试都不再出现。
    expect(actionsHtml.match(/mobile-header-action/g)).toHaveLength(2);
    expect(actionsHtml.indexOf('aria-label="开始新对话"'))
      .toBeLessThan(actionsHtml.indexOf('aria-label="打开右侧栏"'));
    expect(actionsHtml).toContain('aria-expanded="false"');
    expect(html).not.toContain('aria-label="打开项目文件"');
    expect(html).not.toContain('data-material-icon="terminal"');
    expect(html).not.toContain("bug_report");
    expect(html).not.toContain("volume_up");
  });

  it("opens the mobile conversation search as a full-width layer over the header", () => {
    mockTextSearch = createMockTextSearch({ open: false });
    const closedHtml = renderToStaticMarkup(React.createElement(TopNav, { mobile: true }));
    expect(closedHtml).not.toContain("mobile-topbar-search");
    expect(closedHtml).not.toContain("data-mobile-search-open");
    // 顶栏不再提供搜索入口，搜索浮层只由 ⌘F / Ctrl+F 打开。
    expect(closedHtml).not.toContain('aria-label="搜索对话"');

    mockTextSearch = createMockTextSearch({ open: true });
    const openHtml = renderToStaticMarkup(React.createElement(TopNav, { mobile: true }));
    expect(openHtml).toContain('class="mobile-topbar-search"');
    expect(openHtml).toContain('role="search"');
    // 顶栏内容整条让位，既不会从搜索条后面透出来，也不再可点。
    expect(openHtml).toContain('data-mobile-search-open="true"');
    expect(openHtml).toContain('aria-label="搜索对话"');
    expect(openHtml.indexOf("mobile-topbar-search"))
      .toBeGreaterThan(openHtml.indexOf("mobile-topbar-actions"));
  });

  it("keeps the mobile search layer out of the desktop header", () => {
    mockTextSearch = createMockTextSearch({ open: true });
    const state = createInitialState();
    state.chatId = "chat_demo";
    useAppState.mockReturnValue(state);
    const html = renderToStaticMarkup(React.createElement(TopNav));
    expect(html).not.toContain("mobile-topbar-search");
  });

  it("reflects an open mobile panel even when the active panel is debug", () => {
    const state = createInitialState();
    state.rightSidebarOpen = true;
    state.rightSidebarOpenTab = "debug";
    useAppState.mockReturnValue(state);
    const html = renderToStaticMarkup(React.createElement(TopNav, { mobile: true }));
    expect(html).toContain('aria-label="关闭右侧栏"');
    expect(html).toContain('aria-expanded="true"');
  });

	it("renders run errors with detailed title", () => {
		const state = createInitialState();
		useAppState.mockReturnValue({
			...state,
			events: [{
				type: "run.error",
				runId: "run_1",
				error: {
					category: "model",
					code: "provider_quota_exhausted",
					scope: "model",
					status: 429,
					retryable: false,
                message: "model request failed with status 429: api key quota exhausted"
				},
            timestamp: 123
        }]
		});

		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).toContain(">运行异常<");
		expect(html).toContain("is-error");
		expect(html).toContain("模型服务额度已用尽");
		expect(html).not.toContain("model request failed");
		expect(html).toContain('title="运行异常:');
		expect(html).toContain('aria-label="运行异常:');
	});

	it("offers mark unread for an open chat even when it is outside the preview list", () => {
		const state = createInitialState();
		state.chatId = "existing";
		state.chats = [{ chatId: state.chatId, lastRunId: "r1", read: { isRead: true } }];
		useAppState.mockReturnValue(state);
		useOptionalAppContext.mockReturnValue({
			state, stateRef: { current: state }, querySessionsRef: { current: new Map() },
			activeQuerySessionRequestIdRef: { current: "" },
		});
		expect(renderToStaticMarkup(React.createElement(TopNav))).toContain('aria-label="标记为未读"');
	});

	it("renders streaming status as running", () => {
		const state = createInitialState();
		const runningState = {
			...state,
			chatId: "chat_1",
    runId: "run_1"
		};
		useAppState.mockReturnValue({
			...runningState,
    streaming: true
		});
		useOptionalAppContext.mockReturnValue({
			state: runningState,
			dispatch: jest.fn(),
			stateRef: { current: runningState },
			querySessionsRef: {
				current: new Map([
					[
						"request_1",
						{
							requestId: "request_1",
							chatId: "chat_1",
							runId: "run_1",
							agentKey: "",
							streaming: true,
							abortController: null,
							snapshot: null,
							bufferedEvents: [],
							bufferedDebugLines: [],
							appliedEventCount: 0,
                    appliedDebugLineCount: 0
						},
					],
        ])
			},
			chatQuerySessionIndexRef: { current: new Map() },
    activeQuerySessionRequestIdRef: { current: "request_1" }
		});

		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).toContain("running");
		expect(html).toContain("is-running");
	});

	it("keeps active Run editing mode out of the header", () => {
		const state = createInitialState();
		state.chatId = "chat_1";
		state.currentChatActiveRun = {
			chatId: "chat_1",
			runId: "run_1",
			agentKey: "knowledge",
    editingMode: true
		};
		state.editingMode = false;
		useAppState.mockReturnValue(state);
		useOptionalAppContext.mockReturnValue({
			state,
			dispatch: jest.fn(),
			stateRef: { current: state },
			querySessionsRef: { current: new Map() },
			chatQuerySessionIndexRef: { current: new Map() },
    activeQuerySessionRequestIdRef: { current: "" }
		});

		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).not.toContain("kbase-editing-badge");
		expect(html).not.toContain("editing knowledge base");
		expect(html).toContain("is-running");
	});

	it("does not render usage stats when there is no usage snapshot and not streaming", () => {
		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).not.toContain("用量统计");
		expect(html).not.toContain("打开用量统计");
	});

	it.each(["GENERAL", "CODER", "KBASE", "TEAM"])("renders the project browser action for a %s agent with a Workspace", (mode) => {
		const state = createInitialState();
		state.currentAgent = { key: "project-agent", name: "Project Agent", mode, workspaceDir: "/work/project" };
    state.agents = [{ key: "project-agent", name: "Project Agent", mode }];
		state.workerSelectionKey = "agent:project-agent";
		useAppState.mockReturnValue(state);

		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).toContain('aria-label="打开项目文件"');
		expect(html).toContain('data-material-icon="folder_open"');
	});

	it("subscribes to terminal status only when the terminal action is available", () => {
		const state = createInitialState();
		useAppState.mockReturnValue(state);

		renderToStaticMarkup(React.createElement(TopNav));

		expect(mockUseTerminalAgentStatuses).toHaveBeenLastCalledWith(false);

		// The mode alone never enables the terminal; the Platform's flag does.
		state.agents = [{ key: "coder", name: "Coder", mode: "CODER" }];
		state.workerSelectionKey = "agent:coder";
		renderToStaticMarkup(React.createElement(TopNav));

		expect(mockUseTerminalAgentStatuses).toHaveBeenLastCalledWith(false);

		state.currentAgent = { key: "coder", name: "Coder", mode: "GENERAL", interactionConfig: { showTerminal: true } };
		renderToStaticMarkup(React.createElement(TopNav));

		expect(mockUseTerminalAgentStatuses).toHaveBeenLastCalledWith(true);
	});

  it("updates the project action only for the selected Agent's available Workspace", () => {
    const state = createInitialState();
    state.agents = [{ key: "next", name: "Next", mode: "CODER", workspaceDir: "/stale/summary" }];
    state.workerSelectionKey = "agent:next";
    state.currentAgent = { key: "previous", name: "Previous", workspaceDir: "/work/previous" };
    useAppState.mockReturnValue(state);
    const html = () => renderToStaticMarkup(React.createElement(TopNav));
    const projectAction = 'aria-label="打开项目文件"';

    expect(html()).not.toContain(projectAction);

    state.currentAgent = { key: "next", name: "Next", workspaceDir: "", meta: { workspace: { root: "/" } } };
    expect(html()).not.toContain(projectAction);

    state.currentAgent = { key: "next", name: "Next", meta: { workspace: { root: "/runtime-only" } } };
    expect(html()).not.toContain(projectAction);

    state.currentAgent = { key: "next", name: "Next", workspaceDir: "/work/current", meta: { workspace: { root: "/" } } };
    state.agentAvailability = { next: "checking" };
    expect(html()).not.toContain(projectAction);
    state.agentAvailability = { next: "available" };
    expect(html()).toContain(projectAction);
    state.agentAvailability = { next: "unavailable" };
    expect(html()).not.toContain(projectAction);
  });

	it("renders usage entry with chat total from the latest snapshot", () => {
		const state = createInitialState();
		useAppState.mockReturnValue({
			...state,
			usageSnapshot: {
				type: "usage.snapshot",
				chatId: "chat_1",
				runId: "run_1",
				model: { key: "deepseek-chat" },
				contextWindow: {
					maxSize: 128000,
					currentSize: 64000,
            modelKey: "deepseek-chat"
				},
				usage: {
					chat: {
						totalTokens: 3700,
                promptTokensDetails: { cacheHitTokens: 35, cacheMissTokens: 65 }
					},
					run: {
                totalTokens: 1234
            }
        }
    }
		});

		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).toContain("打开用量统计");
		expect(html).toContain(">50</span>");
		expect(html).toContain('aria-label="3.7K"');
		expect(html).not.toContain("1.2K");
		expect(html).not.toContain("缓存命中率");
		expect(html).not.toContain("本次调用");
	});

	it("renders the real context percent when current size exceeds the max", () => {
		const state = createInitialState();
		useAppState.mockReturnValue({
			...state,
			usagePopoverOpen: true,
			usageSnapshot: {
				type: "usage.snapshot",
				chatId: "chat_1",
				runId: "run_1",
				contextWindow: {
					maxSize: 200000,
					currentSize: 598735,
            modelKey: "MiniMax-M2.7"
				},
				usage: {
            chat: { totalTokens: 600932 }
        }
    }
		});

		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).toContain(">299</span>");
		expect(html).toContain(">299%</span>");
		expect(html).toContain("--usage-context-percent:100%");
	});

	it("does not invent context percent when current size is absent", () => {
		const state = createInitialState();
		useAppState.mockReturnValue({
			...state,
			usagePopoverOpen: true,
			usageSnapshot: {
				type: "usage.snapshot",
				chatId: "chat_1",
				runId: "run_1",
				contextWindow: {
					maxSize: 200000,
            modelKey: "MiniMax-M2.7"
				},
				usage: {
            chat: { totalTokens: 600932 }
        }
    }
		});

		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).toContain(">--%</span>");
		expect(html).toContain("总量: 200,000");
		expect(html).toContain("--usage-context-percent:0%");
	});

	it("keeps the previous usage total visible while streaming", () => {
		const state = createInitialState();
		useAppState.mockReturnValue({
			...state,
			streaming: true,
			usageSnapshot: {
				type: "usage.snapshot",
				chatId: "chat_1",
				runId: "run_1",
				contextWindow: {
					maxSize: 128000,
            currentSize: 64000
				},
				usage: {
					chat: {
						totalTokens: 3700,
                promptTokensDetails: { cacheHitTokens: 80, cacheMissTokens: 20 }
					},
					run: {
                totalTokens: 6700
            }
        }
    }
		});

		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).toContain('aria-label="3.7K"');
		expect(html).toContain(">50</span>");
		expect(html).not.toContain(">用量<");
	});

	it("renders usage popover placeholders while waiting for the first streaming snapshot", () => {
		const state = createInitialState();
		const runningState = {
			...state,
			chatId: "chat_1",
    runId: "run_1"
		};
		useAppState.mockReturnValue({
			...runningState,
			streaming: true,
			usagePopoverOpen: true,
    usageSnapshot: null
		});
		useOptionalAppContext.mockReturnValue({
			state: runningState,
			dispatch: jest.fn(),
			stateRef: { current: runningState },
			querySessionsRef: {
				current: new Map([
					[
						"request_1",
						{
							requestId: "request_1",
							chatId: "chat_1",
							runId: "run_1",
							agentKey: "",
							streaming: true,
							abortController: null,
							snapshot: null,
							bufferedEvents: [],
							bufferedDebugLines: [],
							appliedEventCount: 0,
                    appliedDebugLineCount: 0
						},
					],
        ])
			},
			chatQuerySessionIndexRef: { current: new Map() },
    activeQuerySessionRequestIdRef: { current: "request_1" }
		});

		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).toContain("用量统计");
		expect(html).toContain("上下文窗口");
		expect(html).toContain("本次调用");
		expect(html).toContain("最新运行累计");
		expect(html).toContain("对话累计");
		expect(html).toContain("<span>缓存命中率:</span><strong>--%</strong>");
		expect(html).toContain("<span>总花费:</span><strong>--</strong>");
		expect(html).toContain("<span class=\"usage-metric-label\">输入</span><strong class=\"usage-metric-value\">-</strong>");
		expect(html).not.toContain("等待用量统计事件");
	});

	it("renders the compact action after the context window value", () => {
		const state = createInitialState();
		useAppState.mockReturnValue({
			...state,
			chatId: "chat_1",
			usagePopoverOpen: true,
			usageSnapshot: {
				type: "usage.snapshot",
				chatId: "chat_1",
				runId: "run_1",
				contextWindow: {
					maxSize: 128000,
            currentSize: 64000
				},
				usage: {
            chat: { totalTokens: 64000 }
        }
    }
		});

		const html = renderToStaticMarkup(React.createElement(TopNav));
		const contextValueIndex = html.indexOf(">128,000</strong>");
		const compactIndex = html.indexOf(">压缩</span>");

		expect(html).toContain("usage-context-compact-btn");
		expect(contextValueIndex).toBeGreaterThan(-1);
		expect(compactIndex).toBeGreaterThan(contextValueIndex);
	});

	it("disables compact without a chat but keeps it available for a native active run", () => {
		const state = createInitialState();
		const usageSnapshot = {
			type: "usage.snapshot" as const,
			chatId: "chat_1",
			runId: "run_1",
			contextWindow: {
				maxSize: 128000,
        currentSize: 64000
    }
		};

		useAppState.mockReturnValue({
			...state,
			chatId: "",
			usagePopoverOpen: true,
    usageSnapshot
		});
		const missingChatHtml = renderToStaticMarkup(React.createElement(TopNav));

		useAppState.mockReturnValue({
			...state,
			chatId: "chat_1",
			streaming: true,
			usagePopoverOpen: true,
    usageSnapshot
		});
		useOptionalAppContext.mockReturnValue({
			state: {
				...state,
				chatId: "chat_1",
        runId: "run_1"
			},
			dispatch: jest.fn(),
			stateRef: {
				current: {
					...state,
					chatId: "chat_1",
            runId: "run_1"
        }
			},
			querySessionsRef: {
				current: new Map([
					[
						"request_1",
						{
							requestId: "request_1",
							chatId: "chat_1",
							runId: "run_1",
							agentKey: "",
							streaming: true,
							abortController: null,
							snapshot: null,
							bufferedEvents: [],
							bufferedDebugLines: [],
							appliedEventCount: 0,
                    appliedDebugLineCount: 0
						},
					],
        ])
			},
			chatQuerySessionIndexRef: { current: new Map() },
    activeQuerySessionRequestIdRef: { current: "request_1" }
		});
		const streamingHtml = renderToStaticMarkup(React.createElement(TopNav));

		expect(missingChatHtml).toMatch(/usage-context-compact-btn[^>]*disabled/);
		expect(streamingHtml).toMatch(/usage-context-compact-btn/);
		expect(streamingHtml).not.toMatch(/usage-context-compact-btn[^>]*disabled/);
	});

	it("renders an empty cache hit rate in the usage popover when chat cache tokens are zero or missing", () => {
		const state = createInitialState();
		useAppState.mockReturnValue({
			...state,
			usagePopoverOpen: true,
			usageSnapshot: {
				type: "usage.snapshot",
				chatId: "chat_1",
				runId: "run_1",
				contextWindow: {
					maxSize: 128000,
            currentSize: 64000
				},
				usage: {
					chat: {
						totalTokens: 1,
                promptTokensDetails: { cacheHitTokens: 0, cacheMissTokens: 0 }
            }
        }
    }
		});

		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).toContain(">50%</span>");
		expect(html).toContain('aria-label="缓存命中率"');
		expect(html).toContain("<span>缓存命中率:</span><strong>--%</strong>");
		expect(html).toContain("<span>总花费:</span><strong>--</strong>");

		useAppState.mockReturnValue({
			...state,
			usagePopoverOpen: true,
			usageSnapshot: {
				type: "usage.snapshot",
				chatId: "chat_1",
				runId: "run_1",
				contextWindow: {
					maxSize: 128000,
            currentSize: 64000
				},
				usage: {
            chat: { totalTokens: 1 }
        }
    }
		});

		const missingHtml = renderToStaticMarkup(React.createElement(TopNav));

		expect(missingHtml).toContain(">50%</span>");
		expect(missingHtml).toContain('aria-label="缓存命中率"');
		expect(missingHtml).toContain("<span>缓存命中率:</span><strong>--%</strong>");
	});

	it("calculates popover cache hit rate from chat totals instead of current call or run totals", () => {
		const state = createInitialState();
		useAppState.mockReturnValue({
			...state,
			usagePopoverOpen: true,
			usageSnapshot: {
				type: "usage.snapshot",
				chatId: "chat_1",
				runId: "run_1",
				usage: {
					current: {
                promptTokensDetails: { cacheHitTokens: 99, cacheMissTokens: 1 }
					},
					run: {
                promptTokensDetails: { cacheHitTokens: 90, cacheMissTokens: 10 }
					},
					chat: {
						totalTokens: 1,
                promptTokensDetails: { cacheHitTokens: 25, cacheMissTokens: 75 }
            }
        }
    }
		});

		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).toContain("<span>缓存命中率:</span><strong>25.00%</strong>");
		expect(html).not.toContain('aria-label="99%"');
		expect(html).not.toContain('aria-label="90%"');
	});

	it("renders chat estimated cost near the cache hit rate", () => {
		const state = createInitialState();
		useAppState.mockReturnValue({
			...state,
			usagePopoverOpen: true,
			usageSnapshot: {
				type: "usage.snapshot",
				chatId: "chat_1",
				runId: "run_1",
				usage: {
					chat: {
						totalTokens: 1200,
						promptTokensDetails: { cacheHitTokens: 25, cacheMissTokens: 75 },
						estimatedCost: {
							currency: "CNY",
							inputCacheHit: 0.00007168,
							inputCacheMiss: 0.000086,
							output: 0.000122,
                    total: 0.00027968
                }
            }
        }
    }
		});

		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).toContain("<span>缓存命中率:</span><strong>25.00%</strong>");
		expect(html).toContain('aria-label="总花费"');
		expect(html).toContain("<span>总花费:</span><strong>¥0.0003</strong>");
	});

	it("renders chat estimated cost in yuan when it is over ten fen", () => {
		const state = createInitialState();
		useAppState.mockReturnValue({
			...state,
			usagePopoverOpen: true,
			usageSnapshot: {
				type: "usage.snapshot",
				chatId: "chat_1",
				runId: "run_1",
				usage: {
					chat: {
						totalTokens: 1200,
						promptTokensDetails: { cacheHitTokens: 25, cacheMissTokens: 75 },
                estimatedCost: { currency: "CNY", total: 0.1234 }
            }
        }
    }
		});

		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).toContain("<span>总花费:</span><strong>¥0.1234</strong>");
	});

	it("renders chat estimated cost with a dollar sign for USD", () => {
		const state = createInitialState();
		useAppState.mockReturnValue({
			...state,
			usagePopoverOpen: true,
			usageSnapshot: {
				type: "usage.snapshot",
				chatId: "chat_1",
				runId: "run_1",
				usage: {
					chat: {
						totalTokens: 1200,
						promptTokensDetails: { cacheHitTokens: 25, cacheMissTokens: 75 },
                estimatedCost: { currency: "USD", total: 0.0123 }
            }
        }
    }
		});

		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).toContain("<span>总花费:</span><strong>US$0.01</strong>");
	});

	it("renders historical chat usage with an empty current call section", () => {
		const state = createInitialState();
		useAppState.mockReturnValue({
			...state,
			usagePopoverOpen: true,
			usageSnapshot: {
				type: "usage.snapshot",
				chatId: "chat_1",
				runId: "run_1",
				usage: {
					current: {},
					chat: {
						promptTokens: 900,
						completionTokens: 300,
						totalTokens: 1200,
						promptTokensDetails: { cacheHitTokens: 400, cacheMissTokens: 499 },
						completionTokensDetails: { reasoningTokens: 33 },
						llmChatCompletionCount: 6,
                toolCallCount: 9
            }
        }
    }
		});

		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).toContain("<span>缓存命中率:</span><strong>44.49%</strong>");
		expect(html).not.toContain("1.2K词元");
		expect(html).toContain("本次调用");
		expect(html).toContain("本次调用");
		expect(html).toContain("usage-metric-grid");
		expect(html).toContain("<span class=\"usage-metric-label\">输入</span><strong class=\"usage-metric-value\">-</strong>");
		expect(html).toContain("对话累计");
		expect(html).toContain("1,200");
		expect(html).toContain("400");
		expect(html).toContain("499");
		expect(html).toContain("33");
		expect(html.match(/LLM 调用/g)).toHaveLength(1);
		expect(html.match(/工具调用/g)).toHaveLength(1);
		expect(html).not.toContain("本次调用</h3><span");
	});

	it("renders compact usage tool call counts", () => {
		const state = createInitialState();
		useAppState.mockReturnValue({
			...state,
			usagePopoverOpen: true,
			events: [
				{
					type: "compact.complete",
					compactionUsage: {
						promptTokens: 500,
						completionTokens: 50,
						totalTokens: 550,
						timing: {
							firstTokenLatencyMs: 700,
                    generationDurationMs: 2000
						},
						llmChatCompletionCount: 2,
                toolCallCount: 4
            }
					},
    ] as any
		});

		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).toContain("上下文压缩");
		expect(html).toContain("LLM 调用");
		expect(html).toContain("工具调用");
		expect(html).toContain("<strong>2</strong>");
		expect(html).toContain("<strong>4</strong>");
		expect(html).not.toContain("速率");
	});

	it("derives live output speed and shows zero tool calls when tool count is missing", () => {
		const state = createInitialState();
		useAppState.mockReturnValue({
			...state,
			usagePopoverOpen: true,
			usageSnapshot: {
				type: "usage.snapshot",
				chatId: "chat_1",
				runId: "run_1",
				usage: {
					current: {
						promptTokens: 100,
						completionTokens: 42,
						totalTokens: 142,
						timing: {
							firstTokenLatencyMs: 3100,
                    generationDurationMs: 2000
                }
					},
					run: {
						promptTokens: 300,
						completionTokens: 100,
						totalTokens: 400,
						timing: {
							firstTokenLatencyTotalMs: 4000,
							firstTokenLatencyCount: 2,
                    generationDurationMs: 5000
						},
                llmChatCompletionCount: 1
					},
					chat: {
						promptTokens: 800,
						completionTokens: 300,
						totalTokens: 1100,
						timing: {
							firstTokenLatencyTotalMs: 4500,
							firstTokenLatencyCount: 3,
                    generationDurationMs: 10000
						},
                llmChatCompletionCount: 2
            }
        }
    }
		});

		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).toContain("<strong>3.1s</strong>");
		expect(html).toContain("<strong>2.0s</strong>");
		expect(html).toContain("<strong>1.5s</strong>");
		expect(html).toContain("<strong>21.0/s</strong>");
		expect(html).toContain("<strong>20.0/s</strong>");
		expect(html).toContain("<strong>30.0/s</strong>");
		expect(html.match(/首字/g)).toHaveLength(3);
		expect(html.match(/工具调用/g)).toHaveLength(3);
		expect(html.match(/<strong>0<\/strong>/g)).toHaveLength(3);
		const firstTokenIndex = html.indexOf("首字");
		const firstOutputSpeedIndex = html.indexOf("速率");
		const firstToolCallsIndex = html.indexOf("工具调用");
		expect(firstTokenIndex).toBeGreaterThan(-1);
		expect(firstTokenIndex).toBeLessThan(firstOutputSpeedIndex);
		expect(firstOutputSpeedIndex).toBeLessThan(firstToolCallsIndex);
	});

	it("renders usage popover details when opened", () => {
		const state = createInitialState();
		useAppState.mockReturnValue({
			...state,
			usagePopoverOpen: true,
			usageSnapshot: {
				type: "usage.snapshot",
				chatId: "chat_1",
				runId: "run_1",
				taskId: "task_1",
				model: { key: "deepseek-chat" },
				contextWindow: {
					maxSize: 128000,
					currentSize: 64000,
					estimatedNextCallSize: 8000,
					modelKey: "deepseek-chat",
            reasoningEffort: "HIGH"
				},
				usage: {
					current: {
						promptTokens: 100,
						completionTokens: 20,
						totalTokens: 120,
						promptTokensDetails: { cacheHitTokens: 30, cacheMissTokens: 70 },
						completionTokensDetails: { reasoningTokens: 7 },
						timing: {
							firstTokenLatencyMs: 820,
                    generationDurationMs: 952
						},
						llmChatCompletionCount: 1,
                toolCallCount: 2
					},
					run: {
						promptTokens: 300,
						completionTokens: 70,
						totalTokens: 370,
						promptTokensDetails: { cacheHitTokens: 80, cacheMissTokens: 220 },
						completionTokensDetails: { reasoningTokens: 17 },
						timing: {
							firstTokenLatencyTotalMs: 1560,
							firstTokenLatencyCount: 2,
                    generationDurationMs: 3889
						},
						llmChatCompletionCount: 3,
                toolCallCount: 4
					},
					chat: {
						promptTokens: 800,
						completionTokens: 200,
						totalTokens: 1000,
						promptTokensDetails: { cacheHitTokens: 280, cacheMissTokens: 520 },
						completionTokensDetails: { reasoningTokens: 27 },
						timing: {
							firstTokenLatencyTotalMs: 2700,
							firstTokenLatencyCount: 3,
                    generationDurationMs: 20202
						},
						llmChatCompletionCount: 8,
                toolCallCount: 11
            }
        }
    }
		});

		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).toContain("用量统计");
		expect(html).toContain("deepseek-chat");
		expect(html).toContain("· 高");
		expect(html).toContain("上下文窗口");
		expect(html).toContain(">50%</span>");
		expect(html).toContain("64,000");
		expect(html).toContain("128,000");
		expect(html).toContain("已使用: 64,000; 总量: 128,000; 百分比: 50.00%");
		expect(html).toContain("本次调用");
		expect(html).toContain("最新运行累计");
		expect(html).toContain("对话累计");
		expect(html).toContain("输入");
		expect(html).toContain("输出");
		expect(html).toContain("总计");
		expect(html).toContain("推理");
		expect(html).toContain("缓存命中");
		expect(html).toContain("缓存未命中");
		expect(html).toContain("首字");
		expect(html).toContain("<strong>820ms</strong>");
		expect(html).toContain("<strong>780ms</strong>");
		expect(html).toContain("<strong>900ms</strong>");
		expect(html.match(/首字/g)).toHaveLength(3);
		expect(html.match(/速率/g)).toHaveLength(3);
		expect(html).toContain("<strong>21.0/s</strong>");
		expect(html).toContain("<strong>18.0/s</strong>");
		expect(html).toContain("<strong>9.9/s</strong>");
		expect(html.match(/LLM 调用/g)).toHaveLength(3);
		expect(html.match(/工具调用/g)).toHaveLength(3);
		const firstTokenIndex = html.indexOf("首字");
		const firstOutputSpeedIndex = html.indexOf("速率");
		const firstLlmCallsIndex = html.indexOf("LLM 调用");
		const firstToolCallsIndex = html.indexOf("工具调用");
		expect(firstTokenIndex).toBeGreaterThan(-1);
		expect(firstTokenIndex).toBeLessThan(firstOutputSpeedIndex);
		expect(firstOutputSpeedIndex).toBeLessThan(firstLlmCallsIndex);
		expect(firstLlmCallsIndex).toBeLessThan(firstToolCallsIndex);
		expect(html).toContain("关闭用量统计");
		expect(html).not.toContain(">close<");
	});

	it("renders run errors when websocket transport is not in an error state", () => {
		const state = createInitialState();
		useAppState.mockReturnValue({
			...state,
    events: [{ type: "run.error" }] as any
		});

		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).toContain(">运行异常<");
		expect(html).toContain("is-error");
	});

	it("renders idle status with websocket-ready styling by default", () => {
		const state = createInitialState();
		useAppState.mockReturnValue({
    ...state
		});

		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).toContain(">待命<");
		expect(html).toContain("is-idle");
	});

	it("does not render the debug panel button by default", () => {
		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).not.toContain("打开调试面板");
		expect(html).not.toContain("bug_report");
	});

	it("renders the debug panel button when enabled by env", () => {
		globalWithStorage.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
    DEBUG_PANEL_ENABLED: "true"
		};

		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).toContain("打开调试面板");
		expect(html).toContain("bug_report");
	});

	it.each([true, "true"])("renders only the Debug action for Desktop Agent when enabled (%s)", (desktopMode) => {
		globalWithStorage.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
			DESKTOP_APP: desktopMode,
			DEBUG_PANEL_ENABLED: "true",
    VOICE_ENABLED: "true"
		};

		const html = renderToStaticMarkup(React.createElement(TopNav, { surface: "agent" }));

		expect(html.match(/bug_report/g)).toHaveLength(1);
		expect(html).not.toContain("open_in_new");
		expect(html).not.toContain("folder_open");
		expect(html).not.toContain('aria-label="Open terminal"');
		expect(html).not.toContain("volume_up");
	});

	it.each([undefined, false, "false", ""])("hides the Desktop Agent Debug button when disabled (%s)", (debugFlag) => {
		globalWithStorage.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
			DESKTOP_APP: "true",
    DEBUG_PANEL_ENABLED: debugFlag
		};

		const html = renderToStaticMarkup(React.createElement(TopNav, { surface: "agent" }));

		expect(html).not.toContain("bug_report");
		expect(html).not.toContain("open_in_new");
	});

	it("keeps Standalone Agent and Desktop root actions unchanged", () => {
		const standaloneAgentHtml = renderToStaticMarkup(
			React.createElement(TopNav, { surface: "agent" }),
		);
		expect(standaloneAgentHtml).toContain("open_in_new");

		globalWithStorage.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { DESKTOP_APP: "true" };
		const desktopRootHtml = renderToStaticMarkup(React.createElement(TopNav));
		expect(desktopRootHtml).toContain("dock_to_right");
		expect(desktopRootHtml).toContain("scaleX(-1)");
	});

	it("renders the terminal button in Desktop root mode when worker showTerminal is enabled", () => {
		globalWithStorage.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { DESKTOP_APP: "true" };
		const state = createInitialState();
		state.agents = [{ key: "coder", name: "Coder", mode: "CODER", interactionConfig: { showTerminal: true } }];
		state.workerSelectionKey = "agent:coder";
		state.currentAgent = state.agents[0];
		useAppState.mockReturnValue(state);

		const html = renderToStaticMarkup(React.createElement(TopNav));

		expect(html).toContain('data-material-icon="terminal"');
		expect(mockUseTerminalAgentStatuses).toHaveBeenLastCalledWith(true);
	});
});
