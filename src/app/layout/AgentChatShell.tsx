import { ConversationFileDropProvider, useConversationFileDropTarget } from "@/shared/ui/ConversationFileDrop";
import { referencesForNewChat } from "@/features/timeline/lib/queryResend";
import { bindCssModuleClasses } from "@/shared/utils/cssModuleClasses";
import appPresentation from "@/app/layout/ShellPresentation.module.css";
import { ConversationSurfaceProvider } from "@/features/conversation/components/ConversationSurfaceProvider";
import { TimelineTextSearchProvider } from "@/features/timeline/components/TimelineTextSearchProvider";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useAppMessage } from "@/shared/ui/useAppMessage";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  useAppDispatch,
  useAppState,
} from "@/app/state/AppContext";
import type { Agent } from "@/features/agents/lib/agentState";
import { GroupChatProvider, refreshGroups } from "@/features/chats/components/GroupChats";
import { useGroupWorkspace } from "@/features/chats/components/GroupChatContext";
import { useMainChat } from "@/features/chats/hooks/useMainChat";
import { usePushSignal } from "@/features/transport/hooks/useRefreshSignals";
import { TopNav } from "@/app/layout/TopNav";
import { BottomDock } from "@/app/layout/BottomDock";
import { ConnectedConversationStage } from "@/features/timeline/components/ConnectedConversationStage";
import { ShellOverlays } from "@/app/layout/ShellOverlays";
import { SettingsOverlayProvider } from "@/features/settings/components/SettingsOverlayProvider";
import { MemoryOverlayProvider } from "@/features/memory/components/MemoryOverlayProvider";
import { CommandOverlayProvider } from "@/features/command-center/components/CommandOverlayProvider";
import { GlobalSearchOverlayProvider } from "@/features/search/components/GlobalSearchOverlayProvider";
import { useAppRuntimes } from "@/app/layout/hooks/useAppRuntimes";
import { useDeriveChatAction } from "@/features/conversation/hooks/useDeriveChatAction";
import { useRunFeedbackAction } from "@/features/conversation/hooks/useRunFeedbackAction";
import { getAgent } from "@/shared/data";
import { isDesktopAppMode } from "@/shared/utils/routing";
import { ApiError } from "@/shared/data/api/http";
import { useI18n } from "@/shared/i18n";
import { buildSurfaceRoute, readSurfacePresentationContext } from "@/features/surfaces/lib/surfaceRoutes";
import {
  canPrepareDesktopNewChat,
  prepareDesktopNewChat,
} from "@/shared/data/desktop/desktopNewChat";
import { initializeDesktopWorkspaceArrowKeys } from "@/shared/data/desktop/desktopWorkspaceArrowKeys";
import { DESKTOP_COMPOSER_PARAMS } from "@/shared/contracts/generated/agentWebclientBridge";
import { readSharedConversationContext } from "@/shared/data/desktop/sharedConversation";
import { DESKTOP_LIVE_SURFACE_ACTIVE_EVENT } from "@/shared/data/desktop/desktopSurfaceLifecycle";
import { sharedConversationReference } from "@/features/selection/lib/sharedConversationReference";
import { readReferenceUrl } from "@/shared/contracts/references";
const presentationClasses = bindCssModuleClasses({ ...appPresentation });


export function parseNewChatTimestamp(rawValue: unknown): string {
  const timestamp = String(rawValue || "").trim();
  return /^[1-9]\d{12}$/.test(timestamp) ? timestamp : "";
}

export type ComposerPrefillPayload = {
  draft: string;
  skillId?: string;
  url?: string;
  share?: boolean;
};

export function parseComposerPrefillPayload(
  searchParams: URLSearchParams,
  desktopLink = false,
): ComposerPrefillPayload | null {
  if (searchParams.getAll("composerDraft").length !== 1) return null;
  const rawDraft = String(searchParams.get("composerDraft") || "");
  if (searchParams.has("composerShare")) {
    return desktopLink && searchParams.getAll("composerShare").length === 1 && searchParams.get("composerShare") &&
      !rawDraft && !searchParams.has("composerUrl") && !searchParams.has("composerSkill")
      ? { draft: "", share: true } : null;
  }
  const draft = rawDraft.trim();
  const skillId = String(searchParams.get("composerSkill") || "").trim();
  const url = readReferenceUrl(searchParams.get("composerUrl"));
  if (
    (rawDraft !== "" && !draft) ||
    draft.length > 2048 ||
    searchParams.getAll("composerSkill").length > 1 ||
    searchParams.getAll("composerUrl").length > 1 ||
    (searchParams.has("composerUrl") && (!url || (!desktopLink && searchParams.has("composerSkill")))) ||
    (searchParams.has("composerSkill") &&
      ((!draft && !desktopLink) || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?:\/[a-z][a-z0-9]*(?:-[a-z0-9]+)*)?$/u.test(skillId)))
  ) {
    return null;
  }
  return { draft, ...(skillId ? { skillId } : {}), ...(url ? { url } : {}) };
}

