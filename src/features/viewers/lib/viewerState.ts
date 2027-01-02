import { getClientStorage } from "@/shared/utils/clientStorage";
import { isDesktopAppMode } from "@/shared/utils/routing";
import type { ViewReference } from "@/shared/contracts/view";
import { getViewerTargetKey } from "@/features/viewers/lib/viewerTarget";
import type { ViewerTarget } from "@/features/viewers/lib/viewerTarget";
import type { TimelineSource } from "@/features/timeline/lib/timelineState";
import type { DocumentPreviewTabState } from "./documentPreview";

const RIGHT_SIDEBAR_WORKSPACES_STORAGE_KEY = "agent-webclient.rightSidebarWorkspaces.v1";
const MAX_PERSISTED_SIDEBAR_WORKSPACES = 40;

export type RightSidebarTabKey =
  | "overview"
  | "btw"
  | "debug"
  | "viewer"
  | "viewPreview"
  | "documentPreview"
  | "sourceDetail"
  | "planningPreview"
  | "web"
  | "skill";

export interface PlanningPreviewState {
  nodeId: string;
  label: string;
}

export interface WebPreviewState {
  title: string;
  url: string;
}

export interface SkillViewerState {
  id: string;
  label: string;
}

export interface ViewPreviewState {
  key: string;
  chatId: string;
  view?: ViewReference;
  payloadRaw: string;
  viewError?: string;
  rawData?: string;
  runId?: string;
}

export interface RightSidebarWorkspaceSnapshot {
  rightSidebarOpen: boolean;
  rightSidebarOpenTab: RightSidebarTabKey | null;
  activeSourceDetail: TimelineSource | null;
  planningPreviews: PlanningPreviewState[];
  webPreviews: WebPreviewState[];
  webPreviewRefreshRevision: Record<string, number>;
  activeWebPreviewUrl: string;
  activeViewerKey: string;
  activePlanningPreviewNodeId: string;
  skillTabs: SkillViewerState[];
  activeSkillId: string;
  viewerTabs: ViewerTarget[];
  documentPreviewTabs: DocumentPreviewTabState[];
  activeDocumentPreviewKey: string;
  viewPreviews: ViewPreviewState[];
  activeViewPreviewKey: string;
  pinnedRightSidebarTabKeys: string[];
  overviewTabHidden: boolean;
}

export interface ViewersState {
  viewPreviews: ViewPreviewState[];
  activeViewPreviewKey: string;
  rightSidebarOpen: boolean;
  rightSidebarOpenTab: RightSidebarTabKey | null;
  activeSourceDetail: TimelineSource | null;
  planningPreviews: PlanningPreviewState[];
  webPreviews: WebPreviewState[];
  webPreviewRefreshRevisionByUrl: Map<string, number>;
  activeWebPreviewUrl: string;
  activeViewerKey: string;
  activePlanningPreviewNodeId: string;
  skillTabs: SkillViewerState[];
  activeSkillId: string;
  viewerTabs: ViewerTarget[];
  documentPreviewTabs: DocumentPreviewTabState[];
  activeDocumentPreviewKey: string;
  pinnedRightSidebarTabKeys: string[];
  overviewTabHidden: boolean;
  rightSidebarByChatId: Record<string, RightSidebarWorkspaceSnapshot>;
}

export type ViewersAction =
  | { type: "OPEN_VIEW_PREVIEW"; preview: ViewPreviewState }
  | { type: "UPDATE_VIEW_PREVIEW"; preview: ViewPreviewState }
  | { type: "ACTIVATE_VIEW_PREVIEW"; key: string }
  | { type: "CLOSE_VIEW_PREVIEW"; key: string }
  | { type: "OPEN_DOCUMENT_PREVIEW"; preview: DocumentPreviewTabState }
  | { type: "CLOSE_DOCUMENT_PREVIEW"; key: string }
  | { type: "ACTIVATE_DOCUMENT_PREVIEW"; key: string }
  | { type: "OPEN_RIGHT_SIDEBAR"; tab?: RightSidebarTabKey; viewerTarget?: ViewerTarget | null; removeViewerKey?: string; sourceDetail?: TimelineSource | null; planningPreview?: PlanningPreviewState | null; removePlanningPreviewNodeId?: string; webPreview?: WebPreviewState | null; activeWebPreviewUrl?: string; removeWebPreviewUrl?: string; activeViewerKey?: string; activePlanningPreviewNodeId?: string; skillPreview?: SkillViewerState | null; removeSkillId?: string; activeSkillId?: string }
  | { type: "REFRESH_WEB_PREVIEW"; url: string }
  | { type: "CLOSE_WEB_PREVIEW"; url: string }
  | { type: "CLOSE_RIGHT_SIDEBAR" }
  | { type: "TOGGLE_PIN_RIGHT_SIDEBAR_TAB"; tabKey: string }
  | { type: "CLOSE_OTHER_RIGHT_SIDEBAR_TABS"; keepTabKey: string; protectedTabKeys?: string[] }
  | { type: "SET_RIGHT_SIDEBAR_OVERVIEW_HIDDEN"; hidden: boolean };

