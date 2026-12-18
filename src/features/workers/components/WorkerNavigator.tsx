import { useClientPageNavigation } from "@/shared/ui/ClientNavigationContext";
import { SidebarTouchContext } from "./SidebarTouchContext";
import { getClientStorage } from "@/shared/utils/clientStorage";
import { buildClientLayoutHref } from "@/shared/utils/mobileRoutes";
import libraryPresentation from "@/shared/ui/Presentation.module.css";
import { bindCssModuleClasses } from "@/shared/utils/cssModuleClasses";
import sharedPresentation from "@/shared/ui/Presentation.module.css";
import { App as AntdApp } from "antd";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import {
  Badge,
  Button,
  Flex,
  Input,
  Popover,
  Spin,
} from "antd";
import { useAppContext } from "@/app/state/AppContext";
import { useAppMessage } from "@/shared/ui/useAppMessage";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { UiButton } from "@/shared/ui/UiButton";
import { usePanelResize } from "@/shared/ui/usePanelResize";
import { CopyInfoModal } from "@/shared/ui/CopyInfoModal";
import { BottomSheet } from "@/shared/ui/BottomSheet";
import {
  isQuickActionsEnabled,
  isSettingsMenuEnabled,
} from "@/shared/config/featureFlags";
import { readProductBrand } from "@/shared/config/runtimeConfig";
import { useI18n } from "@/shared/i18n";
import { selectNavigationState } from "@/app/state/selectors";
import { AgentIcon } from "@/shared/icons/agent";
import { useWorkerSidebarData } from "@/features/workers/hooks/useWorkerSidebarData";
import { resolveCurrentWorkerSummary } from "../lib/currentWorker";
import type { WorkerActionHandlers } from "./WorkerActionsMenu";
import { WorkerConversationPreviewList } from "@/features/workers/components/WorkerConversationPreviewList";
import { SidebarHistorySection } from "@/features/chats/components/SidebarHistorySection";
import { markChatRead } from "@/shared/data";
import { useChatOperations } from "@/features/chats/hooks/useChatOperations";
import {
  isChatActiveRun,
  isWorkerAttentionChat,
} from "@/features/chats/lib/chatRunState";
import { resolveSidebarChatRuntime } from "@/features/runs/lib/runRuntimeState";
import type { WorkerConversationRow } from "@/features/workers/lib/workerState";
import { openWorkerDirectory } from "@/features/workers/lib/workerWorkspace";
import { useTerminalAgentStatuses } from "@/features/terminal/hooks/useActiveTerminalAgents";
import {
  buildAgentCopyInfoGroups,
  type AgentCopySummary,
} from "@/features/workers/lib/agentCopyInfo";
import type { AgentDetailResponse } from "@/shared/data";
import { AgentProjectCreateDialog } from "@/features/agents/components/AgentProjectCreateDialog";
import { useAgentProjectCreate } from "@/features/agents/hooks/useAgentProjectCreate";
import { handleCreateAgentSuccess } from "@/features/workers/lib/agentProjectCreated";
import {
  deleteManagedAgent,
  loadAgentCopyDetail as requestAgentCopyDetail,
  renameManagedAgent,
} from "@/features/agents/lib/agentOperations";
import { WorkerQuickActions } from "./WorkerQuickActions";
import { PinnedChatSection } from "./PinnedChatSection";
import { PrimaryChatNavigation } from "./PrimaryChatNavigation";
import { selectPrimaryNavigation } from "../lib/primaryNavigation";
import { supportsPrimaryChat } from "@/features/chats/lib/primaryChatIntent";
import { SidebarAgentNavigation } from "./SidebarAgentNavigation";
import { splitSidebarWorkers } from "../lib/sidebarNavigation";
import { readStoredGeneralAgentKey, persistGeneralAgentKey } from "@/shared/utils/generalAgentPreference";
import "./WorkerNavigator.module.css";
const presentationClasses = bindCssModuleClasses({ ...sharedPresentation });


const LEFT_SIDEBAR_BASE_CLASS =
  "sidebar left-sidebar is-open tw:!relative tw:gap-1.5 tw:px-0 tw:pt-0 tw:pb-[10px]";

const LEFT_SIDEBAR_WIDTH_CLASS = {
  open: "tw:w-[var(--left-sidebar-width)]",
  closed: "tw:w-[var(--left-sidebar-close-width)]",
} as const;

const LEFT_SIDEBAR_TOP_ROW_CLASS =
  "worker-navigation-header tw:flex tw:h-9 tw:min-h-9 tw:shrink-0 tw:items-center tw:justify-between tw:gap-3 tw:px-3 tw:py-0";

const CHAT_LIST_CLASS =
  "chat-list tw:min-h-0 tw:flex-1 tw:overflow-y-auto";