let lastCreatedNewChatTimestamp = 0;

export function createNewChatTimestamp(now = Date.now()): string {
  const candidate = Math.max(Math.floor(now), lastCreatedNewChatTimestamp + 1);
  const timestamp = String(candidate);
  if (!/^[1-9]\d{12}$/.test(timestamp)) {
    return "";
  }
  lastCreatedNewChatTimestamp = candidate;
  return timestamp;
}

export function createNewChatRouteKey(
  agentKey: string,
  newChatTimestamp: string,
): string {
  return `${agentKey}\u0000${newChatTimestamp}`;
}

export function claimNewChatAgentRefresh(
  refreshedRouteKeys: Set<string>,
  agentKey: string,
  newChatTimestamp: string,
): boolean {
  const normalizedAgentKey = String(agentKey || "").trim();
  const normalizedNewChatTimestamp = parseNewChatTimestamp(newChatTimestamp);
  if (!normalizedAgentKey || !normalizedNewChatTimestamp) {
    return false;
  }

  const routeKey = createNewChatRouteKey(
    normalizedAgentKey,
    normalizedNewChatTimestamp,
  );
  if (refreshedRouteKeys.has(routeKey)) {
    return false;
  }

  refreshedRouteKeys.add(routeKey);
  return true;
}

export function createChatRouteKey(agentKey: string, chatId: string): string {
  const normalizedAgentKey = String(agentKey || "").trim();
  const normalizedChatId = String(chatId || "").trim();
  return normalizedAgentKey && normalizedChatId
    ? `${normalizedAgentKey}\u0000${normalizedChatId}`
    : "";
}

/** Consume the one-shot marker created by a `newChat` live-session promotion. */
export function consumeLiveSessionPromotion(
  promotions: Set<string>,
  agentKey: string,
  chatId: string,
): boolean {
  const routeKey = createChatRouteKey(agentKey, chatId);
  return Boolean(routeKey && promotions.delete(routeKey));
}

export function createResolvedNewChatRoute(
  agentKey: string,
  searchParams: URLSearchParams,
  chatId: string,
): string {
  const normalizedAgentKey = String(agentKey || "").trim();
  const normalizedChatId = String(chatId || "").trim();
  if (!normalizedAgentKey || !normalizedChatId) {
    return "";
  }

  return buildSurfaceRoute(
    { kind: "agent", agentKey: normalizedAgentKey, chatId: normalizedChatId },
    readSurfacePresentationContext(searchParams.toString()),
  );
}

type NewChatCreatedEventDetail = {
  chatId?: unknown;
  agentKey?: unknown;
};

export type PendingNewChatResend = {
  references?: unknown[];
  agentKey: string;
  sourceChatId: string;
  newChat: string;
  message: string;
  routePrepared: boolean;
  sent: boolean;
  failed: boolean;
};

export function resolveNewChatResendRouteAction(
  pending: Readonly<PendingNewChatResend> | null,
  agentKey: string,
  newChat: string,
  initialized: boolean,
) {
  const matches = Boolean(
    pending &&
    pending.agentKey === agentKey &&
    pending.newChat === newChat,
  );
  return {
    matches,
    waitForPreparation: Boolean(
      matches && (!pending?.routePrepared || pending.failed),
    ),
    shouldInitialize: !initialized,
    shouldSend: Boolean(matches && pending?.routePrepared && !pending.sent),
  };
}

export function createExplicitNewChatRoute(
  agentKey: string,
  searchParams: URLSearchParams,
  newChat: string,
): string {
  const normalizedAgentKey = String(agentKey || "").trim();
  const normalizedNewChat = parseNewChatTimestamp(newChat);
  if (!normalizedAgentKey || !normalizedNewChat) {
    return "";
  }
  const baseRoute = buildSurfaceRoute(
    { kind: "agent", agentKey: normalizedAgentKey },
    readSurfacePresentationContext(searchParams.toString()),
  );
  const url = new URL(baseRoute, "http://agent-webclient.local");
  url.searchParams.set("newChat", normalizedNewChat);
  return `${url.pathname}${url.search}`;
}

export function isAgentRouteAuthenticationError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

const NEW_CHAT_CREATED_EVENT = "agent:new-chat-created";

const AGENT_ROUTE_LOADING_PAGE_CLASS =
  "agent-route-loading-page tw:grid tw:min-h-screen tw:place-items-center tw:bg-[var(--shell-page-bg)] tw:p-6 tw:text-ink-1";
const AGENT_ROUTE_LOADING_CARD_CLASS =
  "agent-route-loading-card tw:inline-flex tw:min-w-[min(320px,100%)] tw:items-center tw:gap-3.5 tw:px-5 tw:py-[18px]";
const AGENT_ROUTE_LOADING_SPINNER_CLASS =
  "agent-route-loading-spinner tw:h-7 tw:w-7 tw:animate-ui-spin tw:rounded-full tw:border-[3px] tw:[border-color:color-mix(in_srgb,var(--accent)_22%,transparent)] tw:[border-top-color:var(--accent)]";
