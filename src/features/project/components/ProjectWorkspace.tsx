import React from "react";
import { Dropdown, Select, Spin } from "antd";
import type { Chat } from "@/features/chats/lib/chatState";
import "./ProjectWorkspace.module.css";
import { FileDiffView } from "@/features/project/components/FileDiffView";
import { ContentViewerPanel } from "@/features/viewers/components/ContentViewerPanel";
import {
  buildFileViewerTarget,
  type FileViewerTarget,
} from "@/features/viewers/lib/viewerTarget";
import {
  getProjectChanges,
  getProjectDiff,
  getProjectTree,
  ApiError,
  type ProjectChangeItem,
  type ProjectChangeRun,
  type ProjectDiffResponse,
  type ProjectTreeEntry,
  type ProjectTreeResponse,
} from "@/shared/data";
import { useI18n } from "@/shared/i18n";
import { FileIcon } from "@/shared/components/file-icon";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { UiButton } from "@/shared/ui/UiButton";
import { usePanelResize } from "@/shared/ui/usePanelResize";
import type { ProjectRouteState, ProjectView } from "@/features/project/lib/projectRoute";
import {
  projectRefreshVisible,
  resolveProjectInvalidation,
} from "@/features/project/lib/projectRefresh";
import {
  closeAllProjectTabs,
  closeOtherProjectTabs,
  closeProjectTab,
  closeProjectTabsToRight,
  openProjectTab,
  type ProjectTabCloseResult,
} from "@/features/project/lib/projectTabs";
import {
  PROJECT_TREE_ROW_HEIGHT,
  isSameStickyResult,
  resolveProjectStickyDirectories,
  type ProjectStickyResult,
  type StickyDirectoryItem,
  type StickyDirectoryMetric,
} from "@/features/project/lib/projectTreeSticky";

interface DirectoryState {
  loading: boolean;
  error: string;
  revision: string;
  entries: ProjectTreeEntry[];
  nextCursor: string;
}

export interface ProjectWorkspaceProps {
  agentKey: string;
  agentName?: string;
  chats?: Chat[];
  chatListError?: string;
  chatId?: string;
  runId?: string;
  path?: string;
  openFiles?: string[];
  view?: ProjectView;
  polling?: boolean;
  invalidationKey?: string | number;
  invalidationPaths?: string[];
  onStateChange?: (state: ProjectRouteState) => void;
  onOpenFullPage?: (state: ProjectRouteState) => void;
}

const PAGE_LIMIT = 200;
const MAX_TREE_PAGE_BATCH = 5;
const CHANGE_LIMIT = 1000;
const MAX_CHANGE_PAGES = 20;
// 文件名搜索需要整棵工作区的文件清单；跳过这两个目录，避免大仓库首次搜索卡住。
const SEARCH_SKIP_DIRECTORIES = new Set(["node_modules", ".git"]);
const SEARCH_INDEX_CONCURRENCY = 4;
const SEARCH_INDEX_MAX_FILES = 20000;
const SEARCH_RESULT_LIMIT = 300;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error || "Unknown error");
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

function parentDirectoryPath(path: string): string {
  const parts = path.split("/").filter(Boolean);
  parts.pop();
  return parts.join("/");
}

function displayChat(chat: Chat): string {
  return String(chat.chatName || chat.chatId || "").trim();
}

const ProjectTreeEntryIcon: React.FC<{
  entry: ProjectTreeEntry;
  expanded?: boolean;
}> = ({ entry, expanded = false }) => {
  if (entry.kind === "directory") {
    return (
      <MaterialIcon
        name={expanded ? "folder_open_fill" : "folder_fill"}
        className="tw:text-yellow-400"
      />
    );
  }
  if (entry.kind === "symlink") {
    return <MaterialIcon name="git_fork" />;
  }
  return <FileIcon filename={entry.name} size={16} />;
};

interface ProjectTreeStickyOverlayProps {
  scrollRef: React.RefObject<HTMLDivElement | null>;
  directories: Record<string, DirectoryState>;
  expanded: Set<string>;
  changeByPath: Map<string, ProjectChangeItem>;
  showHidden: boolean;
  disabled: boolean;
  onCollapseDirectory: (entry: ProjectTreeEntry, item: StickyDirectoryItem) => void;
  onJumpToDirectory: (item: StickyDirectoryItem) => void;
}

const EMPTY_STICKY_RESULT: ProjectStickyResult = { items: [], height: 0 };