const WORKER_COLLAPSED_ICON_BASE_CLASS =
  "worker-collapsed-icon tw:flex tw:h-auto tw:w-full tw:flex-col tw:items-center tw:justify-center tw:gap-0.5 tw:border-0 tw:bg-transparent tw:!p-0.5 tw:text-ink-2 tw:shadow-none tw:hover:!bg-accent-soft";

const WORKER_COLLAPSED_ICON_STATE_CLASS = {
  active: "is-active tw:bg-accent-soft tw:!text-accent",
  idle: "",
} as const;

const WORKER_COLLAPSED_NAME_BADGE_CLASS =
  "worker-collapsed-name-badge tw:min-w-0 tw:max-w-[48px] tw:text-center";

const WORKER_COLLAPSED_NAME_CLASS =
  "worker-collapsed-name tw:inline-block tw:max-w-full tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:text-left tw:align-top tw:text-[10px] tw:leading-[1.2]";

const LEFT_SIDEBAR_WIDTH_STORAGE_KEY = "agent-webclient:left-sidebar-width";
const LEFT_SIDEBAR_DEFAULT_WIDTH = 260;
const LEFT_SIDEBAR_MIN_WIDTH = 260;
const LEFT_SIDEBAR_MAIN_MIN_WIDTH = 420;
const LEFT_SIDEBAR_RIGHT_DEFAULT_WIDTH = 450;
const LEFT_SIDEBAR_SSR_VIEWPORT_WIDTH = 1280;

function getLeftSidebarMaxWidth(): number {
  const viewportWidth =
    typeof window === "undefined"
      ? LEFT_SIDEBAR_SSR_VIEWPORT_WIDTH
      : window.innerWidth;
  let rightSidebarWidth = LEFT_SIDEBAR_RIGHT_DEFAULT_WIDTH;
  if (typeof window !== "undefined") {
    const raw = getComputedStyle(document.documentElement)
      .getPropertyValue("--right-sidebar-width")
      .trim();
    const parsed = raw ? Number.parseFloat(raw) : NaN;
    if (Number.isFinite(parsed) && parsed > 0) {
      rightSidebarWidth = parsed;
    }
  }
  return Math.max(
    LEFT_SIDEBAR_MIN_WIDTH,
    viewportWidth - LEFT_SIDEBAR_MAIN_MIN_WIDTH - rightSidebarWidth,
  );
}

function clampLeftSidebarWidth(
  width: number,
  maxWidth = getLeftSidebarMaxWidth(),
): number {
  return Math.min(Math.max(width, LEFT_SIDEBAR_MIN_WIDTH), maxWidth);
}

function readStoredLeftSidebarWidth(): number {
  if (typeof window === "undefined") {
    return LEFT_SIDEBAR_DEFAULT_WIDTH;
  }

  try {
    const stored = getClientStorage("local")?.getItem(
      LEFT_SIDEBAR_WIDTH_STORAGE_KEY,
    );
    const parsed = stored ? Number.parseInt(stored, 10) : NaN;
    return clampLeftSidebarWidth(
      Number.isFinite(parsed) ? parsed : LEFT_SIDEBAR_DEFAULT_WIDTH,
    );
  } catch {
    return clampLeftSidebarWidth(LEFT_SIDEBAR_DEFAULT_WIDTH);
  }
}

function persistLeftSidebarWidth(width: number): void {
  if (typeof window === "undefined") return;

  try {
    getClientStorage("local")?.setItem(
      LEFT_SIDEBAR_WIDTH_STORAGE_KEY,
      String(width),
    );
  } catch {
    // Width persistence is a convenience; resizing should still work.
  }
}

interface WorkerNavigatorProps {
  mobile?: boolean;
  onClose?: () => void;
  onOpenProject: (agentKey: string) => void;
  onOpenCommand: (type: "automation" | "agents" | "kbases") => void;
  onOpenMemory: () => void;
  onOpenSearch: () => void;
  renderSettingsMenu: (close: () => void) => React.ReactNode;
  settingsSummary?: React.ReactNode;
  /** 递增这个序号表示移动端壳层要求重新打开设置菜单（例如页面抽屉刚关闭）。 */
  settingsMenuReopenToken?: number;
}