const AGENT_ROUTE_LOADING_COPY_CLASS =
  "agent-route-loading-copy tw:flex tw:min-w-0 tw:flex-col tw:gap-1 tw:[&_span]:overflow-hidden tw:[&_span]:text-ellipsis tw:[&_span]:whitespace-nowrap tw:[&_span]:text-xs tw:[&_span]:text-ink-muted tw:[&_strong]:text-sm tw:[&_strong]:font-bold";
const AGENT_ROUTE_SHELL_BASE_CLASS =
  presentationClasses("app-shell layout-desktop-fixed layout-agent-route tw:relative tw:grid tw:h-screen tw:overflow-hidden tw:bg-[var(--shell-page-bg)] tw:grid-cols-[0_minmax(0,1fr)] tw:grid-rows-[auto_minmax(0,1fr)_auto] tw:[&_.bottom-dock]:col-start-2 tw:[&_.bottom-dock]:row-start-3 tw:[&_.conversation-stage]:col-start-2 tw:[&_.conversation-stage]:row-start-2 tw:[&_.drawer-close]:hidden tw:[&_.left-sidebar]:hidden");
const AGENT_ROUTE_ROW_CLASS_BY_STATE = {
  default: "tw:grid-rows-[auto_minmax(0,1fr)_auto]",
  empty: "timeline-empty-layout tw:grid-rows-[auto_minmax(0,2fr)_minmax(0,3fr)_auto]",
} as const;

const AgentRouteLoadingPage: React.FC<React.PropsWithChildren<{ title: string }>> = ({ title, children }) => (
  <main className={AGENT_ROUTE_LOADING_PAGE_CLASS} aria-busy="true">
    <div className={AGENT_ROUTE_LOADING_CARD_CLASS}>
      <div className={AGENT_ROUTE_LOADING_SPINNER_CLASS} aria-hidden="true" />
      <div className={AGENT_ROUTE_LOADING_COPY_CLASS}><strong>{title}</strong>{children}</div>
    </div>
  </main>
);

function DesktopNewChatSkeleton({ label }: { label: string }) {
  return (
    <main className={`${AGENT_ROUTE_SHELL_BASE_CLASS} ${AGENT_ROUTE_ROW_CLASS_BY_STATE.empty}`}
      aria-busy="true" aria-label={label}>
      <div className="tw:col-start-2 tw:row-start-1 tw:h-9" aria-hidden="true" />
      <div className="conversation-stage tw:flex tw:items-end tw:justify-center tw:pb-[26px]" aria-hidden="true">
        <div className="tw:h-7 tw:w-48 tw:rounded-lg tw:bg-[var(--line-soft)]" />
      </div>
      <div className={presentationClasses("bottom-dock")} aria-hidden="true">
        <div className={presentationClasses("bottom-dock-inner composer-pill tw:h-36 tw:rounded-[var(--control-radius-lg)] tw:border tw:border-border")} />
      </div>
    </main>
  );
}

const AGENT_ROUTE_ERROR_CARD_CLASS =
  "tw:inline-flex tw:min-w-[min(360px,100%)] tw:flex-col tw:items-center tw:gap-4 tw:px-6 tw:py-6";
const AGENT_ROUTE_ERROR_ICON_CLASS =
  "tw:flex tw:h-12 tw:w-12 tw:items-center tw:justify-center tw:rounded-full tw:bg-[color-mix(in_srgb,var(--ink-danger)_12%,transparent)] tw:text-[var(--ink-danger)] tw:text-2xl";
const AGENT_ROUTE_ERROR_COPY_CLASS =
  "tw:flex tw:flex-col tw:items-center tw:gap-1.5 tw:text-center";
const AGENT_ROUTE_ERROR_RETRY_BUTTON_CLASS =
  "tw:inline-flex tw:cursor-pointer tw:items-center tw:gap-2 tw:rounded-lg tw:border tw:border-[color-mix(in_srgb,var(--accent)_30%,transparent)] tw:bg-[color-mix(in_srgb,var(--accent)_8%,transparent)] tw:px-4 tw:py-2 tw:text-sm tw:font-medium tw:transition-colors tw:hover:bg-[color-mix(in_srgb,var(--accent)_14%,transparent)]";

const AgentRouteErrorPage: React.FC<{
  message: string;
  description: string;
  retryLabel: string;
  onRetry: () => void;
  children?: React.ReactNode;
}> = ({ message, description, retryLabel, onRetry, children }) => (
  <main className={AGENT_ROUTE_LOADING_PAGE_CLASS}>
    <div className={AGENT_ROUTE_ERROR_CARD_CLASS}>
      <div className={AGENT_ROUTE_ERROR_ICON_CLASS} aria-hidden="true">
        !
      </div>
      <div className={AGENT_ROUTE_ERROR_COPY_CLASS}>
        <strong className="tw:text-sm tw:text-ink-1">
          {message}
        </strong>
        <span className="tw:text-xs tw:text-ink-muted">
          {description}
        </span>
      </div>
      <button
        type="button"
        className={AGENT_ROUTE_ERROR_RETRY_BUTTON_CLASS}
        onClick={onRetry}
      >
        <svg
          className="tw:h-4 tw:w-4"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
          />
        </svg>
        {retryLabel}
      </button>
      {children}
    </div>
  </main>
);

