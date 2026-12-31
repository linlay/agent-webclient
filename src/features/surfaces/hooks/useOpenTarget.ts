import { useCallback, useRef } from "react";
import { useAppDispatch, useAppState } from "@/app/state/AppContext";
import { selectCurrentAgent } from "@/features/agents/lib/agentState";
import { resolveCurrentWorkerSummary } from "@/features/workers/lib/currentWorker";
import { useOptionalWorkPanelTransport } from "@/features/transport/components/RealtimeTransportProvider";
import { readSpaceDocumentPreviewBridge } from "@/features/transport/lib/desktopBridge";
import { isSpaceDocumentPreviewId } from "@/shared/contracts/references";
import { isPlatformBackendMode } from "@/shared/config/backendMode";
import { HOST_FILE_LINK_GLOBAL, type HostFileLinkBridge } from "@/shared/contracts/generated/agentWebclientBridge";
import { parseRemoteIdentity } from "@/shared/data/api/linkIdentity";
import { isDesktopAppMode } from "@/shared/utils/routing";
import { isFullClientPath } from "@/shared/utils/mobileRoutes";
import { useClientPageNavigation } from "@/shared/ui/ClientNavigationContext";
import { getViewerTargetKey } from "@/features/viewers/lib/viewerTarget";
import { parseLocalAbsolutePath } from "@/shared/data";
import { useI18n } from "@/shared/i18n";
import { useAppMessage } from "@/shared/ui/useAppMessage";
import { clean, usesAgentIdentity, toSurfaceRouteIntent, viewerTargetFromIntent, resolvePublishedArtifactIntent, resolveWorkspaceFileIntent, openDesktopWorkPanelTarget, buildStandaloneOpenTargetUrl, type OpenTargetIntent } from "../lib/openTarget";