// Older Desktop sessions can still contain pinned document-hub links. Keep
// their original files and ordinary web tabs, but remove the share state.
function currentWorkspace(snapshot: RightSidebarWorkspaceSnapshot): RightSidebarWorkspaceSnapshot {
  if (!isDesktopAppMode()) return snapshot;
  return {
    ...snapshot,
    documentPreviewTabs: [],
    activeDocumentPreviewKey: "",
    rightSidebarOpenTab: snapshot.rightSidebarOpenTab === "documentPreview"
      ? snapshot.viewerTabs.length ? "viewer" : "overview"
      : snapshot.rightSidebarOpenTab,
    pinnedRightSidebarTabKeys: (snapshot.pinnedRightSidebarTabKeys || []).filter(key => !key.startsWith("documentPreview:")),
  };
}

function readPersistedRightSidebarWorkspaces(): Record<string, RightSidebarWorkspaceSnapshot> {
  if (typeof window === "undefined") return {};
  try {
    const raw = getClientStorage("session").getItem(RIGHT_SIDEBAR_WORKSPACES_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: Record<string, RightSidebarWorkspaceSnapshot> = {};
    for (const [chatId, value] of Object.entries(parsed)) {
      const normalizedChatId = String(chatId || "").trim();
      if (!normalizedChatId || !value || typeof value !== "object" || Array.isArray(value)) continue;
      const item = value as Partial<RightSidebarWorkspaceSnapshot>;
      result[normalizedChatId] = currentWorkspace({
        rightSidebarOpen: Boolean(item.rightSidebarOpen),
        rightSidebarOpenTab: item.rightSidebarOpenTab ?? null,
        activeSourceDetail: item.activeSourceDetail ?? null,
        planningPreviews: Array.isArray(item.planningPreviews) ? item.planningPreviews : [],
        webPreviews: Array.isArray(item.webPreviews) ? item.webPreviews : [],
        webPreviewRefreshRevision:
          item.webPreviewRefreshRevision && typeof item.webPreviewRefreshRevision === "object"
            ? item.webPreviewRefreshRevision
            : {},
        activeWebPreviewUrl: String(item.activeWebPreviewUrl || ""),
        activeViewerKey: String(item.activeViewerKey || ""),
        activePlanningPreviewNodeId: String(item.activePlanningPreviewNodeId || ""),
        skillTabs: Array.isArray(item.skillTabs) ? item.skillTabs : [],
        activeSkillId: String(item.activeSkillId || ""),
        viewerTabs: Array.isArray(item.viewerTabs) ? item.viewerTabs : [],
        documentPreviewTabs: Array.isArray(item.documentPreviewTabs) ? item.documentPreviewTabs : [],
        activeDocumentPreviewKey: String(item.activeDocumentPreviewKey || ""),
        viewPreviews: Array.isArray(item.viewPreviews) ? item.viewPreviews : [],
        activeViewPreviewKey: String(item.activeViewPreviewKey || ""),
        pinnedRightSidebarTabKeys: Array.isArray(item.pinnedRightSidebarTabKeys)
          ? item.pinnedRightSidebarTabKeys.filter((key): key is string => typeof key === "string")
          : [],
        overviewTabHidden: Boolean(item.overviewTabHidden),
      });
    }
    return result;
  } catch {
    return {};
  }
}

function persistRightSidebarWorkspaces(
  workspaces: Record<string, RightSidebarWorkspaceSnapshot>,
): void {
  if (typeof window === "undefined") return;
  try {
    const entries = Object.entries(workspaces);
    if (entries.length === 0) {
      getClientStorage("session").removeItem(RIGHT_SIDEBAR_WORKSPACES_STORAGE_KEY);
      return;
    }
    const capped = entries.slice(-MAX_PERSISTED_SIDEBAR_WORKSPACES);
    getClientStorage("session").setItem(
      RIGHT_SIDEBAR_WORKSPACES_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(capped)),
    );
  } catch {
    // Session storage is best-effort; in-memory state still works.
  }
}

function isKnownDynamicTabKey(state: ViewersState, tabKey: string): boolean {
  if (tabKey === "btw") return true;
  if (tabKey === "sourceDetail") return Boolean(state.activeSourceDetail);
  if (tabKey.startsWith("viewPreview:")) {
    const key = tabKey.slice("viewPreview:".length);
    return state.viewPreviews.some((preview) => preview.key === key);
  }
  if (tabKey.startsWith("planningPreview:")) {
    const nodeId = tabKey.slice("planningPreview:".length);
    return state.planningPreviews.some((preview) => preview.nodeId === nodeId);
  }
  if (tabKey.startsWith("viewer:")) {
    const viewerKey = tabKey.slice("viewer:".length);
    return state.viewerTabs.some((target) => getViewerTargetKey(target) === viewerKey);
  }
  if (tabKey.startsWith("documentPreview:")) {
    const key = tabKey.slice("documentPreview:".length);
    return state.documentPreviewTabs.some((preview) => preview.key === key);
  }
  if (tabKey.startsWith("web:")) {
    const url = tabKey.slice("web:".length);
    return state.webPreviews.some((preview) => preview.url === url);
  }
  if (tabKey.startsWith("skill:")) {
    const id = tabKey.slice("skill:".length);
    return state.skillTabs.some((skill) => skill.id === id);
  }
  return false;
}

