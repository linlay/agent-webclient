import { getClientStorage } from "@/shared/utils/clientStorage";
import { isDesktopAppMode } from "@/shared/utils/routing";
import {
  RIGHT_SIDEBAR_MIN_WIDTH, RIGHT_SIDEBAR_COLLAPSED_MAIN_GAP,
  clampRightSidebarLayoutWidth, rightSidebarWidthFromDrag,
} from "@/features/viewers/lib/rightSidebarLayout";
import { ViewEmbed } from "@/features/timeline/components/ViewEmbed";
import sharedPresentation from "@/shared/ui/Presentation.module.css";
import React, { useMemo } from "react";
import { useAppDispatch, useAppState } from "@/app/state/AppContext";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { FileIcon } from "@/shared/components/file-icon";
import {
  Dropdown,
  Flex,
  Tabs,
  Tooltip,
  type TabsProps,
} from "antd";
import { ContentViewerPanel } from "@/features/viewers/components/ContentViewerPanel";
import { useOpenTarget } from "@/features/surfaces/hooks/useOpenTarget";
import {
  OnlineDocumentPreviewTab,
  OnlineDocumentPreviewTabContextMenu,
  type OnlineDocumentPreviewTabActions,
} from "@/features/viewers/components/OnlineDocumentPreviewTab";
import { ViewerTabContextMenu } from "@/features/viewers/components/ViewerTabContextMenu";
import { DebugTab } from "@/features/debug/components/DebugTab";
import { OverviewTab } from "@/features/overview/components/OverviewTab";
import { SourceDetailTab } from "@/features/source/components/SourceDetailTab";
import { PlanningPreviewTab } from "@/features/plan/components/PlanningPreviewTab";
import { BtwTab } from "@/features/btw/components/BtwTab";
import { BtwTabContextMenu } from "@/features/btw/components/BtwTabContextMenu";
import { SkillDetailView } from "@/features/skills/components/SkillDetailView";
import { useBTW } from "@/features/btw/components/BtwProvider";
import type { RightSidebarTabKey } from "@/features/viewers/lib/viewerState";
import { isDebugPanelEnabled } from "@/shared/config/featureFlags";
import { UiButton } from "@/shared/ui/UiButton";
import { usePanelResize } from "@/shared/ui/usePanelResize";
import { useI18n } from "@/shared/i18n";
import { useAppMessage } from "@/shared/ui/useAppMessage";
import { copyText } from "@/shared/utils/copy";
import { confirmViewerClose, hasViewerCloseGuard } from "@/shared/data/viewerCloseGuard";
import { bindCssModuleClasses } from "@/shared/utils/cssModuleClasses";
import { OverflowTabTitle } from "@/app/layout/sidebar/right/OverflowTabTitle";
import { WebPreviewPanel } from "@/features/web-preview/components/WebPreviewPanel";
import { downloadViewerTarget } from "@/features/viewers/lib/viewerRuntime";
import { formatAttachmentSize } from "@/features/artifacts/lib/attachmentUtils";
import {
  getViewerTargetKey,
  isKnownTextDocumentName,
  type ViewerTarget,
} from "@/features/viewers/lib/viewerTarget";
const presentationClasses = bindCssModuleClasses({ ...sharedPresentation });

function isTextEditableViewerTarget(target: ViewerTarget): boolean {
  if (target.documentKind) {
    return target.documentKind === "document-markdown" ||
      target.documentKind === "document-text" ||
      target.documentKind === "document-code";
  }
  return isKnownTextDocumentName(target.name);
}


type RightSidebarTabsKey = string;

const RIGHT_SIDEBAR_WIDTH_STORAGE_KEY = "agent-webclient:right-sidebar-width";
const RIGHT_SIDEBAR_DEFAULT_WIDTH = 320;
const RIGHT_SIDEBAR_SSR_VIEWPORT_WIDTH = 1280;

function getRightSidebarMaxWidth(): number {
  const viewportWidth =
    typeof window === "undefined"
      ? RIGHT_SIDEBAR_SSR_VIEWPORT_WIDTH
      : window.innerWidth;
  const mainLeft = typeof document === "undefined" ? 0
    : document.querySelector(".app-shell-center")?.getBoundingClientRect().left || 0;
  return Math.max(
    RIGHT_SIDEBAR_MIN_WIDTH,
    viewportWidth - mainLeft - RIGHT_SIDEBAR_COLLAPSED_MAIN_GAP,
  );
}

function clampRightSidebarWidth(
  width: number,
  maxWidth = getRightSidebarMaxWidth(),
): number {
  return clampRightSidebarLayoutWidth(width, maxWidth);
}

function readStoredRightSidebarWidth(): number {
  if (typeof window === "undefined") {
    return RIGHT_SIDEBAR_DEFAULT_WIDTH;
  }

  try {
    const stored = getClientStorage("local")?.getItem(
      RIGHT_SIDEBAR_WIDTH_STORAGE_KEY,
    );
    const parsed = stored ? Number.parseInt(stored, 10) : NaN;
    return clampRightSidebarWidth(
      Number.isFinite(parsed) ? parsed : RIGHT_SIDEBAR_DEFAULT_WIDTH,
    );
  } catch {
    return clampRightSidebarWidth(RIGHT_SIDEBAR_DEFAULT_WIDTH);
  }
}

function persistRightSidebarWidth(width: number): void {
  if (typeof window === "undefined") return;

  try {
    getClientStorage("local")?.setItem(
      RIGHT_SIDEBAR_WIDTH_STORAGE_KEY,
      String(width),
    );
  } catch {
    // Width persistence is a convenience; resizing should still work.
  }
}

function buildWebTabKey(url: string): string {
  return `web:${url}`;
}

function getWebUrlFromTabKey(key: string): string {
  return key.startsWith("web:") ? key.slice("web:".length) : "";
}

function getViewerCopyPath(target: ViewerTarget): string {
  if (target.type === "file") return target.path;
  return target.source?.relativePath || target.url || "";
}

function hasFileExtension(name: string): boolean {
  const lastDot = name.lastIndexOf(".");
  return lastDot > 0 && lastDot < name.length - 1;
}