const ProjectTreeStickyOverlay: React.FC<ProjectTreeStickyOverlayProps> = ({
  scrollRef,
  directories,
  expanded,
  changeByPath,
  showHidden,
  disabled,
  onCollapseDirectory,
  onJumpToDirectory,
}) => {
  const { t } = useI18n();
  const [sticky, setSticky] = React.useState<ProjectStickyResult>(EMPTY_STICKY_RESULT);
  const disabledRef = React.useRef(disabled);
  disabledRef.current = disabled;

  const recompute = React.useCallback(() => {
    const scrollEl = scrollRef.current;
    if (disabledRef.current || !scrollEl) {
      setSticky((current) => (isSameStickyResult(current, EMPTY_STICKY_RESULT) ? current : EMPTY_STICKY_RESULT));
      return;
    }
    const scrollTop = scrollEl.scrollTop;
    const viewportHeight = scrollEl.clientHeight;
    if (scrollTop <= 0 || viewportHeight <= 0) {
      setSticky((current) => (isSameStickyResult(current, EMPTY_STICKY_RESULT) ? current : EMPTY_STICKY_RESULT));
      return;
    }
    const scrollRect = scrollEl.getBoundingClientRect();
    const groups = scrollEl.querySelectorAll<HTMLElement>(".project-tree-group");
    const metrics: StickyDirectoryMetric[] = [];
    groups.forEach((group) => {
      const dirPath = group.dataset.dirPath;
      if (!dirPath) return;
      const depth = Number(group.dataset.dirDepth || 0);
      const rect = group.getBoundingClientRect();
      metrics.push({
        path: dirPath,
        depth: Number.isFinite(depth) ? depth : 0,
        top: rect.top - scrollRect.top + scrollTop,
        bottom: rect.bottom - scrollRect.top + scrollTop,
      });
    });
    const next = resolveProjectStickyDirectories({
      metrics,
      scrollTop,
      viewportHeight,
    });
    setSticky((current) => (isSameStickyResult(current, next) ? current : next));
  }, [scrollRef]);

  React.useEffect(() => {
    const scrollEl = scrollRef.current;
    if (!scrollEl) return undefined;
    let rafId: number | null = null;
    const schedule = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        recompute();
      });
    };
    scrollEl.addEventListener("scroll", schedule, { passive: true });
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(schedule);
      observer.observe(scrollEl);
    }
    return () => {
      scrollEl.removeEventListener("scroll", schedule);
      observer?.disconnect();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [recompute, scrollRef]);

  React.useLayoutEffect(() => {
    recompute();
  }, [directories, disabled, expanded, recompute, showHidden]);

  if (disabled || sticky.items.length === 0 || sticky.height <= 0) {
    return null;
  }

  return (
    <div className="project-tree-sticky-anchor" aria-hidden={false}>
      <div
        className="project-tree-sticky"
        style={{ height: sticky.height }}
        role="region"
        aria-label={t("project.tree.toggle")}
      >
        {sticky.items.map((item, index) => {
          const parentPath = parentDirectoryPath(item.path);
          const entry = directories[parentPath]?.entries.find((candidate) => candidate.path === item.path);
          if (!entry) return null;
          const directoryChanged = Array.from(changeByPath.keys())
            .some((changedPath) => changedPath.startsWith(`${entry.path}/`));
          return (
            <div
              key={item.path}
              className="project-tree-sticky-row"
              style={{
                paddingLeft: 8 + item.depth * 16,
                top: item.top,
                zIndex: 100 - index,
              }}
              title={entry.path}
              data-sticky-path={entry.path}
            >
              <button
                type="button"
                className="project-tree-sticky-toggle"
                aria-label={t("project.tree.collapseDirectory", { name: entry.name })}
                onClick={() => onCollapseDirectory(entry, item)}
              >
                <MaterialIcon name="expand_more" />
              </button>
              <button
                type="button"
                className="project-tree-sticky-main"
                onClick={() => onJumpToDirectory(item)}
              >
                <ProjectTreeEntryIcon entry={entry} expanded />
                <span className="project-tree-name">{entry.name}</span>
                {directoryChanged ? <span className="project-tree-change-dot" aria-hidden /> : null}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};

function historyBadge(change?: ProjectChangeItem): string {
  if (!change) return "";
  if (change.changeType === "added") return "A";
  if (change.changeType === "deleted") return "D";
  return "M";
}

function buildProjectFileTarget(agentKey: string, path: string): FileViewerTarget {
  return buildFileViewerTarget({ agentKey, path }) as FileViewerTarget;
}

function highlightedName(name: string, needle: string): React.ReactNode {
  const index = needle ? name.toLowerCase().indexOf(needle) : -1;
  if (index < 0) return name;
  return (
    <>
      {name.slice(0, index)}
      <span className="project-search-match">{name.slice(index, index + needle.length)}</span>
      {name.slice(index + needle.length)}
    </>
  );
}

export const ProjectWorkspace: React.FC<ProjectWorkspaceProps> = ({
  agentKey,
  agentName,
  chats = [],
  chatListError,
  chatId,
  runId,
  path,
  openFiles,
  view = "content",
  polling = false,
  invalidationKey,
  invalidationPaths = [],
  onStateChange,
  onOpenFullPage,
}) => {
  const { t } = useI18n();
  const [workspaceName, setWorkspaceName] = React.useState("");
  const [directories, setDirectories] = React.useState<Record<string, DirectoryState>>({});
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set([""]));
  const [filter, setFilter] = React.useState("");
  const [showHidden, setShowHidden] = React.useState(false);
  const [filterMenuOpen, setFilterMenuOpen] = React.useState(false);
  const [searchFiles, setSearchFiles] = React.useState<ProjectTreeEntry[] | null>(null);
  const [searchState, setSearchState] = React.useState<"idle" | "loading" | "ready" | "error">("idle");
  const [searchError, setSearchError] = React.useState("");
  const [searchScanned, setSearchScanned] = React.useState(0);
  const [searchTruncated, setSearchTruncated] = React.useState(false);
  const showHiddenRef = React.useRef(showHidden);
  showHiddenRef.current = showHidden;
  const [selectedPath, setSelectedPath] = React.useState(path || "");
  const [openPaths, setOpenPaths] = React.useState<string[]>(() =>
    openProjectTab(Array.from(new Set(openFiles || [])), path || ""),
  );
  const [selectedChatId, setSelectedChatId] = React.useState(chatId || chats[0]?.chatId || "");
  const [selectedRunId, setSelectedRunId] = React.useState(runId || "");
  const [activeView, setActiveView] = React.useState<ProjectView>(view);
  const [runs, setRuns] = React.useState<ProjectChangeRun[]>([]);
  const [changes, setChanges] = React.useState<ProjectChangeItem[]>([]);
  const [changesLoading, setChangesLoading] = React.useState(false);
  const [changesError, setChangesError] = React.useState("");
  const [diff, setDiff] = React.useState<ProjectDiffResponse | null>(null);
  const [diffLoading, setDiffLoading] = React.useState(false);
  const [diffError, setDiffError] = React.useState("");
  const [previewVersion, setPreviewVersion] = React.useState(0);
  const [treeWidth, setTreeWidth] = React.useState(280);
  const [mobileTreeOpen, setMobileTreeOpen] = React.useState(true);
  const treeScrollRef = React.useRef<HTMLDivElement | null>(null);
  const requestGeneration = React.useRef(0);
  const treeControllers = React.useRef(new Map<string, AbortController>());
  const changesController = React.useRef<AbortController | null>(null);
  const searchController = React.useRef<AbortController | null>(null);
  const directoriesRef = React.useRef<Record<string, DirectoryState>>({});
  const selectedPathRef = React.useRef(selectedPath);
  const selectedRunIdRef = React.useRef(selectedRunId);
  const activeViewRef = React.useRef(activeView);
  const openPathsRef = React.useRef(openPaths);
  const changesRevisionRef = React.useRef("");
  directoriesRef.current = directories;
  selectedPathRef.current = selectedPath;
  selectedRunIdRef.current = selectedRunId;
  activeViewRef.current = activeView;
  openPathsRef.current = openPaths;

  const emitState = React.useCallback((patch: Partial<ProjectRouteState> = {}) => {
    onStateChange?.({
      agentKey,
      chatId: selectedChatId || undefined,
      runId: selectedRunId || undefined,
      path: selectedPath || undefined,
      openFiles: openPaths.length ? openPaths : undefined,
      view: activeView,
      ...patch,
    });
  }, [activeView, agentKey, onStateChange, openPaths, selectedChatId, selectedPath, selectedRunId]);

  const loadDirectory = React.useCallback(async (
    directoryPath: string,
    options: { append?: boolean; cursor?: string; quiet?: boolean; retried?: boolean } = {},
  ): Promise<void> => {
    const generation = requestGeneration.current;
    treeControllers.current.get(directoryPath)?.abort();
    const controller = new AbortController();
    treeControllers.current.set(directoryPath, controller);
    if (!options.quiet) {
      setDirectories((current) => ({
        ...current,
        [directoryPath]: {
          loading: true,
          error: "",
          revision: current[directoryPath]?.revision || "",
          entries: current[directoryPath]?.entries || [],
          nextCursor: current[directoryPath]?.nextCursor || "",
        },
      }));
    }
    let pageCount = 0;
    try {
      const previous = directoriesRef.current[directoryPath];
      const entries: ProjectTreeEntry[] = [];
      let data: ProjectTreeResponse;
      let cursor = options.cursor;
      let hasVisibleEntries: boolean;
      do {
        const response = await getProjectTree({
          agentKey,
          path: directoryPath || undefined,
          cursor: cursor || undefined,
          limit: PAGE_LIMIT,
        }, { signal: controller.signal });
        if (controller.signal.aborted || generation !== requestGeneration.current) return;
        data = response.data;
        if (!options.append && previous?.revision === data.revision) {
          setDirectories((current) => ({
            ...current,
            [directoryPath]: { ...current[directoryPath], loading: false, error: "" },
          }));
          return;
        }
        const pageEntries = Array.isArray(data.entries) ? data.entries : [];
        entries.push(...pageEntries);
        cursor = data.nextCursor;
        hasVisibleEntries = pageEntries.some((entry) => showHiddenRef.current || !entry.name.startsWith("."));
        pageCount += 1;
      } while (cursor && !hasVisibleEntries && pageCount < MAX_TREE_PAGE_BATCH);
      setWorkspaceName(data.workspaceName || agentName || agentKey);
      const currentSelectedPath = selectedPathRef.current;
      if (currentSelectedPath && parentDirectoryPath(currentSelectedPath) === directoryPath) {
        const before = previous?.entries.find((entry) => entry.path === currentSelectedPath);
        const after = entries.find((entry) => entry.path === currentSelectedPath);
        if (!before || !after || before.modifiedUnixMs !== after.modifiedUnixMs || before.sizeBytes !== after.sizeBytes) {
          setPreviewVersion((current) => current + 1);
        }
      }
      setDirectories((current) => ({
        ...current,
        [directoryPath]: {
          loading: false,
          error: "",
          revision: data.revision,
          entries: options.append
            ? [...(current[directoryPath]?.entries || []), ...entries]
            : entries,
          nextCursor: data.nextCursor || "",
        },
      }));
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) return;
      if (generation !== requestGeneration.current) return;
      if ((options.append || pageCount > 0) && !options.retried && error instanceof ApiError && error.status === 409) {
        void loadDirectory(directoryPath, { retried: true });
        return;
      }
      setDirectories((current) => ({
        ...current,
        [directoryPath]: {
          loading: false,
          error: errorMessage(error),
          revision: current[directoryPath]?.revision || "",
          entries: current[directoryPath]?.entries || [],
          nextCursor: "",
        },
      }));
    } finally {
      if (treeControllers.current.get(directoryPath) === controller) {
        treeControllers.current.delete(directoryPath);
      }
    }
  }, [agentKey, agentName]);

  const loadChanges = React.useCallback(async (quiet = false) => {
    if (!selectedChatId) {
      setRuns([]);
      setChanges([]);
      setSelectedRunId("");
      setChangesError("");
      return;
    }
    const generation = requestGeneration.current;
    changesController.current?.abort();
    const controller = new AbortController();
    changesController.current = controller;
    if (!quiet) setChangesLoading(true);
    setChangesError("");
    try {
      let cursor = "";
      let page = 0;
      let loadedRuns: ProjectChangeRun[] = [];
      const loadedItems: ProjectChangeItem[] = [];
      let loadedRevision = "";
      do {
        const response = await getProjectChanges({
          agentKey,
          chatId: selectedChatId,
          cursor: cursor || undefined,
          limit: CHANGE_LIMIT,
        }, { signal: controller.signal });
        if (generation !== requestGeneration.current) return;
        loadedRevision = response.data.revision;
        loadedRuns = Array.isArray(response.data.runs) ? response.data.runs : [];
        loadedItems.push(...(Array.isArray(response.data.items) ? response.data.items : []));
        cursor = response.data.nextCursor || "";
        page += 1;
      } while (cursor && page < MAX_CHANGE_PAGES);

      if (changesRevisionRef.current !== loadedRevision) {
        changesRevisionRef.current = loadedRevision;
        setRuns(loadedRuns);
        setChanges(loadedItems);
      }
      const preferredRun = selectedRunIdRef.current;
      const nextRun = preferredRun && loadedRuns.some((item) => item.runId === preferredRun)
        ? preferredRun
        : loadedRuns[0]?.runId || "";
      if (nextRun !== preferredRun) {
        setSelectedRunId(nextRun);
        onStateChange?.({
          agentKey,
          chatId: selectedChatId,
          runId: nextRun || undefined,
          path: selectedPathRef.current || undefined,
          openFiles: openPathsRef.current.length ? openPathsRef.current : undefined,
          view: activeViewRef.current,
        });
      }
    } catch (error) {
      if (isAbortError(error)) return;
      if (generation !== requestGeneration.current) return;
      setChangesError(errorMessage(error));
      setRuns([]);
      setChanges([]);
    } finally {
      if (changesController.current === controller) {
        changesController.current = null;
        if (generation === requestGeneration.current) setChangesLoading(false);
      }
    }
  }, [agentKey, onStateChange, selectedChatId]);

  // 文件名搜索要的是整棵工作区的文件清单：tree 接口按目录分页，这里广度优先遍历并缓存，
  // 只在首次搜索、切换 Agent 或收到失效通知后重建。
  const buildSearchIndex = React.useCallback(async () => {
    const generation = requestGeneration.current;
    searchController.current?.abort();
    const controller = new AbortController();
    searchController.current = controller;
    setSearchState("loading");
    setSearchError("");
    setSearchScanned(0);
    setSearchTruncated(false);
    const files: ProjectTreeEntry[] = [];
    const queue: string[] = [""];
    const visited = new Set<string>([""]);
    let truncated = false;
    const collect = async (directoryPath: string) => {
      let cursor: string | undefined;
      do {
        const response = await getProjectTree({
          agentKey,
          path: directoryPath || undefined,
          cursor,
          limit: PAGE_LIMIT,
        }, { signal: controller.signal });
        if (controller.signal.aborted || generation !== requestGeneration.current) return;
        for (const entry of response.data.entries) {
          if (entry.kind === "directory") {
            if (!entry.accessible || SEARCH_SKIP_DIRECTORIES.has(entry.name) || visited.has(entry.path)) continue;
            visited.add(entry.path);
            queue.push(entry.path);
            continue;
          }
          if (entry.targetKind === "directory" || entry.accessible === false) continue;
          files.push(entry);
        }
        cursor = response.data.nextCursor || undefined;
      } while (cursor);
    };
    try {
      while (queue.length) {
        const batch = queue.splice(0, SEARCH_INDEX_CONCURRENCY);
        await Promise.all(batch.map(collect));
        if (controller.signal.aborted || generation !== requestGeneration.current) return;
        setSearchScanned(visited.size);
        if (files.length >= SEARCH_INDEX_MAX_FILES) {
          truncated = true;
          break;
        }
      }
      if (controller.signal.aborted || generation !== requestGeneration.current) return;
      files.sort((left, right) => left.path.localeCompare(right.path));
      setSearchFiles(files);
      setSearchTruncated(truncated);
      setSearchState("ready");
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error) || generation !== requestGeneration.current) return;
      setSearchError(errorMessage(error));
      setSearchState("error");
    } finally {
      if (searchController.current === controller) searchController.current = null;
    }
  }, [agentKey]);

  const resetSearchIndex = React.useCallback(() => {
    searchController.current?.abort();
    searchController.current = null;
    setSearchFiles(null);
    setSearchState("idle");
    setSearchError("");
    setSearchScanned(0);
    setSearchTruncated(false);
  }, []);

  const refreshAll = React.useCallback(() => {
    const paths = Array.from(new Set(["", ...expanded]));
    paths.forEach((directoryPath) => void loadDirectory(directoryPath, { quiet: true }));
    void loadChanges(true);
  }, [expanded, loadChanges, loadDirectory]);

  React.useEffect(() => {
    treeControllers.current.forEach((controller) => controller.abort());
    treeControllers.current.clear();
    changesController.current?.abort();
    changesController.current = null;
    requestGeneration.current += 1;
    setDirectories({});
    directoriesRef.current = {};
    changesRevisionRef.current = "";
    setExpanded(new Set([""]));
    setWorkspaceName("");
    setSelectedPath(path || "");
    setOpenPaths(openProjectTab(Array.from(new Set(openFiles || [])), path || ""));
    setSelectedChatId(chatId || chats[0]?.chatId || "");
    setSelectedRunId(runId || "");
    setActiveView(view);
    setDiff(null);
    resetSearchIndex();
    void loadDirectory("");
    return () => {
      treeControllers.current.forEach((controller) => controller.abort());
      treeControllers.current.clear();
      changesController.current?.abort();
      changesController.current = null;
      searchController.current?.abort();
      searchController.current = null;
    };
  // Prop changes intentionally reset all agent-scoped state.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentKey]);

  React.useEffect(() => {
    setSelectedChatId(chatId || chats[0]?.chatId || "");
  }, [chatId, chats]);

  React.useEffect(() => {
    setSelectedRunId(runId || "");
  }, [runId]);

  React.useEffect(() => {
    changesRevisionRef.current = "";
    setRuns([]);
    setChanges([]);
    setDiff(null);
  }, [agentKey, selectedChatId]);

  React.useEffect(() => {
    setSelectedPath(path || "");
    setOpenPaths((current) => openProjectTab(
      openFiles ? Array.from(new Set(openFiles)) : current,
      path || "",
    ));
  }, [openFiles, path]);

  React.useEffect(() => {
    setActiveView(view);
  }, [view]);

  React.useEffect(() => {
    void loadChanges();
  }, [loadChanges]);

  React.useEffect(() => {
    if (invalidationKey === undefined) return;
    const invalidation = resolveProjectInvalidation(
      invalidationPaths,
      Object.keys(directories),
      selectedPath,
    );
    invalidation.directories.forEach((directoryPath) => {
      if (directoryPath === "" || directories[directoryPath]) {
        void loadDirectory(directoryPath, { quiet: true });
      }
    });
    void loadChanges(true);
    if (invalidation.selectedChanged) setPreviewVersion((current) => current + 1);
    // 文件清单可能已过期；正在搜索时由下面的 effect 立刻重建。
    resetSearchIndex();
  // invalidationKey is the event trigger; dependent callbacks must not retrigger it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invalidationKey]);

  const needle = filter.trim().toLowerCase();

  React.useEffect(() => {
    if (!needle || searchState !== "idle") return;
    void buildSearchIndex();
  }, [buildSearchIndex, needle, searchState]);

  React.useEffect(() => {
    if (!polling) return;
    const refreshVisible = () => {
      if (projectRefreshVisible(document.visibilityState)) refreshAll();
    };
    const interval = window.setInterval(refreshVisible, 5000);
    window.addEventListener("focus", refreshVisible);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshVisible);
    };
  }, [polling, refreshAll]);

  const selectedChange = React.useMemo(
    () => changes.find((item) => item.runId === selectedRunId && item.path === selectedPath),
    [changes, selectedPath, selectedRunId],
  );
  const changeByPath = React.useMemo(() => {
    const result = new Map<string, ProjectChangeItem>();
    changes.forEach((item) => {
      if (item.runId === selectedRunId) result.set(item.path, item);
    });
    return result;
  }, [changes, selectedRunId]);
  // 轮询会频繁重渲染，target 必须保持同一引用，否则内容面板每次都重新拉取文件。
  const selectedTarget = React.useMemo(
    () => buildProjectFileTarget(agentKey, selectedPath),
    [agentKey, selectedPath],
  );

  React.useEffect(() => {
    setDiff(null);
    setDiffError("");
    if (activeView !== "diff" || !selectedPath || !selectedChatId || !selectedRunId || !selectedChange) return;
    const controller = new AbortController();
    setDiffLoading(true);
    void getProjectDiff({
      agentKey,
      chatId: selectedChatId,
      runId: selectedRunId,
      path: selectedPath,
    }, { signal: controller.signal })
      .then((response) => {
        if (!controller.signal.aborted) setDiff(response.data);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setDiffError(errorMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setDiffLoading(false);
      });
    return () => controller.abort();
  }, [activeView, agentKey, selectedChange, selectedChatId, selectedPath, selectedRunId]);

  const toggleDirectory = (entry: ProjectTreeEntry) => {
    if (entry.kind !== "directory" || entry.accessible === false) return;
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(entry.path)) next.delete(entry.path);
      else next.add(entry.path);
      return next;
    });
    if (!expanded.has(entry.path) && !directories[entry.path]) void loadDirectory(entry.path);
  };

  const jumpToStickyDirectory = (item: StickyDirectoryItem) => {
    const scrollEl = treeScrollRef.current;
    if (!scrollEl) return;
    scrollEl.scrollTop = Math.max(0, item.originTop - item.depth * PROJECT_TREE_ROW_HEIGHT);
  };

  const collapseStickyDirectory = (entry: ProjectTreeEntry, item: StickyDirectoryItem) => {
    toggleDirectory(entry);
    const scrollEl = treeScrollRef.current;
    if (!scrollEl) return;
    const targetTop = Math.max(0, item.originTop - item.depth * PROJECT_TREE_ROW_HEIGHT);
    if (scrollEl.scrollTop > targetTop) scrollEl.scrollTop = targetTop;
  };

  const selectFile = (entry: ProjectTreeEntry) => {
    if (entry.kind === "directory") {
      toggleDirectory(entry);
      return;
    }
    if (entry.accessible === false || entry.targetKind === "directory") return;
    const nextOpenPaths = openProjectTab(openPaths, entry.path);
    setOpenPaths(nextOpenPaths);
    setSelectedPath(entry.path);
    setActiveView("content");
    emitState({ path: entry.path, openFiles: nextOpenPaths, view: "content" });
    if (window.matchMedia?.("(max-width: 760px)").matches) setMobileTreeOpen(false);
  };

  const applyTabClose = (next: ProjectTabCloseResult) => {
    setOpenPaths(next.paths);
    if (next.activePath !== selectedPath) {
      setSelectedPath(next.activePath);
      emitState({ path: next.activePath || undefined, openFiles: next.paths.length ? next.paths : undefined });
    } else {
      emitState({ openFiles: next.paths.length ? next.paths : undefined });
    }
  };

  const closeFile = (closingPath: string) => {
    applyTabClose(closeProjectTab(openPaths, selectedPath, closingPath));
  };

  const closeFilesToRight = (anchorPath: string) => {
    applyTabClose(closeProjectTabsToRight(openPaths, selectedPath, anchorPath));
  };

  const closeOtherFiles = (keepPath: string) => {
    applyTabClose(closeOtherProjectTabs(openPaths, selectedPath, keepPath));
  };

  const closeAllFiles = () => {
    applyTabClose(closeAllProjectTabs());
  };

  const searchResults = React.useMemo(() => {
    if (!needle || !searchFiles) return [];
    return searchFiles.filter((entry) =>
      (showHidden || !entry.path.split("/").some((part) => part.startsWith(".")))
      && entry.name.toLowerCase().includes(needle));
  }, [needle, searchFiles, showHidden]);

  // 有查询词时不再展示树，只列匹配的文件：文件名高亮命中片段，右侧给所在目录。
  const renderSearchResults = (): React.ReactNode => {
    if (searchState === "error") return <div className="project-tree-error">{searchError}</div>;
    if (searchResults.length === 0) {
      return (
        <div className="project-tree-status">
          {searchState === "loading" ? <Spin size="small" /> : null}
          {searchState === "loading"
            ? t("project.search.scanning", { count: searchScanned })
            : t("project.search.empty")}
        </div>
      );
    }
    const visible = searchResults.slice(0, SEARCH_RESULT_LIMIT);
    return (
      <>
        {visible.map((entry) => {
          const change = changeByPath.get(entry.path);
          const directory = parentDirectoryPath(entry.path);
          return (
            <button
              key={entry.path}
              type="button"
              className={`project-tree-row project-search-row${selectedPath === entry.path ? " is-selected" : ""}`}
              title={entry.path}
              onClick={() => selectFile(entry)}
            >
              <ProjectTreeEntryIcon entry={entry} />
              <span className="project-tree-name">{highlightedName(entry.name, needle)}</span>
              {directory ? <span className="project-search-path">{directory}</span> : null}
              {change ? (
                <span className={`project-change-badge is-${change.changeType}`}>{historyBadge(change)}</span>
              ) : null}
            </button>
          );
        })}
        {searchResults.length > visible.length ? (
          <div className="project-tree-status">
            {t("project.search.more", { count: searchResults.length - visible.length })}
          </div>
        ) : null}
        {searchTruncated ? (
          <div className="project-tree-status">
            {t("project.search.truncated", { count: SEARCH_INDEX_MAX_FILES })}
          </div>
        ) : null}
        {searchState === "loading" ? (
          <div className="project-tree-status"><Spin size="small" /></div>
        ) : null}
      </>
    );
  };

  const renderDirectory = (directoryPath: string, depth: number): React.ReactNode => {
    const directory = directories[directoryPath];
    if (!directory) return null;
    const visibleEntries = directory.entries.filter((entry) =>
      showHidden || !entry.name.startsWith("."),
    );
    return (
      <>
        {visibleEntries.map((entry) => {
          const isExpanded = expanded.has(entry.path);
          const change = changeByPath.get(entry.path);
          const directoryChanged = entry.kind === "directory" && Array.from(changeByPath.keys())
            .some((changedPath) => changedPath.startsWith(`${entry.path}/`));
          const rowButton = (
            <button
              type="button"
              className={`project-tree-row${selectedPath === entry.path ? " is-selected" : ""}${entry.accessible === false ? " is-disabled" : ""}`}
              style={{ paddingLeft: 8 + depth * 16 }}
              title={entry.path}
              onClick={() => selectFile(entry)}
            >
              {entry.kind === "directory" ? (
                <MaterialIcon name={isExpanded ? "expand_more" : "chevron_right"} />
              ) : <span className="project-tree-spacer" />}
              <ProjectTreeEntryIcon entry={entry} expanded={isExpanded} />
              <span className="project-tree-name">{entry.name}</span>
              {directoryChanged ? <span className="project-tree-change-dot" aria-hidden /> : null}
              {change ? (
                <span className={`project-change-badge is-${change.changeType}`}>{historyBadge(change)}</span>
              ) : null}
            </button>
          );
          if (entry.kind === "directory" && isExpanded) {
            return (
              <div
                key={entry.path}
                className="project-tree-group"
                data-dir-path={entry.path}
                data-dir-depth={depth}
              >
                {rowButton}
                {renderDirectory(entry.path, depth + 1)}
              </div>
            );
          }
          return (
            <React.Fragment key={entry.path}>
              {rowButton}
            </React.Fragment>
          );
        })}
        {directory.loading ? <div className="project-tree-status"><Spin size="small" /></div> : null}
        {directory.error ? <div className="project-tree-error">{directory.error}</div> : null}
        {directory.nextCursor ? (
          <UiButton
            className="project-tree-load-more"
            variant="ghost"
            size="sm"
            disabled={directory.loading}
            onClick={() => void loadDirectory(directoryPath, { append: true, cursor: directory.nextCursor })}
          >
            {t("project.action.loadMore")}
          </UiButton>
        ) : null}
      </>
    );
  };

  const runOptions = runs.map((item) => ({
    value: item.runId,
    label: `${item.runId} · ${item.fileCount}`,
  }));

  const resizeStartWidthRef = React.useRef(treeWidth);
  const { handlePointerDown: startResize } = usePanelResize({
    axis: "horizontal",
    onResizeStart: () => {
      resizeStartWidthRef.current = treeWidth;
    },
    onResize: (delta) =>
      setTreeWidth(
        Math.max(220, Math.min(520, resizeStartWidthRef.current + delta)),
      ),
  });

  const fileTabs = (
    <div
      className="project-open-tabs"
      role="tablist"
      aria-label={t("project.tabs.openFiles")}
      onContextMenu={(event) => event.preventDefault()}
    >
      {openPaths.map((openPath, index) => {
        const name = openPath.split("/").pop() || openPath;
        const change = changeByPath.get(openPath);
        const tabMenuItems = [
          {
            key: "close",
            label: t("project.tabs.closeCurrent"),
            icon: <MaterialIcon name="close" className="tw:opacity-[0.5]" />,
          },
          {
            key: "closeRight",
            label: t("project.tabs.closeRight"),
            icon: <MaterialIcon name="tab_close_right" className="tw:opacity-[0.5]" />,
            disabled: index >= openPaths.length - 1,
          },
          {
            key: "closeOthers",
            label: t("project.tabs.closeOthers"),
            icon: <MaterialIcon name="tab_close_others" className="tw:opacity-[0.5]" />,
            disabled: openPaths.length <= 1,
          },
          {
            key: "closeAll",
            label: t("project.tabs.closeAll"),
            icon: <MaterialIcon name="tab_close_all" className="tw:opacity-[0.5]" />,
          },
        ];
        return (
          <Dropdown
            key={openPath}
            trigger={["contextMenu"]}
            overlayStyle={{ minWidth: 120 }}
            menu={{
              items: tabMenuItems,
              onClick: ({ key, domEvent }) => {
                domEvent?.stopPropagation();
                if (key === "close") closeFile(openPath);
                else if (key === "closeRight") closeFilesToRight(openPath);
                else if (key === "closeOthers") closeOtherFiles(openPath);
                else if (key === "closeAll") closeAllFiles();
              },
            }}
          >
            <div className={`project-open-tab${selectedPath === openPath ? " is-active" : ""}`} title={openPath}>
              <button
                className="project-open-tab-label"
                type="button"
                role="tab"
                aria-selected={selectedPath === openPath}
                onClick={() => {
                  setSelectedPath(openPath);
                  emitState({ path: openPath });
                }}
              >
                <FileIcon filename={name} size={14} />
                <span className="project-open-tab-name">{name}</span>
                {change ? (
                  <span className={`project-change-badge is-${change.changeType}`}>{historyBadge(change)}</span>
                ) : null}
              </button>
              <button
                className="project-open-tab-close"
                type="button"
                aria-label={t("project.tabs.close", { name })}
                onClick={() => closeFile(openPath)}
              >
                <MaterialIcon name="close" />
              </button>
            </div>
          </Dropdown>
        );
      })}
    </div>
  );

  const viewTabs = (
    <div className="project-view-tabs" role="tablist">
      {(["content", "diff"] as ProjectView[]).map((tab) => (
        <button
          type="button"
          role="tab"
          aria-selected={activeView === tab}
          className={activeView === tab ? "is-active" : ""}
          key={tab}
          disabled={!selectedPath}
          onClick={() => {
            setActiveView(tab);
            emitState({ view: tab });
          }}
        >
          {t(`project.tab.${tab}`)}
        </button>
      ))}
    </div>
  );

  return (
    <section className={`project-workspace${mobileTreeOpen ? " is-tree-open" : ""}`}>
      <header className="project-toolbar">
        <UiButton
          className="project-mobile-tree-toggle"
          variant="ghost"
          size="sm"
          iconOnly
          aria-label={t("project.tree.toggle")}
          onClick={() => setMobileTreeOpen((current) => !current)}
        >
          <MaterialIcon name="branches" />
        </UiButton>
        <div className="project-title" title={workspaceName || agentName || agentKey}>
          <strong>{t("project.dialog.title", { name: workspaceName || agentName || agentKey })}</strong>
        </div>
        <Select
          className="project-context-select"
          size="small"
          value={selectedChatId || undefined}
          placeholder={t("project.context.noChat")}
          options={chats.map((chat) => ({ value: chat.chatId, label: displayChat(chat) }))}
          onChange={(nextChatId) => {
            setSelectedChatId(nextChatId);
            setSelectedRunId("");
            emitState({ chatId: nextChatId, runId: undefined });
          }}
        />
        <Select
          className="project-context-select"
          size="small"
          loading={changesLoading}
          value={selectedRunId || undefined}
          placeholder={t("project.context.noRun")}
          options={runOptions}
          onChange={(nextRunId) => {
            setSelectedRunId(nextRunId);
            emitState({ runId: nextRunId });
          }}
        />
        <span className="project-toolbar-spacer" />
        <UiButton
          variant="ghost"
          size="sm"
          iconOnly
          aria-label={t("project.action.refresh")}
          title={t("project.action.refresh")}
          onClick={refreshAll}
        >
          <MaterialIcon name="refresh" />
        </UiButton>
        {onOpenFullPage ? (
          <UiButton
            variant="ghost"
            size="sm"
            iconOnly
            aria-label={t("project.action.openFullPage")}
            title={t("project.action.openFullPage")}
            onClick={() => onOpenFullPage({
              agentKey,
              chatId: selectedChatId || undefined,
              runId: selectedRunId || undefined,
              path: selectedPath || undefined,
              openFiles: openPaths.length ? openPaths : undefined,
              view: activeView,
            })}
          >
            <MaterialIcon name="open_in_new" />
          </UiButton>
        ) : null}
      </header>

      <div className="project-main">
        <aside className="project-tree-pane" style={{ width: treeWidth }}>
          <div className="project-filter">
            <MaterialIcon name="search" />
            <input
              value={filter}
              placeholder={t("project.filter.placeholder")}
              onChange={(event) => setFilter(event.target.value)}
            />
            <Dropdown trigger={["click"]} open={filterMenuOpen} onOpenChange={setFilterMenuOpen}
              menu={{
                selectable: true,
                selectedKeys: [showHidden ? "showHidden" : "hideHidden"],
                items: [
                  { key: "hideHidden", label: t("project.tree.hideHidden") },
                  { key: "showHidden", label: t("project.tree.showHidden") },
                ],
                onClick: ({ key }) => {
                  setShowHidden(key === "showHidden");
                  setFilterMenuOpen(false);
                },
              }}>
              <button type="button" className="project-filter-trigger" data-active={showHidden}
                aria-label={t("project.filter.options")} title={t("project.filter.options")}
                aria-haspopup="menu" aria-expanded={filterMenuOpen}>
                <MaterialIcon name="filter_list" />
              </button>
            </Dropdown>
          </div>
          <div className="project-tree-scroll" ref={treeScrollRef}>
            <ProjectTreeStickyOverlay
              scrollRef={treeScrollRef}
              directories={directories}
              expanded={expanded}
              changeByPath={changeByPath}
              showHidden={showHidden}
              disabled={Boolean(needle)}
              onCollapseDirectory={collapseStickyDirectory}
              onJumpToDirectory={jumpToStickyDirectory}
            />
            {needle ? renderSearchResults() : renderDirectory("", 0)}
          </div>
          {chatListError ? <div className="project-tree-error">{chatListError}</div> : null}
          {changesError ? <div className="project-tree-error">{changesError}</div> : null}
        </aside>
        <div className="project-resizer" role="separator" aria-orientation="vertical" onPointerDown={startResize} />
        <main className="project-file-pane">
          {selectedPath && activeView === "content" ? (
            <>
              <div className="project-file-header">
                {fileTabs}
                {viewTabs}
              </div>
              <div className="project-file-body">
                <ContentViewerPanel
                  key={`${agentKey}:${selectedPath}:${previewVersion}`}
                  target={selectedTarget}
                  showLineNumbers
                />
              </div>
            </>
          ) : (
            <>
              <div className="project-file-header">
                {fileTabs}
                {viewTabs}
              </div>
              <div className="project-file-body">
                {!selectedPath ? (
                  <div className="project-empty">
                    <MaterialIcon name="description" />
                    {t("project.empty.selectFile")}
                  </div>
                ) : diffLoading ? (
                  <div className="project-empty"><Spin size="small" />{t("project.diff.loading")}</div>
                ) : diff ? (
                  <div className="project-diff-scroll">
                    <FileDiffView
                      filePath={diff.path}
                      original={diff.original.exists ? diff.original.content || "" : ""}
                      current={diff.current.exists ? diff.current.content || "" : ""}
                    />
                  </div>
                ) : (
                  <div className="project-empty">
                    <MaterialIcon name="sync_alt" />
                    {diffError || t("project.diff.unavailable")}
                  </div>
                )}
              </div>
            </>
          )}
        </main>
      </div>
    </section>
  );
};