function prunePinnedTabKeys(state: ViewersState): string[] {
  if (state.pinnedRightSidebarTabKeys.length === 0) {
    return state.pinnedRightSidebarTabKeys;
  }
  const filtered = state.pinnedRightSidebarTabKeys.filter(
    (key) => key !== "overview" && isKnownDynamicTabKey(state, key),
  );
  return filtered.length === state.pinnedRightSidebarTabKeys.length
    ? state.pinnedRightSidebarTabKeys
    : filtered;
}

function hasAnyOpenNonOverviewTab(state: ViewersState): boolean {
  return Boolean(
    state.activeSourceDetail ||
      state.viewPreviews.length > 0 ||
      state.planningPreviews.length > 0 ||
      state.viewerTabs.length > 0 ||
      state.documentPreviewTabs.length > 0 ||
      state.webPreviews.length > 0 ||
      state.skillTabs.length > 0,
  );
}

function firstFallbackTab(state: ViewersState): RightSidebarTabKey {
  if (state.viewPreviews.length > 0) return "viewPreview";
  if (state.documentPreviewTabs.length > 0) return "documentPreview";
  if (state.viewerTabs.length > 0) return "viewer";
  if (state.activeSourceDetail) return "sourceDetail";
  if (state.planningPreviews.length > 0) return "planningPreview";
  if (state.webPreviews.length > 0) return "web";
  if (state.skillTabs.length > 0) return "skill";
  return "overview";
}

export function snapshotRightSidebarWorkspace(
  state: ViewersState,
): RightSidebarWorkspaceSnapshot {
  return {
    rightSidebarOpen: state.rightSidebarOpen,
    rightSidebarOpenTab: state.rightSidebarOpenTab,
    activeSourceDetail: state.activeSourceDetail,
    planningPreviews: state.planningPreviews,
    webPreviews: state.webPreviews,
    webPreviewRefreshRevision: Object.fromEntries(state.webPreviewRefreshRevisionByUrl.entries()),
    activeWebPreviewUrl: state.activeWebPreviewUrl,
    activeViewerKey: state.activeViewerKey,
    activePlanningPreviewNodeId: state.activePlanningPreviewNodeId,
    skillTabs: state.skillTabs,
    activeSkillId: state.activeSkillId,
    viewerTabs: state.viewerTabs,
    documentPreviewTabs: state.documentPreviewTabs,
    activeDocumentPreviewKey: state.activeDocumentPreviewKey,
    viewPreviews: state.viewPreviews,
    activeViewPreviewKey: state.activeViewPreviewKey,
    pinnedRightSidebarTabKeys: state.pinnedRightSidebarTabKeys,
    overviewTabHidden: state.overviewTabHidden,
  };
}

export function restoreRightSidebarWorkspace(
  saved: RightSidebarWorkspaceSnapshot,
): Omit<ViewersState, "rightSidebarByChatId"> {
  const snapshot = currentWorkspace(saved);
  return {
    rightSidebarOpen: snapshot.rightSidebarOpen,
    rightSidebarOpenTab: snapshot.rightSidebarOpenTab,
    activeSourceDetail: snapshot.activeSourceDetail,
    planningPreviews: snapshot.planningPreviews,
    webPreviews: snapshot.webPreviews,
    webPreviewRefreshRevisionByUrl: new Map(
      Object.entries(snapshot.webPreviewRefreshRevision || {}),
    ),
    activeWebPreviewUrl: snapshot.activeWebPreviewUrl,
    activeViewerKey: snapshot.activeViewerKey,
    activePlanningPreviewNodeId: snapshot.activePlanningPreviewNodeId,
    skillTabs: snapshot.skillTabs,
    activeSkillId: snapshot.activeSkillId,
    viewerTabs: snapshot.viewerTabs,
    documentPreviewTabs: snapshot.documentPreviewTabs,
    activeDocumentPreviewKey: snapshot.activeDocumentPreviewKey,
    viewPreviews: snapshot.viewPreviews,
    activeViewPreviewKey: snapshot.activeViewPreviewKey,
    pinnedRightSidebarTabKeys: snapshot.pinnedRightSidebarTabKeys || [],
    overviewTabHidden: Boolean(snapshot.overviewTabHidden),
  };
}