export const WorkerNavigator: React.FC<WorkerNavigatorProps> = ({
  mobile = false,
  onClose,
  onOpenProject,
  onOpenCommand,
  onOpenMemory,
  onOpenSearch,
  renderSettingsMenu,
  settingsSummary,
  settingsMenuReopenToken,
}) => {
  const { modal } = AntdApp.useApp();
  const { state, stateRef, dispatch, querySessionsRef } = useAppContext();
  const expanded = mobile || state.leftDrawerOpen;
  const navigatePage = useClientPageNavigation();
  const [sorting, setSorting] = useState(false);
  const { t } = useI18n();
  const message = useAppMessage();
  const primaryChatOperations = useChatOperations("", dispatch, t);
  const terminalAgentStatuses = useTerminalAgentStatuses();
  const settingsMenuEnabled = isSettingsMenuEnabled();
  const quickActionsEnabled = isQuickActionsEnabled();
  const navigation = selectNavigationState(state);
  const isSidebarLoading = navigation.sidebarPendingRequestCount > 0;
  useEffect(() => {
    try {
      if (getClientStorage("local").getItem("agent:show-bots") !== "false") {
        dispatch({ type: "SET_PRIMARY_NAVIGATION", enabled: true });
      }
    } catch { /* Navigation remains available without storage. */ }
  }, [dispatch]);
  const [generalAgentKey, setGeneralAgentKey] = useState(readStoredGeneralAgentKey);
  const [historyAgentKey, setHistoryAgentKey] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
  const [agentCopyTarget, setAgentCopyTarget] = useState<AgentCopySummary | null>(null);
  const [agentCopyDetail, setAgentCopyDetail] = useState<AgentDetailResponse | null>(null);
  const [agentCopyLoading, setAgentCopyLoading] = useState(false);
  const [agentCopyError, setAgentCopyError] = useState("");
  const agentCopyRequestRef = useRef(0);
  useEffect(() => () => {
    agentCopyRequestRef.current += 1;
  }, []);

  const [sidebarWidth, setSidebarWidth] = useState(readStoredLeftSidebarWidth);
  const [sidebarMaxWidth, setSidebarMaxWidth] = useState(getLeftSidebarMaxWidth);

  useEffect(() => {
    if (mobile) return;
    document.documentElement.style.setProperty(
      "--left-sidebar-width",
      `${sidebarWidth}px`,
    );
  }, [sidebarWidth, mobile]);

  useEffect(() => {
    if (mobile) return;
    const handleWindowResize = () => {
      const nextMaxWidth = getLeftSidebarMaxWidth();
      setSidebarMaxWidth(nextMaxWidth);
      setSidebarWidth((width) => clampLeftSidebarWidth(width, nextMaxWidth));
    };

    window.addEventListener("resize", handleWindowResize);
    return () => window.removeEventListener("resize", handleWindowResize);
  }, [mobile]);

  const updateSidebarWidth = useCallback((width: number) => {
    const nextMaxWidth = getLeftSidebarMaxWidth();
    const nextWidth = clampLeftSidebarWidth(width, nextMaxWidth);
    setSidebarMaxWidth(nextMaxWidth);
    setSidebarWidth(nextWidth);
    return nextWidth;
  }, []);

  const resizeStartWidthRef = useRef(sidebarWidth);
  const { handlePointerDown: handleResizePointerDown } = usePanelResize({
    axis: "horizontal",
    onResizeStart: () => {
      resizeStartWidthRef.current = sidebarWidth;
    },
    onResize: (delta) =>
      updateSidebarWidth(resizeStartWidthRef.current + delta),
    onResizeEnd: (delta) => {
      persistLeftSidebarWidth(
        updateSidebarWidth(resizeStartWidthRef.current + delta),
      );
    },
  });

  const handleResizeKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>) => {
      let nextWidth: number | null = null;

      if (event.key === "ArrowRight") {
        nextWidth = sidebarWidth + 16;
      } else if (event.key === "ArrowLeft") {
        nextWidth = sidebarWidth - 16;
      } else if (event.key === "Home") {
        nextWidth = LEFT_SIDEBAR_MIN_WIDTH;
      } else if (event.key === "End") {
        nextWidth = sidebarMaxWidth;
      }

      if (nextWidth === null) return;
      event.preventDefault();
      persistLeftSidebarWidth(updateSidebarWidth(nextWidth));
    },
    [sidebarMaxWidth, sidebarWidth, updateSidebarWidth],
  );

  const {
    filteredWorkerRows,
    workerIconsByKey,
    workerChatsByKey,
    workerUnreadCountByKey,
    workerTotalCountByKey,
  } = useWorkerSidebarData({
    agents: state.agents,
    chatFilter: "",
    chats: state.chats,

    temporaryPinnedAgentKey: state.temporaryPinnedAgentKey,
    workerRows: state.workerRows,
    workerSortMode: "byTime",
  });

  const primaryAgentKeys = useMemo(() => new Set(state.agents.filter(agent => supportsPrimaryChat(agent.mode)).map(agent => agent.key)), [state.agents]);
  const generalWorkers = splitSidebarWorkers(state.workerRows, state.agents).general.filter(row => !primaryAgentKeys.has(row.sourceId));
  const currentGeneralKey = generalWorkers.some(row => row.key === generalAgentKey)
    ? generalAgentKey : "";
  useEffect(() => {
    // Keep a valid saved choice when routing or initial hydration selects another Agent.
    if (!generalWorkers.some(row => row.key === generalAgentKey) &&
      generalWorkers.some(row => row.key === state.workerSelectionKey)) {
      setGeneralAgentKey(state.workerSelectionKey);
    }
  }, [generalAgentKey, state.workerSelectionKey, state.workerRows, state.agents]);

  useEffect(() => {
    if (!settingsMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setSettingsMenuOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [settingsMenuOpen]);

  // 移动端从设置菜单进过页面后，壳层会用递增的序号要求把菜单原样打开。
  const settingsMenuReopenTokenRef = useRef(settingsMenuReopenToken ?? 0);
  useEffect(() => {
    const token = settingsMenuReopenToken ?? 0;
    if (token === settingsMenuReopenTokenRef.current) return;
    settingsMenuReopenTokenRef.current = token;
    if (mobile && settingsMenuEnabled) setSettingsMenuOpen(true);
  }, [mobile, settingsMenuEnabled, settingsMenuReopenToken]);

  const handleSelectChat = (chatId: string) => {
    window.dispatchEvent(
      new CustomEvent("agent:load-chat", { detail: { chatId } }),
    );
  };

  const handleSelectWorker = (workerKey: string) => {
    window.dispatchEvent(
      new CustomEvent("agent:select-worker", {
        detail: {
          workerKey,
          focusComposerOnComplete: true,
          preferNewChat: true,
        },
      }),
    );
  };

  const startNewConversationForWorker = (
    workerKey: string,
    options: { focusComposerOnComplete?: boolean } = {},
  ) => {
    const normalizedWorkerKey = String(workerKey || "").trim();
    const row =
      state.workerIndexByKey.get(normalizedWorkerKey) ||
      state.workerRows.find((item) => item.key === normalizedWorkerKey);
    if (!row) return;

    const workerChats = workerChatsByKey.get(normalizedWorkerKey) || [];
    flushSync(() => {
      dispatch({
        type: "SET_WORKER_SELECTION_KEY",
        workerKey: normalizedWorkerKey,
      });
      dispatch({ type: "SET_WORKER_RELATED_CHATS", chats: workerChats });
      dispatch({
        type: "SET_WORKER_CHAT_PANEL_COLLAPSED",
        collapsed: true,
      });
    });

    window.dispatchEvent(
      new CustomEvent("agent:start-new-conversation", {
        detail: {
          ...(row.type === "agent" ? { agentKey: row.sourceId } : {}),
          preserveWorkerContext: true,
          focusComposerOnComplete: Boolean(options.focusComposerOnComplete),
        },
      }),
    );
  };

  const handleStartNewConversationForWorker = (
    e: React.MouseEvent<HTMLElement>,
    workerKey: string,
  ) => {
    e.stopPropagation();
    startNewConversationForWorker(workerKey);
  };

  const handleSelectCollapsedWorker = (workerKey: string) => {
    const workerChats = (workerChatsByKey.get(workerKey) || []).filter((chat) => !chat.pinned);
    const runningChat = workerChats.find(isWorkerChatRunning);
    const latestChat = workerChats[0];
    const targetChat =
      runningChat ||
      (isWorkerAttentionChat(latestChat) ? latestChat : undefined);
    if (targetChat?.chatId) {
      window.dispatchEvent(
        new CustomEvent("agent:load-chat", {
          detail: {
            chatId: targetChat.chatId,
            focusComposerOnComplete: true,
          },
        }),
      );
      return;
    }

    startNewConversationForWorker(workerKey, { focusComposerOnComplete: true });
  };

  const openHistory = useCallback((agentKey = "") => {
    setHistoryAgentKey(agentKey);
    setHistoryOpen(true);
  }, []);

  useEffect(() => {
    const handler = () => {
      openHistory();
    };
    window.addEventListener("agent:open-worker-history", handler);
    return () =>
      window.removeEventListener("agent:open-worker-history", handler);
  }, [openHistory]);

  const handleMarkWorkerAllRead = async (
    event: React.MouseEvent<HTMLElement>,
    workerKey: string,
  ) => {
    event.stopPropagation();
    const row =
      state.workerIndexByKey.get(workerKey) ||
      state.workerRows.find((item) => item.key === workerKey);
    if (!row || row.type !== "agent") return;
    const agentKey = String(row.sourceId || "").trim();
    if (!agentKey) return;
    dispatch({ type: "MARK_AGENT_CHATS_READ", agentKey });
    try {
      await markChatRead({ agentKey });
    } catch (error) {
      dispatch({
        type: "APPEND_DEBUG",
        line: `[mark all read error] ${(error as Error).message}`,
      });
      window.dispatchEvent(new CustomEvent("agent:refresh-worker-data"));
    }
  };

  const handleOpenDirectory = (workerKey: string, directoryType: "workspace" | "config") => {
    const row =
      state.workerIndexByKey.get(workerKey) ||
      state.workerRows.find((item) => item.key === workerKey);
    if (mobile && row) {
      if (directoryType === "workspace") onOpenProject(row.sourceId);
      else navigatePage?.(`/agents/${encodeURIComponent(row.sourceId)}`);
      return;
    }
    void openWorkerDirectory(row, directoryType, t, (line) => {
      dispatch({ type: "APPEND_DEBUG", line });
    });
  };

  const handleOpenWorkspace = (workerKey: string) =>
    handleOpenDirectory(workerKey, "workspace");

  const handleOpenConfigDirectory = (workerKey: string) =>
    handleOpenDirectory(workerKey, "config");

  const handleRenameAgent = (
    workerKey: string,
    agentKey: string,
    currentName: string,
  ) => {
    let nextName = currentName;
    modal.confirm({
      title: t("leftSidebar.renameAgent"),
      content: (
        <Input
          autoFocus
          className="left-sidebar-rename-agent-input"
          defaultValue={currentName}
          maxLength={120}
          placeholder={t("leftSidebar.renameAgentPlaceholder")}
          onChange={(event) => {
            nextName = event.target.value;
          }}
        />
      ),
      okText: t("leftSidebar.renameAgent"),
      cancelText: t("chatActions.cancel"),
      onOk: async () => {
        const newName = nextName.trim();
        if (!newName) return;
        try {
          await renameManagedAgent(agentKey, newName);
          message.success(t("leftSidebar.renameAgentSuccess"));
          window.dispatchEvent(new CustomEvent("agent:refresh-worker-data"));
        } catch (error) {
          dispatch({
            type: "APPEND_DEBUG",
            line: `[rename agent error] ${(error as Error).message}`,
          });
          throw error;
        }
      },
    });
  };

  const handleEditAgent = (agentKey: string) => {
    const routeSearch = window.location.search || "";
    const target = `/agents/${encodeURIComponent(agentKey)}${routeSearch}`;
    if (navigatePage) { navigatePage(target); return; }
    window.open(
      target,
      "_blank",
    );
  };

  const loadAgentCopyDetail = (target: AgentCopySummary) => {
    const requestId = agentCopyRequestRef.current + 1;
    agentCopyRequestRef.current = requestId;
    setAgentCopyLoading(true);
    setAgentCopyError("");
    setAgentCopyDetail(null);
    void requestAgentCopyDetail(target.agentKey)
      .then((detail) => {
        if (agentCopyRequestRef.current !== requestId) return;
        setAgentCopyDetail(detail);
      })
      .catch((error) => {
        if (agentCopyRequestRef.current !== requestId) return;
        const errorMessage = error instanceof Error ? error.message : String(error);
        setAgentCopyError(errorMessage);
        dispatch({
          type: "APPEND_DEBUG",
          line: `[load agent copy detail error] ${errorMessage}`,
        });
      })
      .finally(() => {
        if (agentCopyRequestRef.current === requestId) {
          setAgentCopyLoading(false);
        }
      });
  };

  const handleCopyAgent = (workerKey: string, agentKey: string) => {
    const row =
      state.workerIndexByKey.get(workerKey) ||
      state.workerRows.find((item) => item.key === workerKey);
    const target: AgentCopySummary = {
      agentKey: String(agentKey || row?.sourceId || "").trim(),
      name: String(row?.displayName || agentKey || "").trim(),
      type: row?.agentType,
      role: row?.role,
      workspaceDir: row?.workspaceDir,
      workspaceName: row?.workspaceName,
    };
    if (!target.agentKey) return;
    setAgentCopyTarget(target);
    loadAgentCopyDetail(target);
  };

  const handleCloseAgentCopy = () => {
    agentCopyRequestRef.current += 1;
    setAgentCopyTarget(null);
    setAgentCopyDetail(null);
    setAgentCopyLoading(false);
    setAgentCopyError("");
  };

  const handleDeleteAgent = (workerKey: string, agentKey: string) => {
    const row =
      state.workerIndexByKey.get(workerKey) ||
      state.workerRows.find((item) => item.key === workerKey);
    const name = row?.displayName || agentKey;
    modal.confirm({
      title: t("leftSidebar.deleteAgent"),
      content: t("leftSidebar.deleteAgentConfirm", { name }),
      okText: t("chatActions.delete.ok"),
      okButtonProps: { danger: true },
      cancelText: t("chatActions.cancel"),
      onOk: async () => {
        try {
          await deleteManagedAgent(agentKey);
          window.dispatchEvent(new CustomEvent("agent:refresh-worker-data"));
        } catch (error) {
          dispatch({
            type: "APPEND_DEBUG",
            line: `[delete agent error] ${(error as Error).message}`,
          });
          throw error;
        }
      },
    });
  };

  const handleClearPrimary = (agentKey: string, chatId: string) => {
    const current = selectPrimaryNavigation(stateRef.current.agents, stateRef.current.chats).find(row => row.agent.key === agentKey)?.chat;
    if (primaryChatOperations.pending || current?.chatId !== chatId || isChatActiveRun(current) || current.hasPendingAwaiting) return;
    modal.confirm({
      title: t("leftSidebar.navigation.clearPrimary"),
      content: t("leftSidebar.navigation.clearPrimaryDescription"),
      okText: t("leftSidebar.navigation.clearPrimary"),
      cancelText: t("chatActions.cancel"),
      onOk: async () => {
        const latest = selectPrimaryNavigation(stateRef.current.agents, stateRef.current.chats).find(row => row.agent.key === agentKey)?.chat;
        if (latest?.chatId !== chatId || isChatActiveRun(latest) || latest.hasPendingAwaiting) return;
        const wasActive = stateRef.current.chatId === chatId;
        await primaryChatOperations.archive(chatId);
        window.dispatchEvent(new CustomEvent("agent:refresh-worker-data"));
        if (wasActive && (!stateRef.current.chatId || stateRef.current.chatId === chatId)) {
          startNewConversationForWorker(`agent:${agentKey}`, { focusComposerOnComplete: true });
        }
      },
    });
  };

  const workerActions: WorkerActionHandlers = {
    onOpenProject,
    onOpenWorkspace: handleOpenWorkspace,
    onOpenConfigDirectory: handleOpenConfigDirectory,
    onRenameAgent: handleRenameAgent,
    onEditAgent: handleEditAgent,
    onCopyAgent: handleCopyAgent,
    onDeleteAgent: handleDeleteAgent,
  };

  const handleCloseHistory = () => {
    setHistoryOpen(false);
  };

  const getWorkerChatLoading = (chatId: string) => {
    const normalizedChatId = String(chatId || "").trim();
    if (!normalizedChatId) return false;
    return resolveSidebarChatRuntime(
      normalizedChatId,
      state.chats,
      querySessionsRef,
    ).running;
  };

  const isWorkerChatRunning = (chat: WorkerConversationRow) =>
    resolveSidebarChatRuntime(
      chat.chatId,
      state.chats,
      querySessionsRef,
    ).running || isChatActiveRun(chat);

  const agentProjectCreate = useAgentProjectCreate({
    onCreated: (agentKey) => handleCreateAgentSuccess(agentKey, dispatch, stateRef),
    onError: (error) => dispatch({
      type: "APPEND_DEBUG",
      line: `[new project error] ${(error as Error).message}`,
    }),
  });

  const brand = readProductBrand();
  const mobileHref = !mobile && expanded
    ? buildClientLayoutHref(
      "/mobile",
      typeof window === "undefined" ? "" : window.location?.search || "",
      state.chatId,
      state.pendingNewChatAgentKey || resolveCurrentWorkerSummary(state)?.sourceId,
    )
    : undefined;

  // 设置入口在移动端是底部抽屉的触发器，桌面端则是气泡菜单的锚点。
  const settingsTrigger = (
    <UiButton
      className={presentationClasses("icon-btn ui-icon-hover-24")}
      id="settings-btn"
      variant="ghost"
      aria-label={t("leftSidebar.openSettingsMenu")}
      aria-haspopup={mobile ? "dialog" : "menu"}
      aria-expanded={settingsMenuOpen}
      onClick={mobile ? () => setSettingsMenuOpen(open => !open) : undefined}
    >
      <MaterialIcon
        name="settings"
        className="ui-icon-hover-24-target"
      />
      {expanded && (
        <>
          <span>{t("leftSidebar.settings")}</span>
          {settingsSummary}
        </>
      )}
    </UiButton>
  );

  return (
    <SidebarTouchContext.Provider value={mobile && sorting}>
      <aside
        className={`${LEFT_SIDEBAR_BASE_CLASS} ${
          expanded
            ? LEFT_SIDEBAR_WIDTH_CLASS.open
            : LEFT_SIDEBAR_WIDTH_CLASS.closed
        }`}
        id="left-sidebar"
      >
        {expanded && !mobile && (
          <button
            type="button"
            className="left-sidebar-resize-handle"
            aria-label={t("leftSidebar.resize.ariaLabel")}
            aria-orientation="vertical"
            aria-valuemin={LEFT_SIDEBAR_MIN_WIDTH}
            aria-valuemax={sidebarMaxWidth}
            aria-valuenow={sidebarWidth}
            role="separator"
            tabIndex={0}
            title={t("leftSidebar.resize.title")}
            onPointerDown={handleResizePointerDown}
            onKeyDown={handleResizeKeyDown}
          />
        )}
        {expanded && (
          <>
            <Flex
              align="center"
              justify="space-between"
              gap={12}
              className={LEFT_SIDEBAR_TOP_ROW_CLASS}
            >
              <Flex align="center" gap={6} style={{ minWidth: 0 }}>
                <div className={presentationClasses("brand-text")} title={brand.title}>
                  <strong>{brand.name}</strong>
                  {brand.subtitle && <span>{brand.subtitle}</span>}
                </div>
                {mobileHref && (
                  <a
                    href={mobileHref}
                    className="ui-btn ui-btn-sm ui-btn-ghost is-icon-only ui-icon-hover-24"
                    aria-label={t("mobile.mobile")}
                    title={t("mobile.mobile")}
                  >
                    <MaterialIcon name="smartphone" />
                  </a>
                )}
              </Flex>
              <Flex gap={4} style={{ flexShrink: 0 }}>
                {mobile && <UiButton size="sm" variant="ghost" iconOnly active={sorting}
                  aria-label={t("mobile.sort")} aria-pressed={sorting} onClick={() => setSorting(!sorting)}>
                  <MaterialIcon name="list_arrow" />
                </UiButton>}
                <UiButton size="sm" variant="ghost" iconOnly className="ui-icon-hover-24"
                  aria-label={t("leftSidebar.navigation.search")} title={t("leftSidebar.navigation.search")}
                  onClick={onOpenSearch}><MaterialIcon name="search" /></UiButton>
                <UiButton
                  size="sm"
                  variant="ghost"
                  className="ui-icon-hover-24"
                  iconOnly
                  aria-label={t("mobile.closeNavigation")}
                  onClick={() => mobile ? onClose?.() : dispatch({ type: "SET_LEFT_DRAWER_OPEN", open: false })}
                >
                  <MaterialIcon name="dock_to_right" className="tw:text-[16px]" />
                </UiButton>
              </Flex>
            </Flex>
          </>
        )}

        <div className={CHAT_LIST_CLASS} id="chat-list">
          {expanded && quickActionsEnabled && (
            <WorkerQuickActions onOpenCommand={onOpenCommand} onOpenMemory={onOpenMemory}
              hideNewChat={state.primaryNavigation && generalWorkers.length === 0}
              newChatDisabled={!currentGeneralKey}
              onNewChat={() => startNewConversationForWorker(currentGeneralKey, { focusComposerOnComplete: true })} />
          )}
          <Spin spinning={isSidebarLoading} tip={t("leftSidebar.loading")}>
            {expanded ? (
              <>
                <PinnedChatSection
                  collapsed={false}
                  excludeAgentKeys={primaryAgentKeys}
                  onSelectChat={handleSelectChat}
                  getChatLoading={getWorkerChatLoading}
                  botActions={{
                    onStartPrimary: key => startNewConversationForWorker(key, { focusComposerOnComplete: true }),
                    onOpenHistory: openHistory, onClearPrimary: handleClearPrimary, onEditAgent: handleEditAgent,
                  }}
                />
              {state.primaryNavigation && <PrimaryChatNavigation
                onSelectChat={handleSelectChat}
                onStartPrimary={(key) => startNewConversationForWorker(key, { focusComposerOnComplete: true })}
                onOpenHistory={openHistory}
                onClearPrimary={handleClearPrimary}
                onEditAgent={handleEditAgent}
                getChatLoading={getWorkerChatLoading}
              />}
                <SidebarAgentNavigation
                  excludeAgentKeys={primaryAgentKeys}
                  generalAgentKey={currentGeneralKey}
                  onSelectGeneralAgent={(key) => { setGeneralAgentKey(key); persistGeneralAgentKey(key); handleSelectWorker(key); }}
                  onNewConversation={(key) => startNewConversationForWorker(key, { focusComposerOnComplete: true })}
                  onNewProject={agentProjectCreate.begin}
                  creatingProject={agentProjectCreate.open}
                  onSelectChat={handleSelectChat}
                  onOpenHistory={openHistory}
                  getChatLoading={getWorkerChatLoading}
                  chatsByWorker={workerChatsByKey}
                  workerActions={workerActions}
                  terminalStatuses={terminalAgentStatuses}
                />
              </>
            ) : (
              <>
                <Flex vertical gap={10} align="center">
                  <UiButton
                    size="sm"
                    iconOnly
                    variant="ghost"
                    className="ui-icon-hover-24"
                    onClick={() =>
                      dispatch({
                        type: "SET_LEFT_DRAWER_OPEN",
                        open: true,
                      })
                    }
                  >
                    <MaterialIcon name="dock_to_right" className="tw:text-[16px]" />
                  </UiButton>
                  <PinnedChatSection
                    collapsed
                    excludeAgentKeys={primaryAgentKeys}
                    onSelectChat={handleSelectChat}
                    getChatLoading={getWorkerChatLoading}
                    botActions={{
                      onStartPrimary: key => startNewConversationForWorker(key, { focusComposerOnComplete: true }),
                      onOpenHistory: openHistory, onClearPrimary: handleClearPrimary, onEditAgent: handleEditAgent,
                    }}
                  />
                  {state.primaryNavigation && <PrimaryChatNavigation collapsed
                    onSelectChat={handleSelectChat}
                    onStartPrimary={(key) => startNewConversationForWorker(key, { focusComposerOnComplete: true })}
                    onOpenHistory={openHistory}
                    onClearPrimary={handleClearPrimary}
                    onEditAgent={handleEditAgent}
                    getChatLoading={getWorkerChatLoading}
                  />}
                  <>
                  {filteredWorkerRows.filter(row => row.type === "agent" && !primaryAgentKeys.has(row.sourceId)).map((item) => {
                    const unreadCount =
                      workerUnreadCountByKey.get(item.key) || 0;
                    return (
                      <Popover
                        key={item.key}
                        trigger="hover"
                        placement="leftTop"
                        arrow={false}
                        classNames={{
                          root: "worker-popover",
                        }}
                        styles={{
                          body: {
                            padding: 0,
                            width: "var(--left-sidebar-width)",
                          },
                        }}
                        content={
                          <WorkerConversationPreviewList
                            row={item}
                            chats={workerChatsByKey.get(item.key) || []}
                            activeChatId={state.chatId}
                            icon={workerIconsByKey.get(item.key)}
                            showHeader
                            totalChatCount={workerTotalCountByKey.get(item.key)}
                            getWorkerChatLoading={getWorkerChatLoading}
                            onSelectChat={handleSelectChat}
                            onOpenHistory={(event) => { event.stopPropagation(); openHistory(item.type === "agent" ? item.sourceId : ""); }}
                            onStartNewConversation={
                              handleStartNewConversationForWorker
                            }
                            onMarkAllRead={handleMarkWorkerAllRead}
                            {...workerActions}
                          />
                        }
                      >
                        <Button
                          type="text"
                          className={`${WORKER_COLLAPSED_ICON_BASE_CLASS} ${
                            item.key === state.workerSelectionKey
                              ? WORKER_COLLAPSED_ICON_STATE_CLASS.active
                              : WORKER_COLLAPSED_ICON_STATE_CLASS.idle
                          }`}
                          data-agent-identity=""
                          data-agent-pointer-idle=""
                          aria-label={item.displayName}
                          onClick={() => handleSelectCollapsedWorker(item.key)}
                        >
                          <AgentIcon
                            icon={workerIconsByKey.get(item.key)}
                            type={item.type}
                            props={{
                              icon: {
                                className: "worker-panel-icon",
                                width: 26,
                                height: 26,
                              },
                              avatar: {
                                className: "worker-panel-icon",
                                size: 26,
                              },
                            }}
                          />
                          <Badge
                            dot={unreadCount > 0}
                            offset={[5, 9]}
                            className={[libraryPresentation.badge, WORKER_COLLAPSED_NAME_BADGE_CLASS].filter(Boolean).join(" ")}
                          >
                            <span className={WORKER_COLLAPSED_NAME_CLASS}>
                              {item.displayName}
                            </span>
                          </Badge>
                        </Button>
                      </Popover>
                    );
                  })}
                  </>
                </Flex>
                {filteredWorkerRows.length === 0 && (
                  <div className={presentationClasses("status-line")}>{t("leftSidebar.noWorkers")}</div>
                )}
              </>
            )}
          </Spin>
        </div>
        {settingsMenuEnabled ? (
          mobile ? (
            <>
              {settingsTrigger}
              <BottomSheet
                open={settingsMenuOpen}
                onClose={() => setSettingsMenuOpen(false)}
                ariaLabel={t("leftSidebar.settings")}
                getContainer=".layout-mobile"
                rootClassName="worker-settings-sheet"
              >
                {renderSettingsMenu(() => setSettingsMenuOpen(false))}
              </BottomSheet>
            </>
          ) : (
            <Popover
              open={settingsMenuOpen}
              trigger={expanded ? "click" : "hover"}
              placement="top"
              arrow={false}
              classNames={{
                root: "sidebar-settings-popover",
              }}
              onOpenChange={setSettingsMenuOpen}
              content={renderSettingsMenu(() => setSettingsMenuOpen(false))}
            >
              {settingsTrigger}
            </Popover>
          )
        ) : null}
      </aside>

      <SidebarHistorySection
        open={historyOpen}
        initialAgentKey={historyAgentKey}
        onClose={handleCloseHistory}
        onSelectChat={handleSelectChat}
      />

      <CopyInfoModal
        open={Boolean(agentCopyTarget)}
        title={t("agentCopy.title")}
        groups={agentCopyTarget
          ? buildAgentCopyInfoGroups({
              summary: agentCopyTarget,
              detail: agentCopyDetail,
              t,
            })
          : []}
        rawData={agentCopyDetail}
        rawReady={Boolean(agentCopyDetail)}
        loading={agentCopyLoading}
        error={agentCopyError}
        onRetry={agentCopyTarget
          ? () => loadAgentCopyDetail(agentCopyTarget)
          : undefined}
        onClose={handleCloseAgentCopy}
      />

      <AgentProjectCreateDialog runtime={agentProjectCreate} />
    </SidebarTouchContext.Provider>
  );
};