// Desktop supplies the sidebar. Group targets never start the personal Chat runtime.
export function GroupChatShell() {
  const [params] = useSearchParams();
  const userId = params.get("groupUser") ?? "";
  const roomId = params.get("roomId") ?? "";
  return <GroupChatProvider targetRoom={{ userId, roomId }}>
    <TimelineTextSearchProvider enabled={false}>
      <ConversationFileDropProvider><EmbeddedGroup /></ConversationFileDropProvider>
    </TimelineTextSearchProvider>
  </GroupChatProvider>;
}

function EmbeddedGroup() {
  const { t } = useI18n();
  const workspace = useGroupWorkspace();
  const mainChat = useMainChat();
  const deriveChatAction = useDeriveChatAction();
  const onFeedback = useRunFeedbackAction();
  usePushSignal("group.changed", refreshGroups);
  usePushSignal("group.reply_failed", frame => {
    window.dispatchEvent(new CustomEvent("agent:group-reply-failed", { detail: frame.data }));
  });
  if (!mainChat.group) {
    if (workspace?.loaded || workspace?.failed || workspace?.user === "") {
      return <main className={AGENT_ROUTE_LOADING_PAGE_CLASS} role="status">{t("groupChats.failure")}</main>;
    }
    return <AgentRouteLoadingPage title={t("agentRoute.loading.chat")} />;
  }
  return <div className={AGENT_ROUTE_SHELL_BASE_CLASS} id="app" data-main-chat-mode="work">
    <TopNav surface="agent" mainChat={mainChat} />
    <ConnectedConversationStage surfaceMode="agent" mainChat={mainChat} deriveChatAction={deriveChatAction} onFeedback={onFeedback} />
    <BottomDock mainChat={mainChat} />
  </div>;
}

export const AgentChatShell: React.FC = () => {
  const [params] = useSearchParams();
  return <ConversationSurfaceProvider expectedChatId={params.get("chatId") || undefined}>
    <TimelineTextSearchProvider>
      <ConversationFileDropProvider><AgentChatShellContent /></ConversationFileDropProvider>
    </TimelineTextSearchProvider>
  </ConversationSurfaceProvider>;
};