function resolveViewerIconFilename(target: ViewerTarget): string {
  if (hasFileExtension(target.name)) return target.name;
  const rawSource = target.type === "file"
    ? target.path
    : target.source?.relativePath || target.url || "";
  const cleaned = rawSource.split(/[?#]/u, 1)[0];
  const basename = cleaned.split(/[\\/]/u).filter(Boolean).pop() || "";
  return basename && hasFileExtension(basename) ? basename : target.name;
}

function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (typeof Element === "undefined" || !(target instanceof Element)) return false;
  if ((target as HTMLElement).isContentEditable) return true;
  return Boolean(target.closest("input, textarea, select, [contenteditable='true']"));
}

const ViewerTabTooltip: React.FC<{ target: ViewerTarget }> = ({ target }) => {
  const sizeBytes = target.type === "resource" ? target.sizeBytes : undefined;
  const sizeLabel = useMemo(() => formatAttachmentSize(sizeBytes), [sizeBytes]);
  return (
    <div className="tw:max-w-[280px] tw:break-words tw:[overflow-wrap:anywhere]">
      <div>{target.name}</div>
      {sizeLabel ? <div className="tw:mt-1 tw:text-xs tw:opacity-70">{sizeLabel}</div> : null}
    </div>
  );
};

export const RightSidebar: React.FC<{ mobile?: boolean }> = ({ mobile = false }) => {
  const { t } = useI18n();
  const message = useAppMessage();
  const dispatch = useAppDispatch();
  const openTarget = useOpenTarget();
  const state = useAppState();
  const { discardBTW, getSession, newBranch } = useBTW();
  const viewPreviews = state.viewPreviews;
  const viewerTabs = state.viewerTabs;
  const desktop = isDesktopAppMode();
  const documentPreviewTabs = useMemo(() => desktop ? [] : state.documentPreviewTabs, [desktop, state.documentPreviewTabs]);
  const sourceDetail = state.activeSourceDetail;
  const planningPreviews = state.planningPreviews;
  const webPreviews = state.webPreviews;
  const skillTabs = state.skillTabs;
  const activeSkillId = state.activeSkillId;
  const btwSession = state.chatId ? getSession(state.chatId) : null;
  const hasBTWSession = Boolean(btwSession);
  const btwRunning = btwSession?.status === "running";
  const debugPanelEnabled = isDebugPanelEnabled();
  const pinnedTabKeys = state.pinnedRightSidebarTabKeys || [];
  const pinnedKeySet = React.useMemo(() => new Set(pinnedTabKeys), [pinnedTabKeys]);
  const overviewTabHidden = Boolean(state.overviewTabHidden);
  const currentChat = state.chats?.find((chat) => chat.chatId === state.chatId);
  const teamChat = Boolean(
    String("").trim(),
  );
  const desktopSidebarVisible = state.rightSidebarOpen;
  const selectedPanel =
    state.rightSidebarOpenTab === "viewPreview" && viewPreviews.length > 0
      ? `viewPreview:${viewPreviews.find(preview => preview.key === state.activeViewPreviewKey)?.key || viewPreviews[viewPreviews.length - 1].key}`
      : state.rightSidebarOpenTab === "debug" && debugPanelEnabled
      ? "debug"
      : state.rightSidebarOpenTab === "btw" && hasBTWSession
        ? "btw"
        : state.rightSidebarOpenTab === "documentPreview" && documentPreviewTabs.length > 0
          ? `documentPreview:${documentPreviewTabs.find((preview) => preview.key === state.activeDocumentPreviewKey)?.key
              || documentPreviewTabs[documentPreviewTabs.length - 1].key}`
        : state.rightSidebarOpenTab === "viewer" && viewerTabs.length > 0
          ? `viewer:${
              state.activeViewerKey &&
              viewerTabs.some(
                (target) =>
                  getViewerTargetKey(target) === state.activeViewerKey,
              )
                ? state.activeViewerKey
                : getViewerTargetKey(viewerTabs[viewerTabs.length - 1])
            }`
          : state.rightSidebarOpenTab === "sourceDetail" && sourceDetail
            ? "sourceDetail"
            : state.rightSidebarOpenTab === "planningPreview" &&
                planningPreviews.length > 0
              ? `planningPreview:${
                  state.activePlanningPreviewNodeId &&
                  planningPreviews.some(
                    (p) => p.nodeId === state.activePlanningPreviewNodeId,
                  )
                    ? state.activePlanningPreviewNodeId
                    : planningPreviews[planningPreviews.length - 1].nodeId
                }`
              : state.rightSidebarOpenTab === "web" && webPreviews.length > 0
                ? buildWebTabKey(
                    state.activeWebPreviewUrl ||
                      webPreviews[webPreviews.length - 1].url,
                  )
                : state.rightSidebarOpenTab === "skill" && skillTabs.length > 0
                  ? `skill:${
                      activeSkillId &&
                      skillTabs.some((s) => s.id === activeSkillId)
                        ? activeSkillId
                        : skillTabs[skillTabs.length - 1].id
                    }`
                  : "overview";
  const activePanel: RightSidebarTabKey =
    selectedPanel.startsWith("viewPreview:") ? "viewPreview"
      : selectedPanel === "debug"
      ? "debug"
      : selectedPanel.startsWith("documentPreview:")
        ? "documentPreview"
      : selectedPanel.startsWith("viewer:")
        ? "viewer"
        : selectedPanel.startsWith("planningPreview:")
          ? "planningPreview"
          : selectedPanel.startsWith("web:")
            ? "web"
            : selectedPanel.startsWith("skill:")
              ? "skill"
              : (selectedPanel as RightSidebarTabKey);
  const activeTab: RightSidebarTabsKey =
    selectedPanel === "debug" ? "overview" : selectedPanel;
  const [sidebarWidth, setSidebarWidth] = React.useState(
    readStoredRightSidebarWidth,
  );
  const [sidebarMaxWidth, setSidebarMaxWidth] = React.useState(
    getRightSidebarMaxWidth,
  );
  const [tabFullscreenRequests, setTabFullscreenRequests] = React.useState<
    Record<string, number>
  >({});
  const [tabRefreshRequests, setTabRefreshRequests] = React.useState<Record<string, number>>({});
  const [tabTextEditModes, setTabTextEditModes] = React.useState<Record<string, boolean>>({});
  const [tabDocumentStates, setTabDocumentStates] = React.useState<
    Record<string, { dirty: boolean; busy?: boolean; annotationCount: number }>
  >({});
  const [viewerContextMenuKey, setViewerContextMenuKey] = React.useState<string | null>(null);
  React.useEffect(() => {
    const openKeys = new Set(viewerTabs.map((target) => getViewerTargetKey(target)));
    setTabTextEditModes((current) => {
      let changed = false;
      const next = { ...current };
      for (const key of Object.keys(next)) {
        if (!openKeys.has(key)) {
          delete next[key];
          changed = true;
        }
      }
      return changed ? next : current;
    });
    setTabDocumentStates((current) => {
      let changed = false;
      const next = { ...current };
      for (const key of Object.keys(next)) {
        if (!openKeys.has(key)) {
          delete next[key];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [viewerTabs]);
  const documentPreviewRefs = React.useRef(new Map<string, React.RefObject<OnlineDocumentPreviewTabActions>>());
  const getDocumentPreviewRef = React.useCallback((key: string) => {
    let ref = documentPreviewRefs.current.get(key);
    if (!ref) {
      ref = React.createRef<OnlineDocumentPreviewTabActions>();
      documentPreviewRefs.current.set(key, ref);
    }
    return ref;
  }, []);
  React.useEffect(() => {
    for (const key of documentPreviewRefs.current.keys()) {
      if (!documentPreviewTabs.some((preview) => preview.key === key)) documentPreviewRefs.current.delete(key);
    }
  }, [documentPreviewTabs]);

  React.useEffect(() => {
    if (mobile) return;
    document.documentElement.style.setProperty(
      "--right-sidebar-width",
      `${sidebarWidth}px`,
    );
  }, [sidebarWidth, mobile]);

  React.useEffect(() => {
    if (mobile) return;
    const handleWindowResize = () => {
      const nextMaxWidth = getRightSidebarMaxWidth();
      setSidebarMaxWidth(nextMaxWidth);
      setSidebarWidth((width) => clampRightSidebarWidth(width, nextMaxWidth));
    };

    handleWindowResize();
    window.addEventListener("resize", handleWindowResize);
    return () => window.removeEventListener("resize", handleWindowResize);
  }, [state.leftDrawerOpen, mobile]);

  const preferredSidebarWidthRef = React.useRef(sidebarWidth);
  const updateSidebarWidth = React.useCallback((width: number) => {
    preferredSidebarWidthRef.current = width;
    const nextMaxWidth = getRightSidebarMaxWidth();
    const nextWidth = clampRightSidebarWidth(width, nextMaxWidth);
    setSidebarMaxWidth(nextMaxWidth);
    setSidebarWidth(nextWidth);
    return nextWidth;
  }, []);

  const asideRef = React.useRef<HTMLElement | null>(null);
  const resizeHandleRef = React.useRef<HTMLButtonElement | null>(null);
  const resizeRafRef = React.useRef<number | null>(null);
  const pendingDragWidthRef = React.useRef<{ width: number; maxWidth: number } | null>(null);
  const resizeStartWidthRef = React.useRef(sidebarWidth);
  React.useEffect(() => {
    return () => {
      if (resizeRafRef.current !== null) {
        window.cancelAnimationFrame(resizeRafRef.current);
        resizeRafRef.current = null;
      }
    };
  }, []);
  const applySidebarDragWidth = React.useCallback((width: number, maxWidth: number) => {
    document.documentElement.style.setProperty("--right-sidebar-width", `${width}px`);
    const aside = asideRef.current;
    if (aside) {
      if (!mobile && desktopSidebarVisible && width >= maxWidth) {
        aside.dataset.mainChatCollapsed = "true";
      } else {
        delete aside.dataset.mainChatCollapsed;
      }
    }
    resizeHandleRef.current?.setAttribute("aria-valuenow", String(width));
  }, [desktopSidebarVisible, mobile]);
  const { handlePointerDown: handleResizePointerDown } = usePanelResize({
    axis: "horizontal",
    invert: true,
    onResizeStart: () => {
      resizeStartWidthRef.current = sidebarWidth;
    },
    onResize: (delta) => {
      const nextMaxWidth = getRightSidebarMaxWidth();
      const nextWidth = clampRightSidebarWidth(
        rightSidebarWidthFromDrag(resizeStartWidthRef.current, delta, nextMaxWidth),
        nextMaxWidth,
      );
      preferredSidebarWidthRef.current = nextWidth;
      pendingDragWidthRef.current = { width: nextWidth, maxWidth: nextMaxWidth };
      if (resizeRafRef.current === null) {
        resizeRafRef.current = window.requestAnimationFrame(() => {
          resizeRafRef.current = null;
          const pending = pendingDragWidthRef.current;
          pendingDragWidthRef.current = null;
          if (pending) {
            applySidebarDragWidth(pending.width, pending.maxWidth);
          }
        });
      }
    },
    onResizeEnd: (delta) => {
      if (resizeRafRef.current !== null) {
        window.cancelAnimationFrame(resizeRafRef.current);
        resizeRafRef.current = null;
      }
      pendingDragWidthRef.current = null;
      persistRightSidebarWidth(
        updateSidebarWidth(rightSidebarWidthFromDrag(resizeStartWidthRef.current, delta, getRightSidebarMaxWidth())),
      );
    },
  });

  const handleCloseTab = React.useCallback(
    (key: React.Key) => {
      const normalizedKey = String(key);
      if (pinnedKeySet.has(normalizedKey)) return;
      if (typeof key === "string" && key.startsWith("viewPreview:")) {
        dispatch({ type: "CLOSE_VIEW_PREVIEW", key: key.slice("viewPreview:".length) });
      } else if (key === "btw") {
        if (state.chatId) {
          discardBTW(state.chatId);
        }
        dispatch({ type: "OPEN_RIGHT_SIDEBAR", tab: "overview" });
      } else if (typeof key === "string" && key.startsWith("documentPreview:")) {
        dispatch({ type: "CLOSE_DOCUMENT_PREVIEW", key: key.slice("documentPreview:".length) });
      } else if (typeof key === "string" && key.startsWith("viewer:")) {
        setViewerContextMenuKey(null);
        const viewerKeyToRemove = key.slice("viewer:".length);
        const docState = tabDocumentStatesRef.current[viewerKeyToRemove];
        if (docState?.busy) return;
        if (!confirmViewerClose(viewerKeyToRemove)) return;
        if (
          !hasViewerCloseGuard(viewerKeyToRemove) &&
          (docState?.dirty || (docState?.annotationCount ?? 0) > 0) &&
          !window.confirm(t("rightSidebar.tabs.confirmDiscardChanges"))
        ) {
          return;
        }
        const remaining = viewerTabs.filter(
          (target) => getViewerTargetKey(target) !== viewerKeyToRemove,
        );
        dispatch({
          type: "OPEN_RIGHT_SIDEBAR",
          tab: activePanel === "viewer" ? (remaining.length > 0 ? "viewer" : "overview") : activePanel,
          removeViewerKey: viewerKeyToRemove,
        });
      } else if (
        typeof key === "string" &&
        key.startsWith("planningPreview:")
      ) {
        const nodeIdToRemove = key.slice("planningPreview:".length);
        const remaining = planningPreviews.filter(
          (p) => p.nodeId !== nodeIdToRemove,
        );
        dispatch({
          type: "OPEN_RIGHT_SIDEBAR",
          tab: remaining.length > 0 ? "planningPreview" : "overview",
          removePlanningPreviewNodeId: nodeIdToRemove,
        });
      } else if (typeof key === "string" && key.startsWith("web:")) {
        const urlToRemove = getWebUrlFromTabKey(key);
        const remaining = webPreviews.filter(
          (preview) => preview.url !== urlToRemove,
        );
        dispatch({
          type: "OPEN_RIGHT_SIDEBAR",
          tab: remaining.length > 0 ? "web" : "overview",
          removeWebPreviewUrl: urlToRemove,
        });
      } else if (typeof key === "string" && key.startsWith("skill:")) {
        const skillIdToRemove = key.slice("skill:".length);
        const remaining = skillTabs.filter((s) => s.id !== skillIdToRemove);
        dispatch({
          type: "OPEN_RIGHT_SIDEBAR",
          tab: remaining.length > 0 ? "skill" : "overview",
          removeSkillId: skillIdToRemove,
        });
      } else if (key === "sourceDetail") {
        dispatch({
          type: "OPEN_RIGHT_SIDEBAR",
          tab: "overview",
          sourceDetail: null,
        });
      }
    },
    [
      dispatch,
      pinnedKeySet,
      state.chatId,
      discardBTW,
      viewerTabs,
      planningPreviews,
      webPreviews,
      skillTabs,
      activePanel,
      t,
    ],
  );

  const handleRefreshWebTab = React.useCallback(
    (key: string) => {
      dispatch({
        type: "REFRESH_WEB_PREVIEW",
        url: getWebUrlFromTabKey(key),
      });
    },
    [dispatch],
  );

  const handleViewerDownload = React.useCallback(
    (target: ViewerTarget) => {
      void (async () => {
        try {
          await downloadViewerTarget(target, {
            chatId: state.chatId,
            teamChat,
          });
        } catch (error: unknown) {
          message.error(
            error instanceof Error
              ? error.message
              : t("contentViewer.error.download"),
          );
        }
      })();
    },
    [state.chatId, teamChat, message, t],
  );

  const handleResizeKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>) => {
      let nextWidth: number | null = null;

      if (event.key === "ArrowLeft") {
        nextWidth = Math.max(sidebarWidth, preferredSidebarWidthRef.current) + 16;
      } else if (event.key === "ArrowRight") {
        nextWidth = rightSidebarWidthFromDrag(sidebarWidth, -16, sidebarMaxWidth);
      } else if (event.key === "Home") {
        nextWidth = RIGHT_SIDEBAR_MIN_WIDTH;
      } else if (event.key === "End") {
        nextWidth = sidebarMaxWidth;
      }

      if (nextWidth === null) return;
      event.preventDefault();
      persistRightSidebarWidth(updateSidebarWidth(nextWidth));
    },
    [sidebarMaxWidth, sidebarWidth, updateSidebarWidth],
  );

  const tabTextEditModesRef = React.useRef(tabTextEditModes);
  tabTextEditModesRef.current = tabTextEditModes;
  const tabDocumentStatesRef = React.useRef(tabDocumentStates);
  tabDocumentStatesRef.current = tabDocumentStates;
  const toggleViewerEditMode = React.useCallback((viewerKey: string) => {
    const active = tabTextEditModesRef.current[viewerKey] === true;
    if (!active) {
      setTabTextEditModes((current) => ({ ...current, [viewerKey]: true }));
      return;
    }
    const documentState = tabDocumentStatesRef.current[viewerKey];
    const hasDraft = documentState?.dirty ||
      (documentState?.annotationCount ?? 0) > 0;
    if (hasDraft && !window.confirm(t("contentViewer.editMode.discardConfirm"))) {
      return;
    }
    setTabTextEditModes((current) => ({ ...current, [viewerKey]: false }));
  }, [t]);

  const handleCopyValue = React.useCallback(
    (value: string, successKey: string) => {
      if (!value) return;
      void copyText(value).then(() => {
        message.success(t(successKey));
      });
    },
    [message, t],
  );

  const handleTogglePin = React.useCallback(
    (tabKey: string) => {
      dispatch({ type: "TOGGLE_PIN_RIGHT_SIDEBAR_TAB", tabKey });
    },
    [dispatch],
  );

  const tabItems = React.useMemo<TabsProps["items"]>(() => {
    const items: NonNullable<TabsProps["items"]> = [];
    const pinIcon = (tabKey: string) =>
      pinnedKeySet.has(tabKey) ? (
        <MaterialIcon name="keep_fill" className="right-sidebar-tab-pin-icon" />
      ) : null;

    if (!overviewTabHidden) {
      items.push({
        key: "overview",
        label: (
          <Flex align="center" gap={4}>
            <MaterialIcon name="dashboard" />
            <span>{t("copilot.panel.overview")}</span>
          </Flex>
        ),
        closable: false,
        children: <OverviewTab />,
      });
    }

    if (hasBTWSession) {
      const btwPinned = pinnedKeySet.has("btw");
      items.push({
        key: "btw",
        label: (
          <Flex align="center" gap={4}>
            <MaterialIcon
              name={btwRunning ? "progress_activity" : "message"}
              className={btwRunning ? "tw:animate-ui-spin" : undefined}
            />
            <span>{t("btw.title")}</span>
            {pinIcon("btw")}
          </Flex>
        ),
        closable: !btwPinned,
        children: <BtwTab />,
      });
    }

    if (sourceDetail) {
      const sourcePinned = pinnedKeySet.has("sourceDetail");
      items.push({
        key: "sourceDetail",
        label: (
          <Flex align="center" gap={4}>
            <MaterialIcon name="book_2" />
            <span>{t("copilot.panel.sourceDetail")}</span>
            {pinIcon("sourceDetail")}
          </Flex>
        ),
        closable: !sourcePinned,
        children: <SourceDetailTab />,
      });
    }

    for (const preview of viewPreviews) {
      const { key, ...viewProps } = preview;
      const tabKey = `viewPreview:${preview.key}`;
      const viewTitle = preview.view?.key || t("view.header.title");
      items.push({
        key: tabKey,
        label: (
          <Flex align="center" gap={4}>
            <MaterialIcon name="preview" />
            <OverflowTabTitle title={viewTitle} />
            {pinIcon(tabKey)}
          </Flex>
        ),
        closable: !pinnedKeySet.has(tabKey),
        children: (
          <div className="tw:h-full tw:min-h-0 tw:px-3 tw:pb-3">
            <ViewEmbed key={key} {...viewProps} allowExpand={false} onClose={() => dispatch({ type: "CLOSE_VIEW_PREVIEW", key: preview.key })} />
          </div>
        ),
      });
    }

    for (const p of planningPreviews) {
      const tabKey = `planningPreview:${p.nodeId}`;
      items.push({
        key: tabKey,
        label: (
          <Flex align="center" gap={4}>
            <MaterialIcon name="assignment" />
            <OverflowTabTitle title={p.label} />
            {pinIcon(tabKey)}
          </Flex>
        ),
        closable: !pinnedKeySet.has(tabKey),
        children: <PlanningPreviewTab nodeId={p.nodeId} />,
      });
    }

    for (const target of viewerTabs) {
      const viewerKey = getViewerTargetKey(target);
      const tabKey = `viewer:${viewerKey}`;
      const textEditable = isTextEditableViewerTarget(target);
      const docState = tabDocumentStates[viewerKey];
      const annotationCount = docState?.annotationCount ?? 0;
      const isDirty = Boolean(docState?.dirty);
      const sizeBytes = target.type === "resource" ? target.sizeBytes : undefined;
      const hasTooltipMetadata = Boolean(formatAttachmentSize(sizeBytes));
      items.push({
        key: tabKey,
        label: (
          <Flex align="center" gap={4}>
            <FileIcon filename={resolveViewerIconFilename(target)} size={16} />
            <OverflowTabTitle
              title={target.name}
              tooltipContent={<ViewerTabTooltip target={target} />}
              forceTooltip={hasTooltipMetadata}
              tooltipDisabled={Boolean(viewerContextMenuKey)}
            />
            {annotationCount > 0 ? (
              <span
                className="right-sidebar-tab-badge"
                aria-label={t("rightSidebar.tabs.annotationCount", {
                  count: annotationCount,
                })}
              >
                {annotationCount}
              </span>
            ) : isDirty ? (
              <span
                className="right-sidebar-tab-dirty-dot"
                title={t("rightSidebar.tabs.dirtyBadge")}
                aria-label={t("rightSidebar.tabs.dirtyBadge")}
              />
            ) : null}
            {pinIcon(tabKey)}
          </Flex>
        ),
        closable: !pinnedKeySet.has(tabKey),
        children: (
          <ContentViewerPanel
            target={target}
            onOpenOnlinePreview={desktop ? undefined : (preview) => dispatch({ type: "OPEN_DOCUMENT_PREVIEW", preview })}
            onOpenTarget={openTarget}
            enableDesktopLocalResourceActions
            textEditMode={textEditable ? tabTextEditModes[viewerKey] ?? false : undefined}
            onDocumentStateChange={(documentState) => {
              setTabDocumentStates((current) => {
                const previous = current[viewerKey];
                if (
                  previous?.dirty === documentState.dirty &&
                  previous?.busy === documentState.busy &&
                  previous.annotationCount === documentState.annotationCount
                ) return current;
                return {
                  ...current,
                  [viewerKey]: {
                    dirty: documentState.dirty,
                    busy: documentState.busy,
                    annotationCount: documentState.annotationCount,
                  },
                };
              });
            }}
            refreshRequest={tabRefreshRequests[tabKey] ?? 0}
            fullscreenRequest={
              tabFullscreenRequests[tabKey] ?? 0
            }
          />
        ),
      });
    }

    for (const preview of documentPreviewTabs) {
      const label = t("contentViewer.preview.tabTitle", { name: preview.target.name });
      const tabKey = `documentPreview:${preview.key}`;
      items.push({
        key: tabKey,
        label: (
          <Flex align="center" gap={4}>
            <FileIcon filename={resolveViewerIconFilename(preview.target)} size={16} />
            <OverflowTabTitle
              title={label}
              maxWidthClassName="tw:!max-w-[160px]"
            />
            {pinIcon(tabKey)}
          </Flex>
        ),
        closable: !pinnedKeySet.has(tabKey),
        children: <OnlineDocumentPreviewTab tab={preview} ref={getDocumentPreviewRef(preview.key)} />,
      });
    }

    for (const preview of webPreviews) {
      const tabKey = buildWebTabKey(preview.url);
      items.push({
        key: tabKey,
        label: (
          <Flex align="center" gap={4}>
            <MaterialIcon name="open_in_new" />
            <OverflowTabTitle title={preview.title} placement="right" />
            {pinIcon(tabKey)}
          </Flex>
        ),
        closable: !pinnedKeySet.has(tabKey),
        children: (
          <WebPreviewPanel
            refreshKey={
              state.webPreviewRefreshRevisionByUrl.get(preview.url) ?? 0
            }
            fullscreenRequest={tabFullscreenRequests[tabKey] ?? 0}
            preview={preview}
          />
        ),
      });
    }

    for (const skill of skillTabs) {
      const tabKey = `skill:${skill.id}`;
      items.push({
        key: tabKey,
        label: (
          <Flex align="center" gap={4}>
            <MaterialIcon name="skills" />
            <OverflowTabTitle title={skill.label || skill.id} />
            {pinIcon(tabKey)}
          </Flex>
        ),
        closable: !pinnedKeySet.has(tabKey),
        children: <SkillDetailView skillId={skill.id} />,
      });
    }

    return items;
  }, [
    overviewTabHidden,
    hasBTWSession,
    btwRunning,
    viewPreviews,
    viewerTabs,
    documentPreviewTabs,
    desktop,
    getDocumentPreviewRef,
    dispatch,
    sourceDetail,
    planningPreviews,
    t,
    webPreviews,
    skillTabs,
    state.webPreviewRefreshRevisionByUrl,
    tabFullscreenRequests,
    tabRefreshRequests,
    tabTextEditModes,
    tabDocumentStates,
    openTarget,
    pinnedKeySet,
    viewerContextMenuKey,
  ]);

  const effectiveActiveTab = React.useMemo(() => {
    const list = tabItems || [];
    if (list.some((item) => item.key === activeTab)) return activeTab;
    return String(list[0]?.key || activeTab);
  }, [tabItems, activeTab]);

  const getTabTitle = React.useCallback(
    (tabKey: string): string => {
      if (tabKey === "overview") return t("copilot.panel.overview");
      if (tabKey === "btw") return t("btw.title");
      if (tabKey === "sourceDetail") return t("copilot.panel.sourceDetail");
      if (tabKey.startsWith("viewPreview:")) {
        const key = tabKey.slice("viewPreview:".length);
        return viewPreviews.find((p) => p.key === key)?.view?.key || t("view.header.title");
      }
      if (tabKey.startsWith("planningPreview:")) {
        const nodeId = tabKey.slice("planningPreview:".length);
        return planningPreviews.find((p) => p.nodeId === nodeId)?.label || "";
      }
      if (tabKey.startsWith("viewer:")) {
        const viewerKey = tabKey.slice("viewer:".length);
        return viewerTabs.find((target) => getViewerTargetKey(target) === viewerKey)?.name || "";
      }
      if (tabKey.startsWith("documentPreview:")) {
        const key = tabKey.slice("documentPreview:".length);
        const found = documentPreviewTabs.find((p) => p.key === key);
        return found ? t("contentViewer.preview.tabTitle", { name: found.target.name }) : "";
      }
      if (tabKey.startsWith("web:")) {
        const url = getWebUrlFromTabKey(tabKey);
        return webPreviews.find((p) => p.url === url)?.title || url;
      }
      if (tabKey.startsWith("skill:")) {
        const id = tabKey.slice("skill:".length);
        const skill = skillTabs.find((s) => s.id === id);
        return skill?.label || skill?.id || "";
      }
      return "";
    },
    [documentPreviewTabs, planningPreviews, skillTabs, t, viewPreviews, viewerTabs, webPreviews],
  );

  const canCloseOtherTabsFor = React.useCallback(
    (keepTabKey: string) =>
      (tabItems || []).some(
        (item) =>
          item.key !== "overview" &&
          item.key !== keepTabKey &&
          !pinnedKeySet.has(String(item.key)),
      ),
    [pinnedKeySet, tabItems],
  );

  const handleCloseOtherTabs = React.useCallback(
    (keepTabKey: string) => {
      const candidates = (tabItems || [])
        .map((item) => String(item.key))
        .filter(
          (key) =>
            key !== "overview" &&
            key !== keepTabKey &&
            !pinnedKeySet.has(key),
        );
      if (candidates.length === 0) return;

      const viewerCandidates = candidates
        .filter((key) => key.startsWith("viewer:"))
        .map((key) => key.slice("viewer:".length));
      if (viewerCandidates.some((viewerKey) => tabDocumentStatesRef.current[viewerKey]?.busy)) {
        return;
      }
      const hasDrafts = viewerCandidates.some((viewerKey) => {
        const docState = tabDocumentStatesRef.current[viewerKey];
        return Boolean(
          hasViewerCloseGuard(viewerKey) ||
            docState?.dirty ||
            (docState?.annotationCount ?? 0) > 0,
        );
      });
      if (hasDrafts && !window.confirm(t("rightSidebar.tabs.confirmCloseOthers"))) {
        return;
      }

      if (candidates.includes("btw") && state.chatId) {
        discardBTW(state.chatId);
      }
      setViewerContextMenuKey(null);
      dispatch({
        type: "CLOSE_OTHER_RIGHT_SIDEBAR_TABS",
        keepTabKey,
        ...(candidates.includes("btw") ? {} : { protectedTabKeys: ["btw"] }),
      });
    },
    [discardBTW, dispatch, pinnedKeySet, state.chatId, t, tabItems],
  );

  const handleHideOverview = React.useCallback(() => {
    const hasOtherTabs = (tabItems || []).some((item) => item.key !== "overview");
    if (!hasOtherTabs) {
      dispatch({ type: "CLOSE_RIGHT_SIDEBAR" });
      return;
    }
    dispatch({ type: "SET_RIGHT_SIDEBAR_OVERVIEW_HIDDEN", hidden: true });
    if (tabItems?.length === 2 && tabItems.some((item) => item.key === "btw")) {
      dispatch({ type: "OPEN_RIGHT_SIDEBAR", tab: "btw" });
    }
  }, [dispatch, tabItems]);

  const handleSidebarKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLElement>) => {
      if (!desktopSidebarVisible || activePanel === "debug") return;
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (isEditableKeyboardTarget(event.target)) return;

      if (event.code === "KeyW") {
        if (
          effectiveActiveTab &&
          effectiveActiveTab !== "overview" &&
          !pinnedKeySet.has(effectiveActiveTab)
        ) {
          event.preventDefault();
          handleCloseTab(effectiveActiveTab);
        }
        return;
      }

      if (event.code === "BracketLeft" || event.code === "BracketRight") {
        const list = tabItems || [];
        if (list.length <= 1) return;
        const currentIndex = list.findIndex((item) => item.key === effectiveActiveTab);
        if (currentIndex < 0) return;
        event.preventDefault();
        const delta = event.code === "BracketRight" ? 1 : -1;
        const nextIndex = (currentIndex + delta + list.length) % list.length;
        const nextKey = list[nextIndex]?.key;
        if (nextKey) {
          handleTabChange(String(nextKey));
        }
      }
    },
    [
      activePanel,
      desktopSidebarVisible,
      effectiveActiveTab,
      handleCloseTab,
      pinnedKeySet,
      tabItems,
    ],
  );

  const handleTabChange = React.useCallback(
    (key: string) => {
      if (key.startsWith("viewPreview:")) {
        dispatch({ type: "ACTIVATE_VIEW_PREVIEW", key: key.slice("viewPreview:".length) });
      } else if (key.startsWith("documentPreview:")) {
        dispatch({ type: "ACTIVATE_DOCUMENT_PREVIEW", key: key.slice("documentPreview:".length) });
      } else if (key.startsWith("viewer:")) {
        dispatch({
          type: "OPEN_RIGHT_SIDEBAR",
          tab: "viewer",
          activeViewerKey: key.slice("viewer:".length),
        });
      } else if (key.startsWith("planningPreview:")) {
        dispatch({
          type: "OPEN_RIGHT_SIDEBAR",
          tab: "planningPreview",
          activePlanningPreviewNodeId: key.slice("planningPreview:".length),
        });
      } else if (key.startsWith("web:")) {
        dispatch({
          type: "OPEN_RIGHT_SIDEBAR",
          tab: "web",
          activeWebPreviewUrl: getWebUrlFromTabKey(key),
        });
      } else if (key.startsWith("skill:")) {
        dispatch({
          type: "OPEN_RIGHT_SIDEBAR",
          tab: "skill",
          activeSkillId: key.slice("skill:".length),
        });
      } else {
        dispatch({
          type: "OPEN_RIGHT_SIDEBAR",
          tab: key as RightSidebarTabKey,
        });
      }
    },
    [dispatch],
  );

  return (
    <aside
      ref={asideRef}
      className={`sidebar right-sidebar ${desktopSidebarVisible ? "is-open" : ""}`}
      data-main-chat-collapsed={!mobile && desktopSidebarVisible && sidebarWidth >= sidebarMaxWidth ? "true" : undefined}
      onKeyDown={handleSidebarKeyDown}
    >
      {!mobile && <button
        ref={resizeHandleRef}
        type="button"
        className="right-sidebar-resize-handle"
        aria-label={t("rightSidebar.resize.ariaLabel")}
        aria-orientation="vertical"
        aria-valuemin={RIGHT_SIDEBAR_MIN_WIDTH}
        aria-valuemax={sidebarMaxWidth}
        aria-valuenow={sidebarWidth}
        role="separator"
        tabIndex={desktopSidebarVisible ? 0 : -1}
        title={t("rightSidebar.resize.title")}
        onPointerDown={handleResizePointerDown}
        onKeyDown={handleResizeKeyDown}
      />}
      {activePanel === "debug" && debugPanelEnabled ? (
        <DebugTab />
      ) : (
        <Tabs
          className="right-sidebar-tabs"
          size="small"
          activeKey={effectiveActiveTab}
          type="editable-card"
          hideAdd
          onChange={handleTabChange}
          items={tabItems}
          onEdit={(key, action) => {
            if (action === "remove" && typeof key === "string") {
              handleCloseTab(key);
            }
          }}
          renderTabBar={(tabBarProps, DefaultTabBar) => (
            <DefaultTabBar {...tabBarProps}>
              {(node) => {
                if (!node.key) return node;
                if (node.key === "overview") {
                  return (
                    <Dropdown
                      key="overview"
                      trigger={["contextMenu"]}
                      overlayStyle={{ minWidth: 120 }}
                      menu={{
                        items: [
                          {
                            key: "hideOverview",
                            label: t("rightSidebar.tabs.hideOverview"),
                            icon: <MaterialIcon name="close" className="tw:opacity-[0.5]" />,
                            onClick: handleHideOverview,
                          },
                        ],
                      }}
                    >
                      {node}
                    </Dropdown>
                  );
                }
                const tabKey = String(node.key);
                const isPinned = pinnedKeySet.has(tabKey);
                const canCloseOthers = canCloseOtherTabsFor(tabKey);
                const tabTitle = getTabTitle(tabKey);
                if (tabKey === "btw") {
                  return (
                    <BtwTabContextMenu
                      key="btw"
                      chatId={state.chatId}
                      session={btwSession}
                      onOpenStandalone={() => {
                        if (!state.chatId || !btwSession) return;
                        openTarget({
                          version: 1,
                          kind: "btw",
                          chatId: state.chatId,
                          btwId: btwSession.btwId || undefined,
                        });
                      }}
                      onNewBranch={() => (state.chatId ? newBranch(state.chatId) : false)}
                      onClose={() => handleCloseTab("btw")}
                      isPinned={isPinned}
                      onTogglePin={() => handleTogglePin("btw")}
                      canCloseOthers={canCloseOthers}
                      onCloseOthers={() => handleCloseOtherTabs("btw")}
                      onCopyTitle={tabTitle ? () => handleCopyValue(tabTitle, "rightSidebar.copy.titleSuccess") : undefined}
                    >
                      {node}
                    </BtwTabContextMenu>
                  );
                }
                if (tabKey.startsWith("documentPreview:")) {
                  return <OnlineDocumentPreviewTabContextMenu key={tabKey}
                    previewRef={getDocumentPreviewRef(tabKey.slice("documentPreview:".length))}
                    onClose={() => handleCloseTab(tabKey)}
                    isPinned={isPinned}
                    onTogglePin={() => handleTogglePin(tabKey)}
                    canCloseOthers={canCloseOthers}
                    onCloseOthers={() => handleCloseOtherTabs(tabKey)}
                    onCopyTitle={tabTitle ? () => handleCopyValue(tabTitle, "rightSidebar.copy.titleSuccess") : undefined}>{node}</OnlineDocumentPreviewTabContextMenu>;
                }
                const isWebTab = tabKey.startsWith("web:");
                const isViewerTab = tabKey.startsWith("viewer:");

                if (isViewerTab) {
                  const viewerKey = tabKey.slice("viewer:".length);
                  const target = viewerTabs.find(
                    (item) => getViewerTargetKey(item) === viewerKey,
                  );
                  if (!target) return node;
                  const copyPathValue = getViewerCopyPath(target);
                  return (
                    <ViewerTabContextMenu
                      key={tabKey}
                      target={target}
                      chatId={state.chatId}
                      teamChat={teamChat}
                      onDownload={() => handleViewerDownload(target)}
                      onRefresh={() => {
                        setTabRefreshRequests((prev) => ({
                          ...prev,
                          [tabKey]: (prev[tabKey] ?? 0) + 1,
                        }));
                      }}
                      onOpenChange={(open) => setViewerContextMenuKey((current) =>
                        open ? tabKey : current === tabKey ? null : current)}
                      onFullscreen={() => {
                        setTabFullscreenRequests((prev) => ({
                          ...prev,
                          [tabKey]: (prev[tabKey] ?? 0) + 1,
                        }));
                      }}
                      onClose={() => handleCloseTab(tabKey)}
                      editModeAvailable={isTextEditableViewerTarget(target)}
                      editModeActive={tabTextEditModes[viewerKey] === true}
                      onToggleEditMode={() => toggleViewerEditMode(viewerKey)}
                      isPinned={isPinned}
                      onTogglePin={() => handleTogglePin(tabKey)}
                      canCloseOthers={canCloseOthers}
                      onCloseOthers={() => handleCloseOtherTabs(tabKey)}
                      onCopyTitle={target.name ? () => handleCopyValue(target.name, "rightSidebar.copy.titleSuccess") : undefined}
                      onCopyPath={copyPathValue ? () => handleCopyValue(copyPathValue, "rightSidebar.copy.pathSuccess") : undefined}
                    >
                      {node}
                    </ViewerTabContextMenu>
                  );
                }

                const menuitems = [
                  ...(isWebTab
                    ? [
                        {
                          key: "refresh",
                          label: t("rightSidebar.web.contextMenu.refresh"),
                          icon: (
                            <MaterialIcon
                              name="refresh"
                              className="tw:opacity-[0.5]"
                            />
                          ),
                          onClick: () =>
                            handleRefreshWebTab(tabKey),
                        },
                        {
                          key: "openInBrowser",
                          label: t("rightSidebar.tabs.openInBrowser"),
                          icon: (
                            <MaterialIcon
                              name="open_in_new"
                              className="tw:opacity-[0.5]"
                            />
                          ),
                          onClick: () => {
                            const url = getWebUrlFromTabKey(tabKey);
                            if (url) window.open(url, "_blank", "noopener,noreferrer");
                          },
                        },
                        {
                          key: "copy",
                          label: t("rightSidebar.web.contextMenu.copyUrl"),
                          icon: (
                            <MaterialIcon
                              name="content_copy"
                              className="tw:opacity-[0.5]"
                            />
                          ),
                          onClick: () => {
                            const url = getWebUrlFromTabKey(tabKey);
                            handleCopyValue(url, "rightSidebar.copy.success");
                          },
                        },
                        {
                          key: "fullscreen",
                          label: t("rightSidebar.web.contextMenu.fullscreen"),
                          icon: (
                            <MaterialIcon
                              name="crop_free"
                              className="tw:opacity-[0.5]"
                            />
                          ),
                          onClick: () => {
                            setTabFullscreenRequests((prev) => ({
                              ...prev,
                              [tabKey]: (prev[tabKey] ?? 0) + 1,
                            }));
                          },
                        },
                      ]
                    : []),
                  ...(tabTitle
                    ? [
                        {
                          key: "copyTitle",
                          label: t("rightSidebar.tabs.copyTitle"),
                          icon: (
                            <MaterialIcon
                              name="content_copy"
                              className="tw:opacity-[0.5]"
                            />
                          ),
                          onClick: () =>
                            handleCopyValue(tabTitle, "rightSidebar.copy.titleSuccess"),
                        },
                      ]
                    : []),
                  {
                    key: "togglePin",
                    label: t(isPinned ? "rightSidebar.tabs.unpin" : "rightSidebar.tabs.pin"),
                    icon: (
                      <MaterialIcon
                        name={isPinned ? "keep_fill" : "push_pin"}
                        className="tw:opacity-[0.5]"
                      />
                    ),
                    onClick: () => handleTogglePin(tabKey),
                  },
                  ...(!isPinned
                    ? [
                        {
                          key: "close",
                          label: t("rightSidebar.web.contextMenu.close"),
                          icon: (
                            <MaterialIcon name="close" className="tw:opacity-[0.5]" />
                          ),
                          onClick: () => handleCloseTab(tabKey),
                        },
                      ]
                    : []),
                  {
                    key: "closeOthers",
                    label: t("rightSidebar.tabs.closeOthers"),
                    icon: (
                      <MaterialIcon name="close" className="tw:opacity-[0.5]" />
                    ),
                    disabled: !canCloseOthers,
                    onClick: () => handleCloseOtherTabs(tabKey),
                  },
                ];

                return (
                  <Dropdown
                    key={tabKey}
                    trigger={["contextMenu"]}
                    overlayStyle={{
                      minWidth: 120,
                    }}
                    menu={{
                      items: menuitems,
                    }}
                  >
                    {node}
                  </Dropdown>
                );
              }}
            </DefaultTabBar>
          )}
          tabBarExtraContent={
            overviewTabHidden ? (
              <Flex align="center" gap={2}>
                <Tooltip title={t("rightSidebar.tabs.showOverview")} placement="bottom">
                  <UiButton
                    className={presentationClasses("icon-btn")}
                    size="sm"
                    variant="ghost"
                    iconOnly
                    onClick={() => dispatch({ type: "OPEN_RIGHT_SIDEBAR", tab: "overview" })}
                    aria-label={t("rightSidebar.tabs.showOverview")}
                  >
                    <MaterialIcon name="dashboard" />
                  </UiButton>
                </Tooltip>
                <UiButton
                  className={presentationClasses("icon-btn")}
                  size="sm"
                  variant="ghost"
                  iconOnly
                  onClick={() => dispatch({ type: "CLOSE_RIGHT_SIDEBAR" })}
                  title={t("copilot.panel.close")}
                  aria-label={t("copilot.panel.close")}
                >
                  <MaterialIcon name="close" />
                </UiButton>
              </Flex>
            ) : (
              <UiButton
                className={presentationClasses("icon-btn")}
                size="sm"
                variant="ghost"
                iconOnly
                onClick={() => dispatch({ type: "CLOSE_RIGHT_SIDEBAR" })}
                title={t("copilot.panel.close")}
                aria-label={t("copilot.panel.close")}
              >
                <MaterialIcon name="close" />
              </UiButton>
            )
          }
        />
      )}
    </aside>
  );
};