export function useOpenTarget(): (intent: OpenTargetIntent) => boolean {
  const navigatePage = useClientPageNavigation();
  const navigationRef = useRef(navigatePage);
  navigationRef.current = navigatePage;
  const dispatch = useAppDispatch();
  const state = useAppState();
  const workPanel = useOptionalWorkPanelTransport();
  const message = useAppMessage();
  const { t } = useI18n();
  const feedbackRef = useRef({ message, t });
  feedbackRef.current = { message, t };
  const openTargetRef = useRef<(intent: OpenTargetIntent) => boolean>(() => false);
  // state 每次 reducer 更新都是新对象；通过 ref 读取最新值，
  // 让 openTarget 引用保持稳定，避免下游 useCallback/useMemo 链
  // 在无关状态变化（如 Composer 输入草稿）时整体失效并引发组件 remount。
  const stateRef = useRef(state);
  stateRef.current = state;

  const openTarget = useCallback((intent: OpenTargetIntent): boolean => {
    const state = stateRef.current;
    if (intent.version !== 1) return false;
    if (intent.kind === "space-document") {
      const bridge = readSpaceDocumentPreviewBridge();
      if (!bridge?.openSpaceDocument || !isSpaceDocumentPreviewId(intent.referenceId)) return false;
      const failed = () => {
        const { message, t } = feedbackRef.current;
        void message.error(t("composer.spaceDocument.openFailed"));
      };
      // Only the host may resolve a locator. Never navigate to it as a URL.
      try {
        void bridge.openSpaceDocument({ referenceId: intent.referenceId, title: intent.title })
          .then(result => { if (!result.ok) failed(); }, failed);
      } catch {
        failed();
      }
      return true;
    }
    const pathname = typeof window === "undefined" ? "/" : window.location.pathname;
    const desktopMode = isDesktopAppMode();
    const currentWorker = resolveCurrentWorkerSummary(state);
    const chatId = intent.kind === "file" ? clean(intent.chatLink?.chatId)
      : "chatId" in intent ? clean(intent.chatId) : "";
    const chat = chatId
      ? state.chats.find((item) => clean(item?.chatId) === chatId)
      : undefined;
    const explicitAgentKey = usesAgentIdentity(intent) ? clean(intent.agentKey) : "";
    const resolvedAgentKey = usesAgentIdentity(intent)
      ? clean(
        explicitAgentKey ||
        (chatId === state.chatId ? state.currentRunAgentKey : "") ||
        state.chatAgentById.get(chatId) ||
        chat?.agentKey ||
        chat?.firstAgentKey ||
        (currentWorker?.type === "agent" ? currentWorker.sourceId : ""),
      )
      : "";
    const normalizedIntent = resolvePublishedArtifactIntent(
      resolvedAgentKey && usesAgentIdentity(intent)
        ? { ...intent, agentKey: resolvedAgentKey } as OpenTargetIntent
        : intent,
      state.chatId, state.artifacts,
    );
    if (
      normalizedIntent.kind === "file" &&
      parseLocalAbsolutePath(normalizedIntent.path)?.kind === "local"
    ) {
      const { chatLink, ...file } = normalizedIntent;
      const openFile = async () => {
        if (chatLink && desktopMode && isPlatformBackendMode() && typeof window !== "undefined") {
          const agent = selectCurrentAgent(state, explicitAgentKey)
            ?? state.agents.find(item => item.key === explicitAgentKey);
          const localChat = chatId && explicitAgentKey && agent?.mode !== "TEAM" &&
            !parseRemoteIdentity(chatId) && !parseRemoteIdentity(explicitAgentKey);
          if (localChat && /^(?:\/(?!\/)|[a-z]:[\\/])/iu.test(chatLink.href)) {
            const bridge = (window as Window & { [HOST_FILE_LINK_GLOBAL]?: HostFileLinkBridge })[HOST_FILE_LINK_GLOBAL];
            // Desktop checks the original href while the click is still active.
            if (typeof bridge?.open === "function" && await bridge.open(chatLink.href, chatId, explicitAgentKey)) return;
          }
        }
        const resolved = await resolveWorkspaceFileIntent(file);
        openTargetRef.current(resolved);
      };
      void openFile().catch((error: unknown) => {
        const { message, t } = feedbackRef.current;
        void message.error(t("markdown.link.resolveFailed", {
          detail: error instanceof Error ? error.message : String(error),
        }));
      });
      return true;
    }

    if (!desktopMode && isFullClientPath(pathname)) {
      if (normalizedIntent.kind === "overview" || normalizedIntent.kind === "debug") {
        const tab = normalizedIntent.kind;
        if (normalizedIntent.toggle && state.rightSidebarOpen && state.rightSidebarOpenTab === tab) {
          dispatch({ type: "CLOSE_RIGHT_SIDEBAR" });
        } else {
          dispatch({ type: "OPEN_RIGHT_SIDEBAR", tab });
        }
        return true;
      }
      if (normalizedIntent.kind === "terminal" && currentWorker?.sourceId === normalizedIntent.agentKey) {
        dispatch({ type: "SET_TERMINAL_DOCK_OPEN", open: true });
        return true;
      }
      if (
        normalizedIntent.kind === "artifact" ||
        normalizedIntent.kind === "reference" ||
        normalizedIntent.kind === "resource" ||
        normalizedIntent.kind === "file"
      ) {
        if (!toSurfaceRouteIntent(normalizedIntent)) return false;
        const viewerTarget = viewerTargetFromIntent(normalizedIntent);
        if (!viewerTarget) return false;
        const viewerKey = getViewerTargetKey(viewerTarget);
        const isActive = state.rightSidebarOpen &&
          state.rightSidebarOpenTab === "viewer" &&
          state.activeViewerKey === viewerKey;
        if (normalizedIntent.toggle && isActive) {
          dispatch({ type: "CLOSE_RIGHT_SIDEBAR" });
        } else {
          dispatch({ type: "OPEN_RIGHT_SIDEBAR", tab: "viewer", viewerTarget });
        }
        return true;
      }
      if (normalizedIntent.kind === "planning" && normalizedIntent.nodeId) {
        dispatch({
          type: "OPEN_RIGHT_SIDEBAR",
          tab: "planningPreview",
          planningPreview: {
            nodeId: normalizedIntent.nodeId,
            label: normalizedIntent.label || normalizedIntent.planningId,
          },
        });
        return true;
      }
      if (normalizedIntent.kind === "source" && normalizedIntent.source) {
        dispatch({ type: "OPEN_RIGHT_SIDEBAR", tab: "sourceDetail", sourceDetail: normalizedIntent.source });
        return true;
      }
      if (normalizedIntent.kind === "web") {
        dispatch({
          type: "OPEN_RIGHT_SIDEBAR",
          tab: "web",
          webPreview: { url: normalizedIntent.url, title: normalizedIntent.title || normalizedIntent.url },
        });
        return true;
      }
      if (normalizedIntent.kind === "skill") {
        dispatch({
          type: "OPEN_RIGHT_SIDEBAR",
          tab: "skill",
          skillPreview: {
            id: normalizedIntent.id,
            label: normalizedIntent.label || normalizedIntent.id,
          },
        });
        return true;
      }
    }

    const currentSearch = typeof window === "undefined" ? "" : window.location.search;
    if (desktopMode && normalizedIntent.kind !== "history") {
      return openDesktopWorkPanelTarget({
        intent: normalizedIntent,
        workPanel,
        currentSearch,
        workspaceDir: currentWorker?.row.workspaceDir,
        onError: (line) => dispatch({ type: "APPEND_DEBUG", line }),
      });
    }
    const url = buildStandaloneOpenTargetUrl(normalizedIntent, currentSearch);
    if (url && navigationRef.current) { navigationRef.current(url); return true; }
    if (!url || typeof window === "undefined" || typeof window.open !== "function") return false;
    window.open(url, "_blank", "noopener,noreferrer");
    return true;
  }, [dispatch, workPanel]);
  openTargetRef.current = openTarget;
  return openTarget;
}