export function createEmptyRightSidebarFields(
  keepStableFrom?: Pick<ViewersState, "rightSidebarOpen" | "rightSidebarOpenTab">,
): Omit<ViewersState, "rightSidebarByChatId"> {
  const stableTab =
    keepStableFrom?.rightSidebarOpenTab === "overview" ||
    keepStableFrom?.rightSidebarOpenTab === "debug"
      ? keepStableFrom.rightSidebarOpenTab
      : null;
  return {
    viewPreviews: [],
    activeViewPreviewKey: "",
    rightSidebarOpen: Boolean(keepStableFrom?.rightSidebarOpen),
    rightSidebarOpenTab: stableTab,
    activeSourceDetail: null,
    planningPreviews: [],
    webPreviews: [],
    webPreviewRefreshRevisionByUrl: new Map(),
    activeWebPreviewUrl: "",
    activeViewerKey: "",
    activePlanningPreviewNodeId: "",
    skillTabs: [],
    activeSkillId: "",
    viewerTabs: [],
    documentPreviewTabs: [],
    activeDocumentPreviewKey: "",
    pinnedRightSidebarTabKeys: [],
    overviewTabHidden: false,
  };
}

export function switchRightSidebarChat(
  state: ViewersState,
  fromChatId: string,
  toChatId: string,
): Partial<ViewersState> {
  const sourceChatId = String(fromChatId || "").trim();
  const targetChatId = String(toChatId || "").trim();
  if (sourceChatId === targetChatId) return {};

  let nextWorkspaces = state.rightSidebarByChatId;
  if (sourceChatId) {
    nextWorkspaces = {
      ...nextWorkspaces,
      [sourceChatId]: snapshotRightSidebarWorkspace(state),
    };
    persistRightSidebarWorkspaces(nextWorkspaces);
  }

  if (targetChatId && nextWorkspaces[targetChatId]) {
    return {
      ...restoreRightSidebarWorkspace(nextWorkspaces[targetChatId]),
      rightSidebarByChatId: nextWorkspaces,
    };
  }

  if (sourceChatId) {
    return {
      ...createEmptyRightSidebarFields(state),
      rightSidebarByChatId: nextWorkspaces,
    };
  }

  return {
    rightSidebarByChatId: nextWorkspaces,
  };
}

export function deleteRightSidebarChatWorkspace(
  state: ViewersState,
  chatId: string,
): Partial<ViewersState> {
  const normalized = String(chatId || "").trim();
  if (!normalized || !state.rightSidebarByChatId[normalized]) return {};
  const nextWorkspaces = { ...state.rightSidebarByChatId };
  delete nextWorkspaces[normalized];
  persistRightSidebarWorkspaces(nextWorkspaces);
  return { rightSidebarByChatId: nextWorkspaces };
}

function finalizeViewersState<S extends ViewersState & { chatId?: string }>(
  state: S,
  next: S,
): S {
  const pinnedRightSidebarTabKeys = prunePinnedTabKeys(next);
  const adjusted = pinnedRightSidebarTabKeys === next.pinnedRightSidebarTabKeys
    ? next
    : { ...next, pinnedRightSidebarTabKeys };
  const chatId = String(state.chatId || "").trim();
  if (!chatId) return adjusted;
  const nextWorkspaces = {
    ...adjusted.rightSidebarByChatId,
    [chatId]: snapshotRightSidebarWorkspace(adjusted),
  };
  persistRightSidebarWorkspaces(nextWorkspaces);
  return {
    ...adjusted,
    rightSidebarByChatId: nextWorkspaces,
  };
}

export function createInitialViewersState(): ViewersState {
  return {
    viewPreviews: [],
    activeViewPreviewKey: "",
    rightSidebarOpen: false,
    rightSidebarOpenTab: null,
    activeSourceDetail: null,
    planningPreviews: [],
    webPreviews: [],
    webPreviewRefreshRevisionByUrl: new Map(),
    activeWebPreviewUrl: "",
    activeViewerKey: "",
    activePlanningPreviewNodeId: "",
    skillTabs: [],
    activeSkillId: "",
    viewerTabs: [],
    documentPreviewTabs: [],
    activeDocumentPreviewKey: "",
    pinnedRightSidebarTabKeys: [],
    overviewTabHidden: false,
    rightSidebarByChatId: readPersistedRightSidebarWorkspaces(),
  };
}