const AgentChatShellContent: React.FC = () => {
  const state = useAppState();
  // This shell has no conversation column, so the whole app shell is the drop
  // surface the composer hint covers and the receiver tolerates drops on.
  const fileDrop = useConversationFileDropTarget();
  const deriveChatAction = useDeriveChatAction();
  const onFeedback = useRunFeedbackAction();
  const dispatch = useAppDispatch();
  const { t } = useI18n();
  const message = useAppMessage();
  const navigate = useNavigate();
  const params = useParams<{ agentKey?: string }>();
  const [searchParams] = useSearchParams();
  const stateRef = useRef(state);
  const lastInitializedAgentKeyRef = useRef("");
  const refreshedNewChatAgentRouteKeysRef = useRef<Set<string>>(new Set());
  const promotedLiveChatRouteKeysRef = useRef<Set<string>>(new Set());
  const pendingNewChatResendRef = useRef<PendingNewChatResend | null>(null);
  const routeAgentHydrationFailedRef = useRef<Set<string>>(new Set());
  const routeAgentHydrationRequestRef = useRef(0);
  const routeAgentLoadingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [routeAgentLoadError, setRouteAgentLoadError] = useState<string | null>(null);
  const [routeAgentLoadErrorDescription, setRouteAgentLoadErrorDescription] = useState("");
  const [hydrationRetryCount, setHydrationRetryCount] = useState(0);
  const [pendingNewChatResendVersion, setPendingNewChatResendVersion] =
    useState(0);

  useEffect(() => initializeDesktopWorkspaceArrowKeys(), []);
  const agentKey = useMemo(
    () => String(params.agentKey || "").trim(),
    [params.agentKey],
  );
  const routeWorkerKey = useMemo(
    () => (agentKey ? `agent:${agentKey}` : ""),
    [agentKey],
  );
  const chatId = useMemo(
    () => String(searchParams.get("chatId") || "").trim(),
    [searchParams],
  );
  const routeNewChatTimestamp = useMemo(
    () => parseNewChatTimestamp(searchParams.get("newChat")),
    [searchParams],
  );
  const desktopNewChat = !chatId && Boolean(routeNewChatTimestamp) && isDesktopAppMode();
  const trustedDesktopPrefill = desktopNewChat && searchParams.getAll("newChat").length === 1;
  const desktopLink = trustedDesktopPrefill &&
    searchParams.getAll("composerDesktopLink").length === 1 && searchParams.get("composerDesktopLink") === "true";
  const composerPrefillPayload = useMemo(() => {
    if ((searchParams.has("composerUrl") && !trustedDesktopPrefill) ||
        (searchParams.has("composerDesktopLink") && !desktopLink)) return null;
    return parseComposerPrefillPayload(searchParams, desktopLink);
  }, [desktopLink, trustedDesktopPrefill, searchParams]);
  const routeAgent = useMemo(
    () =>
      state.currentAgent?.key === agentKey ? state.currentAgent : undefined,
    [agentKey, state.currentAgent],
  );
  const routeAgentHydrated = !agentKey || Boolean(routeAgent);
  const routeAgentNeedsHydration = Boolean(agentKey) && !routeAgent && !routeAgentHydrationFailedRef.current.has(agentKey);
  const routeAgentReady =
    routeAgentHydrated &&
    (!agentKey || state.workerSelectionKey === routeWorkerKey);
  const shareKey = composerPrefillPayload?.share ? createNewChatRouteKey(agentKey, routeNewChatTimestamp) : "";
  const [loadedShare, setLoadedShare] = useState<{
    key: string; result: ReturnType<typeof sharedConversationReference> | string | null;
  }>();
  const shared = loadedShare?.key === shareKey ? loadedShare.result : undefined;
  useEffect(() => {
    if (!shareKey) { if (loadedShare) setLoadedShare(undefined); return; }
    if (!routeAgentReady || shared !== undefined) return;
    let cancelled = false;
    const onActive = (event: Event) => {
      if ((event as CustomEvent).detail?.active !== false) return;
      cancelled = true;
      setLoadedShare({ key: shareKey, result: "interrupted" });
    };
    window.addEventListener(DESKTOP_LIVE_SURFACE_ACTIVE_EVENT, onActive);
    void Promise.resolve().then(async () => {
      if (cancelled) return;
      try {
        const context = await readSharedConversationContext();
        if (cancelled) return;
        const result = "error" in context
          ? (typeof context.error === "string" ? context.error : "failed")
          : sharedConversationReference(context, t);
        setLoadedShare({ key: shareKey, result });
      } catch {
        if (!cancelled) setLoadedShare({ key: shareKey, result: "failed" });
      }
    });
    return () => {
      cancelled = true;
      window.removeEventListener(DESKTOP_LIVE_SURFACE_ACTIVE_EVENT, onActive);
    };
  }, [shareKey, routeAgentReady, shared, t]);

  const { loadAgents, startNewConversation } = useAppRuntimes({
    initialWorkerRefreshEnabled: false,
    targetChatId: chatId,
    routeReady: Boolean(chatId) || routeAgentHydrated,
  });

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    if (
      chatId ||
      !claimNewChatAgentRefresh(
        refreshedNewChatAgentRouteKeysRef.current,
        agentKey,
        routeNewChatTimestamp,
      )
    ) {
      return;
    }

    void loadAgents().catch(() => undefined);
  }, [agentKey, chatId, loadAgents, routeNewChatTimestamp]);

  useEffect(() => {
    return () => {
      pendingNewChatResendRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.addEventListener !== "function"
    ) {
      return;
    }

    const handleSelectWorker = (event: Event) => {
      const detail = ((event as CustomEvent).detail || {}) as {
        agentKey?: unknown;
        workerKey?: unknown;
      };
      const explicitAgentKey = String(detail.agentKey || "").trim();
      const workerKey = String(detail.workerKey || "").trim();
      const nextAgentKey =
        explicitAgentKey ||
        (workerKey.startsWith("agent:")
          ? workerKey.slice("agent:".length).trim()
          : "");
      if (!nextAgentKey || nextAgentKey === agentKey) {
        return;
      }

      navigate(buildSurfaceRoute(
        { kind: "agent", agentKey: nextAgentKey },
        readSurfacePresentationContext(searchParams.toString()),
      ));
    };

    window.addEventListener("agent:select-worker", handleSelectWorker);
    return () => {
      window.removeEventListener("agent:select-worker", handleSelectWorker);
    };
  }, [agentKey, navigate, searchParams]);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.addEventListener !== "function"
    ) {
      return;
    }

    const handleStartNewConversation = (event: Event) => {
      const detail = ((event as CustomEvent).detail || {}) as {
        agentKey?: unknown;
      };
      const resolvedAgentKey = String(detail.agentKey || agentKey || "").trim();
      if (!resolvedAgentKey || (!chatId && resolvedAgentKey === agentKey)) {
        return;
      }

      navigate(buildSurfaceRoute(
        { kind: "agent", agentKey: resolvedAgentKey },
        readSurfacePresentationContext(searchParams.toString()),
      ));
    };

    window.addEventListener(
      "agent:start-new-conversation",
      handleStartNewConversation,
    );
    return () => {
      window.removeEventListener(
        "agent:start-new-conversation",
        handleStartNewConversation,
      );
    };
  }, [agentKey, chatId, navigate, searchParams]);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.addEventListener !== "function"
    ) {
      return;
    }

    // This route owns the visible Chat: opening another Chat must change the
    // route (Desktop follows it to move its navigation and owner), otherwise
    // the route load switches straight back. Events without an Agent stay local.
    const handleLoadChat = (event: Event) => {
      const detail = ((event as CustomEvent).detail || {}) as {
        chatId?: unknown;
        agentKey?: unknown;
      };
      const targetChatId = String(detail.chatId || "").trim();
      const targetAgentKey = String(detail.agentKey || "").trim();
      if (
        !targetChatId ||
        !targetAgentKey ||
        (targetAgentKey === agentKey && targetChatId === chatId)
      ) {
        return;
      }

      navigate(buildSurfaceRoute(
        { kind: "agent", agentKey: targetAgentKey, chatId: targetChatId },
        readSurfacePresentationContext(searchParams.toString()),
      ));
    };

    window.addEventListener("agent:load-chat", handleLoadChat);
    return () => {
      window.removeEventListener("agent:load-chat", handleLoadChat);
    };
  }, [agentKey, chatId, navigate, searchParams]);

  const handleResendInNewChat = useCallback((text: string, snapshot?: import("@/features/timeline/lib/queryResend").QueryResendSnapshot) => {
    const resendMessage = String(text || "").trim();
    const sourceChatId = String(chatId || "").trim();
    if (
      !resendMessage ||
      !agentKey ||
      !sourceChatId ||
      pendingNewChatResendRef.current
    ) {
      return;
    }
    const newChat = createNewChatTimestamp();
    const targetRoute = createExplicitNewChatRoute(
      agentKey,
      searchParams,
      newChat,
    );
    if (!newChat || !targetRoute) {
      message.error(t("timeline.query.resendInNewChatFailed"));
      return;
    }

    let references: unknown[];
    try { references = referencesForNewChat(snapshot?.references || [], sourceChatId, agentKey); }
    catch { message.error(t("timeline.query.resendInNewChatFailed")); return; }
    const pending: PendingNewChatResend = {
      agentKey,
      sourceChatId,
      newChat,
      message: resendMessage,
      references,
      routePrepared: false,
      sent: false,
      failed: false,
    };
    pendingNewChatResendRef.current = pending;
    setPendingNewChatResendVersion((version) => version + 1);

    if (!canPrepareDesktopNewChat()) {
      pending.routePrepared = true;
      setPendingNewChatResendVersion((version) => version + 1);
      navigate(targetRoute);
      return;
    }

    void prepareDesktopNewChat({
      agentKey,
      sourceChatId,
      newChat,
    }).then(() => {
      if (pendingNewChatResendRef.current !== pending) {
        return;
      }
      pending.routePrepared = true;
      setPendingNewChatResendVersion((version) => version + 1);
    }).catch((error) => {
      if (pendingNewChatResendRef.current !== pending) {
        return;
      }
      pending.failed = true;
      setPendingNewChatResendVersion((version) => version + 1);
      dispatch({
        type: "APPEND_DEBUG",
        line: `[resend new chat error] ${(error as Error).message}`,
      });
      message.error(t("timeline.query.resendInNewChatFailed"));
    });
  }, [agentKey, chatId, dispatch, message, navigate, searchParams, t]);

  useEffect(() => {
    const pending = pendingNewChatResendRef.current;
    if (!pending) return;
    const remainsOnSource =
      agentKey === pending.agentKey &&
      chatId === pending.sourceChatId &&
      !routeNewChatTimestamp;
    const remainsOnTarget =
      agentKey === pending.agentKey &&
      !chatId &&
      routeNewChatTimestamp === pending.newChat;
    if (remainsOnSource && pending.failed) {
      pendingNewChatResendRef.current = null;
      setPendingNewChatResendVersion((version) => version + 1);
      return;
    }
    if (!remainsOnSource && !remainsOnTarget) {
      pendingNewChatResendRef.current = null;
      setPendingNewChatResendVersion((version) => version + 1);
    }
  }, [agentKey, chatId, routeNewChatTimestamp]);

  useEffect(() => {
    if (
      !agentKey ||
      chatId ||
      typeof window === "undefined" ||
      typeof window.addEventListener !== "function"
    ) {
      return;
    }

    let handled = false;
    const handleNewChatCreated = (event: Event) => {
      if (handled) {
        return;
      }

      const detail = ((event as CustomEvent).detail || {}) as NewChatCreatedEventDetail;
      const chatId = String(detail.chatId || "").trim();
      const resolvedAgentKey = String(detail.agentKey || agentKey).trim();
      const route = createResolvedNewChatRoute(
        resolvedAgentKey,
        searchParams,
        chatId,
      );
      if (!route) {
        return;
      }

      handled = true;
      promotedLiveChatRouteKeysRef.current.add(
        createChatRouteKey(resolvedAgentKey, chatId),
      );
      navigate(route, { replace: true });
    };

    window.addEventListener(NEW_CHAT_CREATED_EVENT, handleNewChatCreated);
    return () => {
      window.removeEventListener(NEW_CHAT_CREATED_EVENT, handleNewChatCreated);
    };
  }, [agentKey, chatId, navigate, routeNewChatTimestamp, searchParams]);

  const handleRetryRouteAgent = useCallback(() => {
    routeAgentHydrationFailedRef.current.delete(agentKey);
    setRouteAgentLoadError(null);
    setRouteAgentLoadErrorDescription("");
    setHydrationRetryCount((c) => c + 1);
  }, [agentKey]);

  useEffect(() => {
    if (!agentKey) {
      return;
    }

    if (chatId || !routeAgentNeedsHydration) {
      return;
    }

    const requestId = routeAgentHydrationRequestRef.current + 1;
    routeAgentHydrationRequestRef.current = requestId;
    let cancelled = false;

    if (routeAgentLoadingTimeoutRef.current) {
      clearTimeout(routeAgentLoadingTimeoutRef.current);
      routeAgentLoadingTimeoutRef.current = null;
    }

    routeAgentLoadingTimeoutRef.current = setTimeout(() => {
      if (cancelled) return;
      setRouteAgentLoadError(t("agentRoute.error.loadFailed"));
      setRouteAgentLoadErrorDescription(t("agentRoute.error.networkHint"));
    }, 15_000);

    void getAgent(agentKey)
      .then((response) => {
        if (
          cancelled ||
          routeAgentHydrationRequestRef.current !== requestId
        ) {
          return;
        }

        if (routeAgentLoadingTimeoutRef.current) {
          clearTimeout(routeAgentLoadingTimeoutRef.current);
          routeAgentLoadingTimeoutRef.current = null;
        }
        setRouteAgentLoadError(null);
        setRouteAgentLoadErrorDescription("");

        const payload = (response.data || {}) as unknown as Partial<Agent>;
        const resolvedAgentKey =
          String(payload.key || agentKey).trim() || agentKey;
        const patch: Partial<Agent> & Pick<Agent, "key"> = {
          ...payload,
          key: resolvedAgentKey,
        };
        dispatch({ type: "SET_CURRENT_AGENT", agent: { ...patch, name: payload.name || resolvedAgentKey } as Agent });
      })
      .catch((error) => {
        if (
          cancelled ||
          routeAgentHydrationRequestRef.current !== requestId
        ) {
          return;
        }

        if (routeAgentLoadingTimeoutRef.current) {
          clearTimeout(routeAgentLoadingTimeoutRef.current);
          routeAgentLoadingTimeoutRef.current = null;
        }

        routeAgentHydrationFailedRef.current.add(agentKey);
        const unauthorized = isAgentRouteAuthenticationError(error);
        setRouteAgentLoadError(t(unauthorized
          ? "agentRoute.error.authenticationRequired"
          : "agentRoute.error.loadFailed"));
        setRouteAgentLoadErrorDescription(t(unauthorized
          ? "agentRoute.error.authenticationHint"
          : "agentRoute.error.networkHint"));
        dispatch({
          type: "APPEND_DEBUG",
          line: `[loadAgent error] ${(error as Error).message}`,
        });
      });

    return () => {
      cancelled = true;
      if (routeAgentLoadingTimeoutRef.current) {
        clearTimeout(routeAgentLoadingTimeoutRef.current);
        routeAgentLoadingTimeoutRef.current = null;
      }
    };
  }, [agentKey, chatId, dispatch, routeAgentNeedsHydration, hydrationRetryCount, t]);

  // The sidebar refresh can select another worker after the route details arrive.
  // Reconcile the selection without reinitializing the conversation or its draft.
  const shouldSelectRouteWorker = !desktopNewChat || !routeAgentReady;
  useEffect(() => {
    if (!chatId && agentKey && routeAgentHydrated && shouldSelectRouteWorker) {
      dispatch({ type: "SET_WORKER_SELECTION_KEY", workerKey: routeWorkerKey });
    }
  }, [agentKey, chatId, dispatch, routeAgentHydrated, routeWorkerKey, shouldSelectRouteWorker]);

  useEffect(() => {
    if (chatId) {
      lastInitializedAgentKeyRef.current = "";
      // The persisted Chat, not the route Agent, owns history identity.
      consumeLiveSessionPromotion(promotedLiveChatRouteKeysRef.current, agentKey, chatId);
      return;
    }
    if (!agentKey || !routeAgentHydrated) return;
    if (shareKey && (shared === undefined || typeof shared === "string")) return;

    dispatch({ type: "SET_WORKER_PRIORITY_KEY", workerKey: routeWorkerKey });
    dispatch({ type: "SET_PENDING_NEW_CHAT_AGENT_KEY", agentKey });

    if (!routeNewChatTimestamp) {
      lastInitializedAgentKeyRef.current = "";
      window.dispatchEvent(new CustomEvent("agent:focus-composer"));
      return;
    }

    const routeNewChatKey = createNewChatRouteKey(
      agentKey,
      routeNewChatTimestamp,
    );
    const pendingResend = pendingNewChatResendRef.current;
    const resendAction = resolveNewChatResendRouteAction(
      pendingResend,
      agentKey,
      routeNewChatTimestamp,
      lastInitializedAgentKeyRef.current === routeNewChatKey,
    );
    if (resendAction.waitForPreparation) {
      return;
    }
    const sendPreparedResend = () => {
      if (resendAction.shouldSend && pendingResend) {
        pendingResend.sent = true;
        window.dispatchEvent(
          new CustomEvent("agent:send-message", {
            detail: {
              message: pendingResend.message,
              references: [...(pendingResend.references || [])],
              agentKey: pendingResend.agentKey,
            },
          }),
        );
        pendingNewChatResendRef.current = null;
        setPendingNewChatResendVersion((version) => version + 1);
      }
    };
    if (!resendAction.shouldInitialize) {
      sendPreparedResend();
      return;
    }
    lastInitializedAgentKeyRef.current = routeNewChatKey;
    const startDetail = {
      agentKey,
      preserveWorkerContext: true,
      focusComposerOnComplete: !resendAction.matches,
      ...(composerPrefillPayload && shared !== null
        ? {
            composerDraft: composerPrefillPayload.draft,
            ...(desktopLink ? { literalComposerDraft: true } : {}),
            references: [
              ...(shared ? [shared] : []),
              ...(composerPrefillPayload.url ? [{ type: "url", url: composerPrefillPayload.url }] : []),
              ...(composerPrefillPayload.skillId ? [{ id: composerPrefillPayload.skillId, type: "skill" }] : []),
            ],
          }
        : {}),
    };
    if (composerPrefillPayload) {
      startNewConversation(startDetail);
      const nextSearchParams = new URLSearchParams(searchParams);
      for (const key of DESKTOP_COMPOSER_PARAMS) nextSearchParams.delete(key);
      const nextRoute = createExplicitNewChatRoute(
        agentKey,
        nextSearchParams,
        routeNewChatTimestamp,
      );
      if (nextRoute) {
        navigate(nextRoute, { replace: true });
      }
    } else {
      window.dispatchEvent(new CustomEvent("agent:start-new-conversation", { detail: startDetail }));
    }
    sendPreparedResend();
  }, [
    shareKey,
    shared,
    agentKey,
    chatId,
    composerPrefillPayload,
    desktopLink,
    dispatch,
    navigate,
    routeAgentHydrated,
    routeNewChatTimestamp,
    routeWorkerKey,
    pendingNewChatResendVersion,
    searchParams,
    startNewConversation,
    t,
  ]);

  const isTimelineEmpty = useMemo(() => !state.chatId, [state.chatId]);

  if (!routeAgentReady && !chatId) {
    if (routeAgentLoadError) {
      return <AgentRouteErrorPage
        message={routeAgentLoadError}
        description={routeAgentLoadErrorDescription}
        retryLabel={t("agentRoute.error.retry")}
        onRetry={handleRetryRouteAgent}
      />;
    }
    const label = t("agentRoute.loading.agent");
    return desktopNewChat
      ? <DesktopNewChatSkeleton label={label} />
      : <AgentRouteLoadingPage title={label} />;
  }

  if (shareKey) {
    const skip = <button type="button" className="tw:cursor-pointer tw:text-sm tw:text-ink-muted tw:underline"
      onClick={() => setLoadedShare({ key: shareKey, result: null })}>{t("sharedConversation.skip")}</button>;
    return typeof shared === "string"
      ? <AgentRouteErrorPage message={t("sharedConversation.error")} description={t(`sharedConversation.${shared}`)}
          retryLabel={t("agentRoute.error.retry")} onRetry={() => setLoadedShare(undefined)}>{skip}</AgentRouteErrorPage>
      : <AgentRouteLoadingPage title={t("sharedConversation.loading")}>{skip}</AgentRouteLoadingPage>;
  }

  const rowClass = isTimelineEmpty
    ? AGENT_ROUTE_ROW_CLASS_BY_STATE.empty
    : AGENT_ROUTE_ROW_CLASS_BY_STATE.default;

  return (
    <MemoryOverlayProvider>
    <SettingsOverlayProvider>
      <CommandOverlayProvider>
        <GlobalSearchOverlayProvider>
        <div
          className={[
            AGENT_ROUTE_SHELL_BASE_CLASS,
            rowClass,
          ]
            .filter(Boolean)
            .join(" ")}
          data-agent-pointer-surface={!chatId ? "" : undefined}
          data-file-drop-surface=""
          {...fileDrop.handlers}
          id="app"
        >
          <TopNav surface="agent" />
          <ConnectedConversationStage
            surfaceMode="agent"
            deriveChatAction={deriveChatAction}
            onFeedback={onFeedback}
            expectedChatId={chatId || undefined}
            showEmptyState={!chatId}
            onResendInNewChat={handleResendInNewChat}
          />
          <BottomDock />
          <ShellOverlays />
        </div>
      </GlobalSearchOverlayProvider>
      </CommandOverlayProvider>
    </SettingsOverlayProvider>
    </MemoryOverlayProvider>
  );
};