export function reduceViewersState<S extends ViewersState>(state: S, action: ViewersAction): S;
export function reduceViewersState<S extends ViewersState>(state: S, action: { type: string }): S | null;
export function reduceViewersState<S extends ViewersState>(state: S, input: { type: string }): S | null {
  const action = input as ViewersAction;
  switch (action.type) {
    case "OPEN_VIEW_PREVIEW":
    case "UPDATE_VIEW_PREVIEW": {
      const index = state.viewPreviews.findIndex(preview => preview.key === action.preview.key);
      if (action.type === "UPDATE_VIEW_PREVIEW" && index < 0) return state;
      const viewPreviews = index < 0 ? [...state.viewPreviews, action.preview]
        : state.viewPreviews.map((preview, i) => i === index ? action.preview : preview);
      return finalizeViewersState(state, { ...state, viewPreviews, ...(action.type === "OPEN_VIEW_PREVIEW" ? {
        activeViewPreviewKey: action.preview.key, rightSidebarOpen: true, rightSidebarOpenTab: "viewPreview" as const,
      } : {}) });
    }
    case "ACTIVATE_VIEW_PREVIEW":
      return state.viewPreviews.some(preview => preview.key === action.key)
        ? finalizeViewersState(state, { ...state, activeViewPreviewKey: action.key, rightSidebarOpen: true, rightSidebarOpenTab: "viewPreview" })
        : state;
    case "CLOSE_VIEW_PREVIEW": {
      const viewPreviews = state.viewPreviews.filter(preview => preview.key !== action.key);
      const activeViewPreviewKey = state.activeViewPreviewKey === action.key
        ? viewPreviews[viewPreviews.length - 1]?.key || "" : state.activeViewPreviewKey;
      return finalizeViewersState(state, { ...state, viewPreviews, activeViewPreviewKey,
        rightSidebarOpenTab: state.rightSidebarOpenTab === "viewPreview" && !activeViewPreviewKey
          ? "overview" : state.rightSidebarOpenTab });
    }
    case "OPEN_DOCUMENT_PREVIEW": {
      if (isDesktopAppMode()) return state;
      const previews = state.documentPreviewTabs;
      const index = previews.findIndex((preview) => preview.key === action.preview.key);
      const documentPreviewTabs = index < 0
        ? [...previews, action.preview]
        : previews.map((preview, i) => i === index ? action.preview : preview);
      return finalizeViewersState(state, { ...state, documentPreviewTabs, activeDocumentPreviewKey: action.preview.key,
        rightSidebarOpen: true, rightSidebarOpenTab: "documentPreview" });
    }
    case "ACTIVATE_DOCUMENT_PREVIEW":
      return !isDesktopAppMode() && state.documentPreviewTabs.some((preview) => preview.key === action.key)
        ? finalizeViewersState(state, { ...state, activeDocumentPreviewKey: action.key, rightSidebarOpen: true, rightSidebarOpenTab: "documentPreview" })
        : state;
    case "CLOSE_DOCUMENT_PREVIEW": {
      const closed = state.documentPreviewTabs.find((preview) => preview.key === action.key);
      if (!closed) return state;
      const documentPreviewTabs = state.documentPreviewTabs.filter((preview) => preview.key !== action.key);
      const wasActive = state.activeDocumentPreviewKey === action.key;
      const activeDocumentPreviewKey = wasActive
        ? documentPreviewTabs[documentPreviewTabs.length - 1]?.key || ""
        : state.activeDocumentPreviewKey;
      const originalKey = getViewerTargetKey(closed.target);
      const originalExists = state.viewerTabs.some((target) => getViewerTargetKey(target) === originalKey);
      const returnToFile = wasActive && state.rightSidebarOpenTab === "documentPreview" && !activeDocumentPreviewKey;
      return finalizeViewersState(state, { ...state, documentPreviewTabs, activeDocumentPreviewKey,
        ...(returnToFile ? {
          rightSidebarOpenTab: originalExists ? "viewer" as const : "overview" as const,
          activeViewerKey: originalExists ? originalKey : state.activeViewerKey,
        } : {}) });
    }
    case "REFRESH_WEB_PREVIEW": {
      if (!state.webPreviews.some((preview) => preview.url === action.url)) {
        return state;
      }
      const nextRevisions = new Map(state.webPreviewRefreshRevisionByUrl);
      nextRevisions.set(
        action.url,
        (nextRevisions.get(action.url) ?? 0) + 1,
      );
      return finalizeViewersState(state, { ...state, webPreviewRefreshRevisionByUrl: nextRevisions });
    }
    case "CLOSE_WEB_PREVIEW": {
      if (!state.webPreviews.some((preview) => preview.url === action.url)) {
        return state;
      }
      const webPreviews = state.webPreviews.filter(
        (preview) => preview.url !== action.url,
      );
      const webPreviewRefreshRevisionByUrl = new Map(
        state.webPreviewRefreshRevisionByUrl,
      );
      webPreviewRefreshRevisionByUrl.delete(action.url);
      const wasActive = state.activeWebPreviewUrl === action.url;
      return finalizeViewersState(state, {
        ...state,
        webPreviews,
        webPreviewRefreshRevisionByUrl,
        activeWebPreviewUrl: wasActive
          ? webPreviews[webPreviews.length - 1]?.url || ""
          : state.activeWebPreviewUrl,
        rightSidebarOpenTab:
          wasActive && webPreviews.length === 0 && state.rightSidebarOpenTab === "web"
            ? "overview"
            : state.rightSidebarOpenTab,
      });
    }
    case "OPEN_RIGHT_SIDEBAR": {
      const hasViewerTarget = Object.prototype.hasOwnProperty.call(action, "viewerTarget");
      const hasSourceDetail = Object.prototype.hasOwnProperty.call(action, "sourceDetail");
      const hasPlanningPreview = Object.prototype.hasOwnProperty.call(action, "planningPreview");
      const hasWebPreview = Object.prototype.hasOwnProperty.call(action, "webPreview");
      const hasActiveWebPreviewUrl = Object.prototype.hasOwnProperty.call(
        action,
        "activeWebPreviewUrl",
      );
      const removeViewerKey = Object.prototype.hasOwnProperty.call(action, "removeViewerKey")
        ? action.removeViewerKey
        : undefined;
      const removePlanningPreviewNodeId = Object.prototype.hasOwnProperty.call(action, "removePlanningPreviewNodeId")
        ? action.removePlanningPreviewNodeId
        : undefined;
      const removeWebPreviewUrl = Object.prototype.hasOwnProperty.call(action, "removeWebPreviewUrl")
        ? action.removeWebPreviewUrl
        : undefined;
      const hasActiveViewerKey = Object.prototype.hasOwnProperty.call(
        action,
        "activeViewerKey",
      );
      const hasActivePlanningPreviewNodeId = Object.prototype.hasOwnProperty.call(
        action,
        "activePlanningPreviewNodeId",
      );
      const hasSkillPreview = Object.prototype.hasOwnProperty.call(action, "skillPreview");
      const removeSkillId = Object.prototype.hasOwnProperty.call(action, "removeSkillId")
        ? action.removeSkillId
        : undefined;
      const hasActiveSkillId = Object.prototype.hasOwnProperty.call(action, "activeSkillId");
      let nextViewerTabs = state.viewerTabs;
      if (removeViewerKey) {
        nextViewerTabs = nextViewerTabs.filter(
          (target) => getViewerTargetKey(target) !== removeViewerKey,
        );
      } else {
        const incomingTarget = hasViewerTarget ? action.viewerTarget : undefined;
        if (incomingTarget) {
          const incomingKey = getViewerTargetKey(incomingTarget);
          const existingIndex = nextViewerTabs.findIndex(
            (target) => getViewerTargetKey(target) === incomingKey,
          );
          if (existingIndex >= 0) {
            nextViewerTabs = [...nextViewerTabs];
            nextViewerTabs[existingIndex] = incomingTarget;
          } else {
            nextViewerTabs = [...nextViewerTabs, incomingTarget];
          }
        } else if (hasViewerTarget) {
          nextViewerTabs = [];
        }
      }
      let nextActiveViewerKey = state.activeViewerKey;
      if (removeViewerKey) {
        if (nextActiveViewerKey === removeViewerKey) {
          const lastTarget = nextViewerTabs[nextViewerTabs.length - 1];
          nextActiveViewerKey = lastTarget ? getViewerTargetKey(lastTarget) : "";
        }
      } else {
        const incomingTarget = hasViewerTarget ? action.viewerTarget : undefined;
        if (incomingTarget) {
          nextActiveViewerKey = getViewerTargetKey(incomingTarget);
        } else if (hasActiveViewerKey) {
          nextActiveViewerKey = String(action.activeViewerKey || "");
        }
      }
      let nextPlanningPreviews = state.planningPreviews;
      if (removePlanningPreviewNodeId) {
        nextPlanningPreviews = nextPlanningPreviews.filter(
          (p) => p.nodeId !== removePlanningPreviewNodeId,
        );
      } else {
        const incomingPlanning = hasPlanningPreview ? action.planningPreview : undefined;
        if (incomingPlanning) {
          const existingIndex = nextPlanningPreviews.findIndex(
            (p) => p.nodeId === incomingPlanning.nodeId,
          );
          if (existingIndex >= 0) {
            nextPlanningPreviews = nextPlanningPreviews
              .filter((_, i) => i !== existingIndex)
              .concat(incomingPlanning);
          } else {
            nextPlanningPreviews = [...nextPlanningPreviews, incomingPlanning];
          }
        } else if (hasPlanningPreview) {
          nextPlanningPreviews = [];
        }
      }
      let nextActivePlanningPreviewNodeId = state.activePlanningPreviewNodeId;
      if (removePlanningPreviewNodeId) {
        if (nextActivePlanningPreviewNodeId === removePlanningPreviewNodeId) {
          nextActivePlanningPreviewNodeId =
            nextPlanningPreviews[nextPlanningPreviews.length - 1]?.nodeId || "";
        }
      } else {
        const incomingPlanning = hasPlanningPreview ? action.planningPreview : undefined;
        if (incomingPlanning) {
          nextActivePlanningPreviewNodeId = incomingPlanning.nodeId;
        } else if (hasActivePlanningPreviewNodeId) {
          nextActivePlanningPreviewNodeId = String(action.activePlanningPreviewNodeId || "");
        }
      }
      let nextWebPreviews = state.webPreviews;
      let nextActiveWebPreviewUrl = state.activeWebPreviewUrl;
      let nextWebPreviewRefreshRevisionByUrl =
        state.webPreviewRefreshRevisionByUrl;
      if (removeWebPreviewUrl) {
        nextWebPreviews = nextWebPreviews.filter(
          (preview) => preview.url !== removeWebPreviewUrl,
        );
        if (nextWebPreviewRefreshRevisionByUrl.has(removeWebPreviewUrl)) {
          nextWebPreviewRefreshRevisionByUrl = new Map(
            nextWebPreviewRefreshRevisionByUrl,
          );
          nextWebPreviewRefreshRevisionByUrl.delete(removeWebPreviewUrl);
        }
        if (nextActiveWebPreviewUrl === removeWebPreviewUrl) {
          nextActiveWebPreviewUrl =
            nextWebPreviews[nextWebPreviews.length - 1]?.url || "";
        }
      } else {
        const incomingWebPreview = hasWebPreview
          ? action.webPreview
          : undefined;
        if (incomingWebPreview) {
          const existingIndex = nextWebPreviews.findIndex(
            (preview) => preview.url === incomingWebPreview.url,
          );
          if (existingIndex >= 0) {
            nextWebPreviews = [...nextWebPreviews];
            nextWebPreviews[existingIndex] = incomingWebPreview;
          } else {
            nextWebPreviews = [...nextWebPreviews, incomingWebPreview];
          }
          nextActiveWebPreviewUrl = incomingWebPreview.url;
        } else if (hasWebPreview) {
          nextWebPreviews = [];
          nextActiveWebPreviewUrl = "";
        }
      }
      if (hasActiveWebPreviewUrl) {
        const requestedActiveUrl = String(action.activeWebPreviewUrl || "");
        nextActiveWebPreviewUrl = nextWebPreviews.some(
          (preview) => preview.url === requestedActiveUrl,
        )
          ? requestedActiveUrl
          : nextActiveWebPreviewUrl;
      }
      let nextSkillTabs = state.skillTabs;
      let nextActiveSkillId = state.activeSkillId;
      if (removeSkillId) {
        nextSkillTabs = nextSkillTabs.filter((s) => s.id !== removeSkillId);
        if (nextActiveSkillId === removeSkillId) {
          nextActiveSkillId = nextSkillTabs[nextSkillTabs.length - 1]?.id || "";
        }
      } else {
        const incomingSkillPreview = hasSkillPreview ? action.skillPreview : undefined;
        if (incomingSkillPreview) {
          const existingIndex = nextSkillTabs.findIndex(
            (s) => s.id === incomingSkillPreview.id,
          );
          if (existingIndex >= 0) {
            nextSkillTabs = [...nextSkillTabs];
            nextSkillTabs[existingIndex] = incomingSkillPreview;
          } else {
            nextSkillTabs = [...nextSkillTabs, incomingSkillPreview];
          }
          nextActiveSkillId = incomingSkillPreview.id;
        } else if (hasSkillPreview) {
          nextSkillTabs = [];
          nextActiveSkillId = "";
        }
      }
      if (hasActiveSkillId) {
        const requestedActiveKey = String(action.activeSkillId || "");
        if (nextSkillTabs.some((s) => s.id === requestedActiveKey)) {
          nextActiveSkillId = requestedActiveKey;
        }
      }
      return finalizeViewersState(state, {
        ...state,
        rightSidebarOpen: true,
        rightSidebarOpenTab: action.tab ?? null,
        overviewTabHidden: action.tab === "overview" ? false : state.overviewTabHidden,
        viewerTabs: nextViewerTabs,
        planningPreviews: nextPlanningPreviews,
        webPreviews: nextWebPreviews,
        webPreviewRefreshRevisionByUrl:
          nextWebPreviewRefreshRevisionByUrl,
        activeWebPreviewUrl: nextActiveWebPreviewUrl,
        activeSourceDetail: hasSourceDetail
          ? action.sourceDetail ?? null
          : state.activeSourceDetail,
        activeViewerKey: nextActiveViewerKey,
        activePlanningPreviewNodeId: nextActivePlanningPreviewNodeId,
        skillTabs: nextSkillTabs,
        activeSkillId: nextActiveSkillId,
      });
    }
    case "CLOSE_RIGHT_SIDEBAR":
      return finalizeViewersState(state, {
        ...state,
        rightSidebarOpen: false,
        rightSidebarOpenTab: null,
        activeSourceDetail: null,
      });
    case "TOGGLE_PIN_RIGHT_SIDEBAR_TAB": {
      const tabKey = String(action.tabKey || "").trim();
      if (!tabKey || tabKey === "overview") return state;
      const exists = state.pinnedRightSidebarTabKeys.includes(tabKey);
      const pinnedRightSidebarTabKeys = exists
        ? state.pinnedRightSidebarTabKeys.filter((key) => key !== tabKey)
        : [...state.pinnedRightSidebarTabKeys, tabKey];
      return finalizeViewersState(state, { ...state, pinnedRightSidebarTabKeys });
    }
    case "CLOSE_OTHER_RIGHT_SIDEBAR_TABS": {
      const keepSet = new Set<string>([
        action.keepTabKey,
        ...state.pinnedRightSidebarTabKeys,
        ...(action.protectedTabKeys || []),
      ]);
      const viewPreviews = state.viewPreviews.filter((preview) =>
        keepSet.has(`viewPreview:${preview.key}`),
      );
      const documentPreviewTabs = state.documentPreviewTabs.filter((preview) =>
        keepSet.has(`documentPreview:${preview.key}`),
      );
      const viewerTabs = state.viewerTabs.filter((target) =>
        keepSet.has(`viewer:${getViewerTargetKey(target)}`),
      );
      const planningPreviews = state.planningPreviews.filter((preview) =>
        keepSet.has(`planningPreview:${preview.nodeId}`),
      );
      const webPreviews = state.webPreviews.filter((preview) =>
        keepSet.has(`web:${preview.url}`),
      );
      const skillTabs = state.skillTabs.filter((skill) =>
        keepSet.has(`skill:${skill.id}`),
      );
      const activeSourceDetail = keepSet.has("sourceDetail")
        ? state.activeSourceDetail
        : null;
      const webPreviewRefreshRevisionByUrl = new Map<string, number>();
      for (const preview of webPreviews) {
        const rev = state.webPreviewRefreshRevisionByUrl.get(preview.url);
        if (rev !== undefined) {
          webPreviewRefreshRevisionByUrl.set(preview.url, rev);
        }
      }
      const nextActiveViewPreviewKey = viewPreviews.some(
        (preview) => preview.key === state.activeViewPreviewKey,
      )
        ? state.activeViewPreviewKey
        : viewPreviews[viewPreviews.length - 1]?.key || "";
      const nextActiveDocumentPreviewKey = documentPreviewTabs.some(
        (preview) => preview.key === state.activeDocumentPreviewKey,
      )
        ? state.activeDocumentPreviewKey
        : documentPreviewTabs[documentPreviewTabs.length - 1]?.key || "";
      const nextActiveViewerKey = viewerTabs.some(
        (target) => getViewerTargetKey(target) === state.activeViewerKey,
      )
        ? state.activeViewerKey
        : viewerTabs.length > 0
          ? getViewerTargetKey(viewerTabs[viewerTabs.length - 1])
          : "";
      const nextActivePlanningPreviewNodeId = planningPreviews.some(
        (preview) => preview.nodeId === state.activePlanningPreviewNodeId,
      )
        ? state.activePlanningPreviewNodeId
        : planningPreviews[planningPreviews.length - 1]?.nodeId || "";
      const nextActiveWebPreviewUrl = webPreviews.some(
        (preview) => preview.url === state.activeWebPreviewUrl,
      )
        ? state.activeWebPreviewUrl
        : webPreviews[webPreviews.length - 1]?.url || "";
      const nextActiveSkillId = skillTabs.some(
        (skill) => skill.id === state.activeSkillId,
      )
        ? state.activeSkillId
        : skillTabs[skillTabs.length - 1]?.id || "";
      const nextTabForKeep = (): RightSidebarTabKey => {
        if (action.keepTabKey.startsWith("viewPreview:") && viewPreviews.length > 0) return "viewPreview";
        if (action.keepTabKey.startsWith("documentPreview:") && documentPreviewTabs.length > 0) return "documentPreview";
        if (action.keepTabKey.startsWith("viewer:") && viewerTabs.length > 0) return "viewer";
        if (action.keepTabKey === "sourceDetail" && activeSourceDetail) return "sourceDetail";
        if (action.keepTabKey.startsWith("planningPreview:") && planningPreviews.length > 0) return "planningPreview";
        if (action.keepTabKey.startsWith("web:") && webPreviews.length > 0) return "web";
        if (action.keepTabKey.startsWith("skill:") && skillTabs.length > 0) return "skill";
        if (action.keepTabKey === "btw") return "btw";
        return "overview";
      };
      const nextState: S = {
        ...state,
        viewPreviews,
        activeViewPreviewKey: nextActiveViewPreviewKey,
        documentPreviewTabs,
        activeDocumentPreviewKey: nextActiveDocumentPreviewKey,
        viewerTabs,
        activeViewerKey: nextActiveViewerKey,
        planningPreviews,
        activePlanningPreviewNodeId: nextActivePlanningPreviewNodeId,
        webPreviews,
        webPreviewRefreshRevisionByUrl,
        activeWebPreviewUrl: nextActiveWebPreviewUrl,
        skillTabs,
        activeSkillId: nextActiveSkillId,
        activeSourceDetail,
        rightSidebarOpen: true,
        rightSidebarOpenTab: nextTabForKeep(),
      };
      return finalizeViewersState(state, nextState);
    }
    case "SET_RIGHT_SIDEBAR_OVERVIEW_HIDDEN": {
      const hidden = Boolean(action.hidden);
      if (state.overviewTabHidden === hidden) return state;
      const nextTab = hidden
        ? state.rightSidebarOpenTab === "overview" || state.rightSidebarOpenTab === null
          ? hasAnyOpenNonOverviewTab(state)
            ? firstFallbackTab(state)
            : state.rightSidebarOpenTab
          : state.rightSidebarOpenTab
        : "overview";
      return finalizeViewersState(state, {
        ...state,
        overviewTabHidden: hidden,
        rightSidebarOpenTab: nextTab,
      });
    }
    default: return null;
  }
}
