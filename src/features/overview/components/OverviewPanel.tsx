import libraryPresentation from "@/shared/ui/Presentation.module.css";
import styles from "./OverviewPanel.module.css";
import React from "react";
import { OverviewArtifactRow } from "./OverviewArtifactRow";
import { useOpenTarget } from "@/features/surfaces/hooks/useOpenTarget";
import { useAppState } from "@/app/state/AppContext";
import { formatAttachmentSize, getAttachmentKind } from "@/features/artifacts/lib/attachmentUtils";
import { buildResourceViewerTarget } from "@/features/viewers/lib/viewerTarget";
import { FileDiffView } from "@/features/project/components/FileDiffView";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { useI18n } from "@/shared/i18n";
import { resolveCurrentWorkerSummary } from "@/features/workers/lib/currentWorker";
import { buildPlanSummaryView } from "@/features/plan/lib/planSummary";
import { Collapse, Flex, Segmented, Tooltip, Typography } from "antd";
import { FileIcon } from "@/shared/components/file-icon";
import { TextCountUp } from "@/shared/components/text-count-up";
import { useCompactHistory } from "@/features/usage/components/CompactHistory";
import { OverviewRunInfoSection } from "./OverviewRunInfo";
import {
  buildOverviewRunInfo,
  type OverviewRunInfo,
} from "@/features/overview/lib/overviewRunInfo";
import {
  buildFileChangeAnimationSignatures,
  buildFileChangeKey,
  buildFileHistoryCacheKey,
  buildOverviewArtifactItems,
  buildOverviewFileChangeItems,
  buildOverviewFileChangeRunGroups,
  resolveAnimatedFileChangePaths,
  resolveDefaultExpandedFileChangeRunIds,
  toggleExpandedFileChangeKey,
  toggleExpandedFileChangeRunId,
  type OverviewArtifactItem,
  type OverviewFileChangeItem,
  type OverviewFileChangeRunGroup,
  type OverviewFileChangeScope,
} from "@/features/overview/lib/overviewViewModel";
import {
  useFileHistory,
  type FileHistoryCacheEntry,
} from "@/features/overview/hooks/useFileHistory";
import { UiButton } from "@/shared/ui/UiButton";

export * from "@/features/overview/lib/overviewViewModel";
export {
  loadFileHistoryForCache,
  type FileHistoryCacheEntry,
} from "@/features/overview/hooks/useFileHistory";

const FILE_CHANGE_JUMP_DURATION_MS = 560;

const RIGHT_SIDEBAR_OVERVIEW_CLASS_NAME =
  "right-sidebar-overview tw:flex tw:h-full tw:min-h-0 tw:flex-col tw:overflow-y-auto tw:pb-[20px]";

const RIGHT_SIDEBAR_OVERVIEW_SECTION_CLASS_NAME =
  "right-sidebar-overview-section tw:flex tw:min-w-0 tw:flex-col";

const RIGHT_SIDEBAR_OVERVIEW_SECTION_HEAD_CLASS_NAME =
  "right-sidebar-overview-section-head tw:flex tw:items-center tw:justify-between tw:gap-2 tw:px-[10px]";

const RIGHT_SIDEBAR_OVERVIEW_SECTION_TITLE_CLASS_NAME =
  "tw:m-0 tw:text-[13px] tw:font-bold tw:text-ink-1";

const RIGHT_SIDEBAR_OVERVIEW_SECTION_COLLAPSIBLE_HEAD_CLASS_NAME =
  "right-sidebar-overview-section-collapsible-head tw:rounded-none tw:flex tw:w-full tw:min-h-8 tw:cursor-pointer tw:items-center tw:gap-1 tw:border-0 tw:bg-transparent tw:px-1 tw:text-left tw:text-inherit tw:hover:bg-bg-hover tw:focus-visible:outline tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-accent";

const RIGHT_SIDEBAR_OVERVIEW_SECTION_COLLAPSIBLE_TITLE_CLASS_NAME =
  "tw:min-w-0 tw:flex-1 tw:whitespace-nowrap tw:text-[13px] tw:font-bold tw:text-ink-1";

const RIGHT_SIDEBAR_OVERVIEW_SECTION_COLLAPSE_ICON_CLASS_NAME =
  "tw:flex-none tw:text-[16px] tw:text-ink-muted";

const RIGHT_SIDEBAR_OVERVIEW_SECTION_COLLAPSIBLE_ACTION_CLASS_NAME =
  "tw:flex tw:flex-none tw:items-center";

const RIGHT_SIDEBAR_OVERVIEW_SECTION_COUNT_CLASS_NAME =
  "right-sidebar-overview-section-count tw:text-[11px] tw:font-bold tw:text-accent-electric-strong";

const RIGHT_SIDEBAR_EMPTY_CLASS_NAME =
  "right-sidebar-empty tw:rounded-lg tw:border tw:border-dashed tw:border-line-soft tw:px-3 tw:py-3.5 tw:text-center tw:text-xs tw:text-ink-muted tw:mx-[10px]";

const FILE_CHANGE_PATH_CLASS_NAME =
  "right-sidebar-file-change-path tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:leading-[1.35] tw:text-ink-1";

const FILE_CHANGE_PATH_DELETED_CLASS_NAME =
  "right-sidebar-file-change-path is-deleted tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:leading-[1.35] tw:text-ink-muted tw:line-through";

const FILE_CHANGE_DELETED_BADGE_CLASS_NAME =
  "right-sidebar-file-change-deleted-badge tw:inline-flex tw:flex-none tw:items-center tw:rounded tw:bg-[color-mix(in_srgb,var(--danger)_12%,transparent)] tw:px-1 tw:py-[1px] tw:text-[10px] tw:font-medium tw:leading-[1.2] tw:text-danger";

const FILE_CHANGE_RUN_LIST_CLASS_NAME =
  "right-sidebar-file-change-runs tw:flex tw:flex-col";

const FILE_CHANGE_RUN_GROUP_CLASS_NAME =
  "right-sidebar-file-change-run-group tw:flex tw:min-w-0 tw:flex-col";

const FILE_CHANGE_RUN_GROUP_HEAD_CLASS_NAME =
  "right-sidebar-file-change-run-head tw:rounded-none tw:flex tw:w-full tw:min-w-0 tw:cursor-pointer tw:items-center tw:gap-1.5 tw:border-0 tw:bg-transparent tw:px-2.5 tw:py-1 tw:text-left tw:text-[11px] tw:leading-[1.35] tw:text-ink-muted tw:hover:bg-bg-hover tw:focus-visible:outline tw:focus-visible:outline-2 tw:focus-visible:outline-offset-[-2px] tw:focus-visible:outline-accent";

const FILE_CHANGE_RUN_GROUP_TITLE_CLASS_NAME =
  "tw:flex-none tw:whitespace-nowrap tw:font-medium tw:text-ink-muted";

const FILE_CHANGE_RUN_CURRENT_BADGE_CLASS_NAME =
  "tw:flex-none tw:rounded tw:bg-accent-soft tw:px-1 tw:py-[1px] tw:text-[10px] tw:font-medium tw:leading-[1.2] tw:text-accent-electric-strong";

const FILE_CHANGE_RUN_PROMPT_CLASS_NAME =
  "tw:min-w-0 tw:flex-1 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:text-[11px] tw:text-ink-muted";

const FILE_CHANGE_CURRENT_EMPTY_CLASS_NAME =
  "right-sidebar-empty tw:mx-[10px] tw:flex tw:flex-col tw:items-center tw:gap-1.5 tw:rounded-lg tw:border tw:border-dashed tw:border-line-soft tw:px-3 tw:py-3.5 tw:text-center tw:text-xs tw:text-ink-muted";

const FILE_CHANGE_STATS_CLASS_NAME =
  "right-sidebar-file-change-stats tw:inline-flex tw:flex-none tw:items-center tw:gap-1 tw:whitespace-nowrap tw:font-code tw:text-[11px] tw:font-bold tw:leading-[1.2]";

const FILE_CHANGE_ADD_CLASS_NAME = "right-sidebar-file-change-add tw:text-ok";

const FILE_CHANGE_DELETE_CLASS_NAME =
  "right-sidebar-file-change-delete tw:text-danger";

const FILE_DIFF_STATUS_CLASS_NAME =
  "right-sidebar-file-diff-status tw:flex tw:min-h-10 tw:items-center tw:justify-center tw:gap-2 tw:p-2.5 tw:text-xs tw:text-ink-muted";

const FILE_DIFF_STATUS_ERROR_CLASS_NAME = "is-error tw:text-danger";

const FILE_DIFF_ERROR_STATUS_CLASS_NAME = [
  FILE_DIFF_STATUS_CLASS_NAME,
  FILE_DIFF_STATUS_ERROR_CLASS_NAME,
].join(" ");

const FILE_DIFF_SPINNER_CLASS_NAME =
  "right-sidebar-file-diff-spinner tw:h-3.5 tw:w-3.5 tw:animate-[ui-spin_900ms_linear_infinite] tw:rounded-full tw:border-2 tw:[border-color:color-mix(in_srgb,var(--ink-muted)_22%,transparent)] tw:[border-top-color:var(--accent-electric)] tw:motion-reduce:animate-none";

const PLANNING_LIST_CLASS_NAME =
  "right-sidebar-planning-list tw:m-0 tw:flex tw:list-none tw:flex-col tw:gap-1.5 tw:px-[10px]";

const PLANNING_ITEM_CLASS_NAME =
  "right-sidebar-planning-item tw:w-full tw:flex tw:min-w-0 tw:cursor-pointer tw:items-center tw:gap-2 tw:rounded-lg tw:border tw:border-line-soft tw:bg-[color-mix(in_srgb,var(--bg-input)_78%,white)] tw:px-2.5 tw:py-2 tw:text-left tw:text-inherit tw:hover:bg-[color-mix(in_srgb,var(--accent-soft)_38%,transparent)]";

const PLANNING_ITEM_ICON_CLASS_NAME =
  "right-sidebar-planning-item-icon tw:flex-none tw:text-base tw:text-accent-electric-strong";

const PLANNING_ITEM_TEXT_CLASS_NAME =
  "right-sidebar-planning-item-text tw:min-w-0 tw:flex-1 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:text-[12px] tw:leading-[1.35] tw:text-ink-1";

const PLANNING_ITEM_TIME_CLASS_NAME =
  "right-sidebar-planning-item-time tw:flex-none tw:whitespace-nowrap tw:text-[10px] tw:leading-[1.2] tw:text-ink-muted";

const PLANNING_SORT_BUTTON_CLASS_NAME =
  "right-sidebar-planning-sort ui-icon-hover-24";

const PLANNING_SORT_BUTTON_ICON_CLASS_NAME =
  "right-sidebar-planning-sort-icon tw:text-[14px]";

const TASK_LIST_CLASS_NAME =
  "right-sidebar-task-list tw:m-0 tw:flex tw:list-none tw:flex-col tw:px-0";

const TASK_ITEM_CLASS_NAME =
  "right-sidebar-task-item tw:flex tw:items-center tw:gap-2 tw:px-4 tw:py-2 tw:text-[11px] tw:leading-[1.45] tw:text-ink-2 tw:hover:bg-[var(--bg-hover)]";

const TASK_ITEM_TEXT_CLASS_NAME =
  "right-sidebar-task-item-text tw:min-w-0 tw:flex-1";

const TASK_ITEM_DURATION_CLASS_NAME =
  "right-sidebar-task-item-duration tw:flex-none tw:text-[10px] tw:text-ink-muted tw:whitespace-nowrap";

const TASK_ITEM_RUNNING_CLASS_NAME =
  "tw:bg-[color-mix(in_srgb,var(--accent-soft)_30%,transparent)]";

const ARTIFACT_DRAWER_LIST_CLASS_NAME =
  "artifact-drawer-list right-sidebar-artifact-list tw:m-0 tw:flex tw:list-none tw:flex-col tw:overflow-visible tw:px-0";

const ARTIFACT_ITEM_CLASS_NAME =
  "right-sidebar-artifact-item tw:flex tw:w-full tw:min-w-0 tw:cursor-pointer tw:items-center tw:gap-2.5 tw:rounded-none tw:border-0 tw:bg-transparent tw:px-2.5 tw:py-2 tw:text-left tw:text-inherit tw:hover:bg-[var(--bg-hover)]";

const ARTIFACT_ITEM_COPY_CLASS_NAME =
  "right-sidebar-artifact-item-copy tw:flex tw:min-w-0 tw:flex-1 tw:flex-col tw:gap-0.5";

const ARTIFACT_ITEM_NAME_CLASS_NAME =
  "right-sidebar-artifact-item-name tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:text-[12px] tw:leading-[1.35] tw:text-ink-1";

const ARTIFACT_ITEM_SUBTITLE_CLASS_NAME =
  "right-sidebar-artifact-item-subtitle tw:text-[10px] tw:leading-[1.2] tw:text-ink-muted";

const ARTIFACT_ITEM_TIME_CLASS_NAME =
  "right-sidebar-artifact-item-time tw:flex-none tw:self-start tw:whitespace-nowrap tw:text-[10px] tw:leading-[1.2] tw:text-ink-muted";

function formatLineCount(value: number): string {
  return Math.max(0, value || 0).toLocaleString();
}

function displayFileName(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  return normalized.split("/").pop() || filePath;
}

function formatOverviewTime(ts: number, nowDate: Date = new Date()): string {
  if (!ts || ts <= 0) return "--";
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return "--";
  const pad = (value: number) => String(value).padStart(2, "0");
  const hhmm = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const isSameDay =
    date.getFullYear() === nowDate.getFullYear() &&
    date.getMonth() === nowDate.getMonth() &&
    date.getDate() === nowDate.getDate();
  if (isSameDay) return hhmm;
  const md = `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const isSameYear = date.getFullYear() === nowDate.getFullYear();
  return isSameYear ? `${md} ${hhmm}` : `${date.getFullYear()}-${md} ${hhmm}`;
}

function renderFileChangeStats(
  addedLines: number,
  deletedLines: number,
  options: { animated?: boolean; animationKey?: string } = {},
) {
  if (!addedLines && !deletedLines) {
    return null;
  }
  return (
    <span key={options.animationKey} className={FILE_CHANGE_STATS_CLASS_NAME}>
      <TextCountUp
        className={FILE_CHANGE_ADD_CLASS_NAME}
        text={"+" + formatLineCount(addedLines)}
      />
      <TextCountUp
        className={FILE_CHANGE_DELETE_CLASS_NAME}
        text={"-" + formatLineCount(deletedLines)}
      />
    </span>
  );
}

function renderFileHistoryPanel(
  item: OverviewFileChangeItem,
  entry: FileHistoryCacheEntry | undefined,
  t: (key: string) => string,
) {
  if (entry?.status === "unavailable") {
    return (
      <div className={FILE_DIFF_STATUS_CLASS_NAME}>
        {t(
          item.isDirectory
            ? "rightSidebar.overview.fileChanges.deletedDirectoryDiffUnavailable"
            : "rightSidebar.overview.fileChanges.deletedDiffUnavailable",
        )}
      </div>
    );
  }
  if (!entry || entry.status === "loading") {
    return (
      <div className={FILE_DIFF_STATUS_CLASS_NAME}>
        <span className={FILE_DIFF_SPINNER_CLASS_NAME} aria-hidden="true" />
        {t("rightSidebar.overview.fileChanges.diffLoading")}
      </div>
    );
  }
  if (entry.status === "error") {
    return (
      <div className={FILE_DIFF_ERROR_STATUS_CLASS_NAME}>
        {t("rightSidebar.overview.fileChanges.diffUnavailable")}
      </div>
    );
  }
  return (
    <FileDiffView
      filePath={item.filePath}
      original={entry.original}
      current={entry.current}
    />
  );
}

const OverviewSection: React.FC<{
  title: string;
  count: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  collapsible?: boolean;
  collapsed?: boolean;
  onToggle?: () => void;
}> = ({
  title,
  count,
  action,
  children,
  collapsible = false,
  collapsed = false,
  onToggle,
}) => {
  const detailsId = React.useId();
  if (collapsible) {
    const handleKeyDown = (event: React.KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onToggle?.();
      }
    };
    return (
      <section className={RIGHT_SIDEBAR_OVERVIEW_SECTION_CLASS_NAME}>
        <div
          className={RIGHT_SIDEBAR_OVERVIEW_SECTION_COLLAPSIBLE_HEAD_CLASS_NAME}
          role="button"
          tabIndex={0}
          aria-expanded={!collapsed}
          aria-controls={detailsId}
          onClick={onToggle}
          onKeyDown={handleKeyDown}
        >
          <MaterialIcon
            name={collapsed ? "chevron_right" : "expand_more"}
            className={RIGHT_SIDEBAR_OVERVIEW_SECTION_COLLAPSE_ICON_CLASS_NAME}
            aria-hidden="true"
          />
          <span
            className={RIGHT_SIDEBAR_OVERVIEW_SECTION_COLLAPSIBLE_TITLE_CLASS_NAME}
          >
            {title}
          </span>
          {action ? (
            <span
              className={
                RIGHT_SIDEBAR_OVERVIEW_SECTION_COLLAPSIBLE_ACTION_CLASS_NAME
              }
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => event.stopPropagation()}
            >
              {action}
            </span>
          ) : null}
          {count !== null && count !== undefined && count !== false ? (
            <div className={RIGHT_SIDEBAR_OVERVIEW_SECTION_COUNT_CLASS_NAME}>
              {count}
            </div>
          ) : null}
        </div>
        <div id={detailsId} hidden={collapsed} className="tw:py-[10px]">
          {children}
        </div>
      </section>
    );
  }
  return (
    <section className={RIGHT_SIDEBAR_OVERVIEW_SECTION_CLASS_NAME}>
      <div className={RIGHT_SIDEBAR_OVERVIEW_SECTION_HEAD_CLASS_NAME}>
        <h3 className={RIGHT_SIDEBAR_OVERVIEW_SECTION_TITLE_CLASS_NAME}>
          {title}
        </h3>
        <Flex align="center" gap={6}>
          {action}
          <div className={RIGHT_SIDEBAR_OVERVIEW_SECTION_COUNT_CLASS_NAME}>
            {count}
          </div>
        </Flex>
      </div>
      {children}
    </section>
  );
};

export interface OverviewContentViewProps {
  runInfo: OverviewRunInfo;
  state: Pick<
    ReturnType<typeof useAppState>,
    | "events"
    | "artifacts"
    | "chatId"
    | "currentChatActiveRun"
    | "fileChanges"
    | "plan"
    | "planRuntimeByTaskId"
    | "rightSidebarOpen"
    | "streaming"
    | "taskItemsById"
    | "timelineNodes"
  >;
  agentKey?: string;
  isCoder?: boolean;
  teamChat?: boolean;
}

export const OverviewContentView: React.FC<OverviewContentViewProps> = ({
  state,
  runInfo,
  agentKey = "",
  isCoder = false,
  teamChat = false,
}) => {
  const openTarget = useOpenTarget();
  const { t } = useI18n();
  const history = useCompactHistory({ chatId: state.chatId, events: state.events });
  const [fileChangeAnimation, setFileChangeAnimation] = React.useState<{
    version: number;
    paths: Set<string>;
  }>({
    version: 0,
    paths: new Set(),
  });
  const [expandedFileChangeKeys, setExpandedFileChangeKeys] = React.useState<
    Set<string>
  >(new Set());
  const [fileChangeScope, setFileChangeScope] =
    React.useState<OverviewFileChangeScope>("all");
  const [expandedRunIds, setExpandedRunIds] = React.useState<Set<string>>(
    new Set(),
  );
  const [fileChangesCollapsed, setFileChangesCollapsed] = React.useState(false);
  const [planningCollapsed, setPlanningCollapsed] = React.useState(false);
  const [tasksCollapsed, setTasksCollapsed] = React.useState(false);
  const [artifactsCollapsed, setArtifactsCollapsed] = React.useState(false);
  const { cache: fileHistoryCache, load: loadFileHistory } = useFileHistory(
    state.chatId,
  );
  const previousFileChangeSignaturesRef = React.useRef<Map<
    string,
    string
  > | null>(null);
  const fileChangeRunChatIdRef = React.useRef<string>("");
  const seenFileChangeRunIdsRef = React.useRef<Set<string>>(new Set());
  const artifacts = React.useMemo(
    () => buildOverviewArtifactItems(state.artifacts),
    [state.artifacts],
  );
  const [artifactSortDirection, setArtifactSortDirection] = React.useState<
    "asc" | "desc"
  >("desc");
  const sortedArtifacts = React.useMemo(
    () =>
      artifactSortDirection === "asc" ? artifacts.slice().reverse() : artifacts,
    [artifacts, artifactSortDirection],
  );
  const fileChanges = React.useMemo(
    () => buildOverviewFileChangeItems(state.fileChanges),
    [state.fileChanges],
  );
  const runGroups = React.useMemo(
    () =>
      buildOverviewFileChangeRunGroups({
        chatId: state.chatId,
        currentRunId: runInfo.runId,
        events: state.events,
        fileChanges: state.fileChanges,
      }),
    [state.chatId, runInfo.runId, state.events, state.fileChanges],
  );
  const hasMultipleRuns = runGroups.length > 1;
  const effectiveFileChangeScope: OverviewFileChangeScope = hasMultipleRuns
    ? fileChangeScope
    : "all";
  const currentRunGroup = React.useMemo(
    () =>
      runInfo.runId
        ? runGroups.find((group) => group.runId === runInfo.runId) ?? null
        : null,
    [runGroups, runInfo.runId],
  );

  React.useEffect(() => {
    const nextRunIds = new Set(runGroups.map((group) => group.runId));
    if (fileChangeRunChatIdRef.current !== state.chatId) {
      fileChangeRunChatIdRef.current = state.chatId;
      seenFileChangeRunIdsRef.current = nextRunIds;
      setFileChangeScope("all");
      setExpandedFileChangeKeys(new Set());
      setExpandedRunIds(resolveDefaultExpandedFileChangeRunIds(runGroups));
      return;
    }

    const previousRunIds = seenFileChangeRunIdsRef.current;
    const newRunGroups = runGroups.filter(
      (group) => !previousRunIds.has(group.runId),
    );
    seenFileChangeRunIdsRef.current = nextRunIds;

    if (newRunGroups.length === 0) return;

    setExpandedRunIds((current) => {
      if (current.size === 0) {
        return resolveDefaultExpandedFileChangeRunIds(runGroups);
      }
      const additions = newRunGroups.filter((group) => group.isCurrent);
      if (additions.length === 0) return current;
      const next = new Set(current);
      for (const group of additions) {
        next.add(group.runId);
      }
      return next;
    });
  }, [runGroups, state.chatId]);
  const [now, setNow] = React.useState(() => Date.now());

  const isConversationActive =
    state.streaming ||
    (Boolean(state.currentChatActiveRun?.runId) &&
      state.currentChatActiveRun?.chatId === state.chatId);

  React.useEffect(() => {
    if (!state.plan || !isConversationActive) return;
    const hasRunningTask = Array.from(state.planRuntimeByTaskId.values()).some(
      (runtime) => {
        const s = String(runtime?.status || "")
          .trim()
          .toLowerCase();
        return ["running", "in_progress", "working", "doing"].includes(s);
      },
    );
    if (!hasRunningTask) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [state.plan, state.planRuntimeByTaskId, isConversationActive]);

  const taskSummary = React.useMemo(
    () =>
      buildPlanSummaryView(
        state.plan,
        state.planRuntimeByTaskId,
        state.taskItemsById,
        t,
        now,
        isConversationActive,
      ),
    [
      state.plan,
      state.planRuntimeByTaskId,
      state.taskItemsById,
      now,
      t,
      isConversationActive,
    ],
  );

  const [planningSortDirection, setPlanningSortDirection] = React.useState<
    "asc" | "desc"
  >("desc");

  const planningNodes = React.useMemo(() => {
    const nodes: {
      id: string;
      planningId: string;
      text: string;
      status: string;
      ts: number;
    }[] = [];
    for (const [id, node] of state.timelineNodes) {
      if (node.kind === "planning" && node.text) {
        nodes.push({
          id,
          planningId: node.planningId || "",
          text: node.text,
          status: node.status || "",
          ts: node.ts,
        });
      }
    }
    return nodes;
  }, [state.timelineNodes]);

  const sortedPlanningNodes = React.useMemo(() => {
    return planningNodes.slice().sort((a, b) => {
      const delta = a.ts - b.ts;
      return planningSortDirection === "asc" ? delta : -delta;
    });
  }, [planningNodes, planningSortDirection]);

  const handlePlanningClick = React.useCallback(
    (planningId: string, nodeId: string, label: string) => {
      if (!planningId) return;
      openTarget({
        version: 1,
        kind: "planning",
        chatId: state.chatId,
        planningId,
        nodeId,
        label,
      });
    },
    [openTarget, state.chatId],
  );

  const handleArtifactClick = React.useCallback(
    (item: OverviewArtifactItem) => {
      const sourceUrl = String(item.artifact.url || "").trim();
      if (!sourceUrl) return;
      const resourceTarget = buildResourceViewerTarget({
        name: item.artifact.name,
        url: sourceUrl,
        downloadUrl: sourceUrl,
        sizeBytes: item.artifact.sizeBytes,
        resourceType: item.artifact.type,
        mimeType: item.artifact.mimeType,
        contentKind:
          getAttachmentKind(item.artifact) === "image" ? "image" : undefined,
      });
      if (!resourceTarget) return;
      openTarget({
        version: 1,
        kind: "artifact",
        artifactId: item.artifactId,
        chatId: state.chatId,
        agentKey,
        resourceTarget,
        toggle: false,
      });
    },
    [openTarget, state.chatId, agentKey],
  );

  React.useEffect(() => {
    const nextSignatures = buildFileChangeAnimationSignatures(fileChanges);
    const previousSignatures = previousFileChangeSignaturesRef.current;
    previousFileChangeSignaturesRef.current = nextSignatures;

    if (!previousSignatures) {
      return;
    }

    const changedPaths = resolveAnimatedFileChangePaths(
      previousSignatures,
      nextSignatures,
    );
    if (!state.rightSidebarOpen || changedPaths.length === 0) {
      return;
    }

    setFileChangeAnimation((current) => ({
      version: current.version + 1,
      paths: new Set(changedPaths),
    }));

    const timer = window.setTimeout(() => {
      setFileChangeAnimation((current) => ({
        ...current,
        paths: new Set(),
      }));
    }, FILE_CHANGE_JUMP_DURATION_MS);

    return () => window.clearTimeout(timer);
  }, [fileChanges, state.rightSidebarOpen]);

  const toggleFileChange = React.useCallback(
    (item: OverviewFileChangeItem) => {
      const itemKey = buildFileChangeKey(item.runId, item.filePath);
      const { next, expanding } = toggleExpandedFileChangeKey(
        expandedFileChangeKeys,
        itemKey,
      );
      setExpandedFileChangeKeys(next);
      if (expanding) {
        loadFileHistory(item);
      }
    },
    [expandedFileChangeKeys, loadFileHistory],
  );

  const renderFileChangeCollapse = (items: OverviewFileChangeItem[]) => (
    <Collapse
      ghost
      activeKey={Array.from(expandedFileChangeKeys)}
      className="right-sidebar-file-change-collapse"
      expandIconPosition="end"
      items={items.map((item) => {
        const itemKey = buildFileChangeKey(item.runId, item.filePath);
        const cacheKey = buildFileHistoryCacheKey(state.chatId, item);
        const isDeleted = item.operation === "delete";
        const statsNode = renderFileChangeStats(
          item.addedLines,
          item.deletedLines,
          {
            animated: fileChangeAnimation.paths.has(itemKey),
            animationKey: `${itemKey}-${fileChangeAnimation.version}`,
          },
        );
        return {
          key: itemKey,
          onClick: () => toggleFileChange(item),
          showArrow: false,
          label: (
            <Flex align="center" gap={6}>
              {item.isDirectory ? (
                <MaterialIcon
                  name="folder"
                  className="tw:flex-none tw:text-[16px] tw:text-ink-muted"
                  aria-hidden="true"
                />
              ) : (
                <FileIcon filename={item.filePath} size={16} />
              )}
              <span
                className={
                  isDeleted
                    ? FILE_CHANGE_PATH_DELETED_CLASS_NAME
                    : FILE_CHANGE_PATH_CLASS_NAME
                }
                title={item.filePath}
              >
                {displayFileName(item.filePath)}
              </span>
            </Flex>
          ),
          extra: isDeleted ? (
            <span className="tw:inline-flex tw:flex-none tw:items-center tw:gap-1.5">
              {statsNode}
              <span className={FILE_CHANGE_DELETED_BADGE_CLASS_NAME}>
                {t("rightSidebar.overview.fileChanges.deletedBadge")}
              </span>
            </span>
          ) : (
            statsNode
          ),
          children: (
            <div onClick={(e) => e.stopPropagation()}>
              {renderFileHistoryPanel(item, fileHistoryCache[cacheKey], t)}
            </div>
          ),
        };
      })}
    />
  );

  const renderFileChangeRunGroup = (group: OverviewFileChangeRunGroup) => {
    const isExpanded = expandedRunIds.has(group.runId);
    const turnTitle =
      group.turnIndex !== null
        ? t("rightSidebar.overview.fileChanges.turnLabel", {
            index: group.turnIndex,
          })
        : group.runId;
    return (
      <div
        key={group.runId}
        className={FILE_CHANGE_RUN_GROUP_CLASS_NAME}
        data-run-id={group.runId}
      >
        <button
          type="button"
          className={FILE_CHANGE_RUN_GROUP_HEAD_CLASS_NAME}
          aria-expanded={isExpanded}
          onClick={() =>
            setExpandedRunIds((current) =>
              toggleExpandedFileChangeRunId(current, group.runId),
            )
          }
        >
          <span className={FILE_CHANGE_RUN_GROUP_TITLE_CLASS_NAME}>
            {turnTitle}
          </span>
          {group.isCurrent ? (
            <span className={FILE_CHANGE_RUN_CURRENT_BADGE_CLASS_NAME}>
              {t("rightSidebar.overview.fileChanges.currentTurnBadge")}
            </span>
          ) : null}
          {group.promptPreview ? (
            <span
              className={FILE_CHANGE_RUN_PROMPT_CLASS_NAME}
              title={group.promptPreview}
            >
              {group.promptPreview}
            </span>
          ) : null}
        </button>
        {isExpanded ? renderFileChangeCollapse(group.items) : null}
      </div>
    );
  };

  const overviewSections: {
    key: string;
    hasData: boolean;
    node: React.ReactNode;
  }[] = [
    {
      key: "fileChanges",
      hasData: fileChanges.length > 0,
      node: (
        <OverviewSection
          collapsible
          collapsed={fileChangesCollapsed}
          onToggle={() => setFileChangesCollapsed((current) => !current)}
          title={
            isCoder
              ? t("rightSidebar.overview.fileChanges.titleCoder")
              : t("rightSidebar.overview.fileChanges.title")
          }
          action={
            hasMultipleRuns ? (
              <Segmented<OverviewFileChangeScope>
                size="small"
                className={["right-sidebar-file-change-scope", styles.fileChangeScope]
                  .filter(Boolean)
                  .join(" ")}
                aria-label={
                  isCoder
                    ? t("rightSidebar.overview.fileChanges.titleCoder")
                    : t("rightSidebar.overview.fileChanges.title")
                }
                value={effectiveFileChangeScope}
                options={[
                  {
                    label: t("rightSidebar.overview.fileChanges.scopeAll"),
                    value: "all",
                  },
                  {
                    label: t("rightSidebar.overview.fileChanges.scopeCurrent"),
                    value: "current",
                  },
                ]}
                onChange={(value) => setFileChangeScope(value)}
              />
            ) : null
          }
          count={null}
        >
          {fileChanges.length === 0 ? (
            <div className={RIGHT_SIDEBAR_EMPTY_CLASS_NAME}>
              {t(
                isCoder
                  ? "rightSidebar.overview.fileChanges.emptyCoder"
                  : "rightSidebar.overview.fileChanges.empty",
              )}
            </div>
          ) : !hasMultipleRuns ? (
            renderFileChangeCollapse(runGroups[0]?.items ?? fileChanges)
          ) : effectiveFileChangeScope === "current" ? (
            currentRunGroup && currentRunGroup.items.length > 0 ? (
              renderFileChangeCollapse(currentRunGroup.items)
            ) : (
              <div className={FILE_CHANGE_CURRENT_EMPTY_CLASS_NAME}>
                <span>
                  {t(
                    isCoder
                      ? "rightSidebar.overview.fileChanges.emptyCurrentRunCoder"
                      : "rightSidebar.overview.fileChanges.emptyCurrentRun",
                  )}
                </span>
                <UiButton
                  variant="ghost"
                  size="sm"
                  onClick={() => setFileChangeScope("all")}
                >
                  {t("rightSidebar.overview.fileChanges.viewAllRuns")}
                </UiButton>
              </div>
            )
          ) : (
            <div className={FILE_CHANGE_RUN_LIST_CLASS_NAME}>
              {runGroups.map(renderFileChangeRunGroup)}
            </div>
          )}
        </OverviewSection>
      ),
    },
    {
      key: "planning",
      hasData: planningNodes.length > 0,
      node: (
        <OverviewSection
          collapsible
          collapsed={planningCollapsed}
          onToggle={() => setPlanningCollapsed((current) => !current)}
          title={t("rightSidebar.overview.planning.title")}
          count={planningNodes.length}
          action={
            <Tooltip
              title={
                planningSortDirection === "asc"
                  ? t("rightSidebar.overview.planning.sortAsc")
                  : t("rightSidebar.overview.planning.sortDesc")
              }
            >
              <UiButton
                className={PLANNING_SORT_BUTTON_CLASS_NAME}
                variant="ghost"
                iconOnly
                size="sm"
                onClick={() =>
                  setPlanningSortDirection((current) =>
                    current === "asc" ? "desc" : "asc",
                  )
                }
                aria-label={
                  planningSortDirection === "asc"
                    ? t("rightSidebar.overview.planning.sortAsc")
                    : t("rightSidebar.overview.planning.sortDesc")
                }
              >
                <MaterialIcon
                  name="list_arrow"
                  className={`${PLANNING_SORT_BUTTON_ICON_CLASS_NAME} ${planningSortDirection === "asc" ? "tw:scale-y-[-1]" : ""}`}
                  aria-hidden="true"
                />
              </UiButton>
            </Tooltip>
          }
        >
          {planningNodes.length === 0 ? (
            <div className={RIGHT_SIDEBAR_EMPTY_CLASS_NAME}>
              {t("rightSidebar.overview.planning.empty")}
            </div>
          ) : (
            <ul className={PLANNING_LIST_CLASS_NAME}>
              {sortedPlanningNodes.map((item) => {
                const previewText =
                  item.text.length > 120
                    ? item.text.slice(0, 120) + "..."
                    : item.text;
                const tabLabel =
                  item.text.length > 30
                    ? item.text.slice(0, 30) + "..."
                    : item.text;
                const timeLabel = formatOverviewTime(item.ts);
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={PLANNING_ITEM_CLASS_NAME}
                      disabled={!item.planningId}
                      onClick={() =>
                        handlePlanningClick(item.planningId, item.id, tabLabel)
                      }
                    >
                      <MaterialIcon
                        name="assignment"
                        className={PLANNING_ITEM_ICON_CLASS_NAME}
                        aria-hidden="true"
                      />
                      <span
                        className={PLANNING_ITEM_TEXT_CLASS_NAME}
                        title={item.text.slice(0, 500)}
                      >
                        {previewText}
                      </span>
                      {timeLabel !== "--" ? (
                        <span className={PLANNING_ITEM_TIME_CLASS_NAME}>
                          {timeLabel}
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </OverviewSection>
      ),
    },
    {
      key: "tasks",
      hasData: Boolean(taskSummary && taskSummary.totalTasks > 0),
      node: (
        <OverviewSection
          collapsible
          collapsed={tasksCollapsed}
          onToggle={() => setTasksCollapsed((current) => !current)}
          title={t("rightSidebar.overview.tasks.title")}
          count={
            taskSummary
              ? `${taskSummary.currentCount}/${taskSummary.totalTasks}`
              : 0
          }
        >
          {!taskSummary || taskSummary.totalTasks === 0 ? (
            <div className={RIGHT_SIDEBAR_EMPTY_CLASS_NAME}>
              {t("rightSidebar.overview.tasks.empty")}
            </div>
          ) : (
            <ul className={TASK_LIST_CLASS_NAME}>
              {taskSummary.normalizedTasks.map((task) => {
                const itemClass =
                  task.status === "running"
                    ? `${TASK_ITEM_CLASS_NAME} ${TASK_ITEM_RUNNING_CLASS_NAME}`
                    : TASK_ITEM_CLASS_NAME;
                return (
                  <li
                    key={task.taskId}
                    className={itemClass}
                    data-status={task.status}
                  >
                    <span
                      className="tool-status-dot"
                      data-tool-status={task.status}
                    />
                    <Typography.Text
                      ellipsis={{ tooltip: task.description || task.taskId }}
                      className={[libraryPresentation.typography, TASK_ITEM_TEXT_CLASS_NAME].filter(Boolean).join(" ")}
                    >
                      {task.description || task.taskId}
                    </Typography.Text>
                    {task.durationText ? (
                      <span className={TASK_ITEM_DURATION_CLASS_NAME}>
                        {task.durationText}
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </OverviewSection>
      ),
    },
    {
      key: "artifacts",
      hasData: artifacts.length > 0,
      node: (
        <OverviewSection
          collapsible
          collapsed={artifactsCollapsed}
          onToggle={() => setArtifactsCollapsed((current) => !current)}
          title={t("rightSidebar.overview.artifacts.title")}
          count={artifacts.length}
          action={
            <Tooltip
              title={
                artifactSortDirection === "asc"
                  ? t("rightSidebar.overview.artifacts.sortAsc")
                  : t("rightSidebar.overview.artifacts.sortDesc")
              }
            >
              <UiButton
                className={PLANNING_SORT_BUTTON_CLASS_NAME}
                variant="ghost"
                iconOnly
                size="sm"
                onClick={() =>
                  setArtifactSortDirection((current) =>
                    current === "asc" ? "desc" : "asc",
                  )
                }
                aria-label={
                  artifactSortDirection === "asc"
                    ? t("rightSidebar.overview.artifacts.sortAsc")
                    : t("rightSidebar.overview.artifacts.sortDesc")
                }
              >
                <MaterialIcon
                  name="list_arrow"
                  className={`${PLANNING_SORT_BUTTON_ICON_CLASS_NAME} ${artifactSortDirection === "asc" ? "tw:scale-y-[-1]" : ""}`}
                  aria-hidden="true"
                />
              </UiButton>
            </Tooltip>
          }
        >
          {artifacts.length === 0 ? (
            <div className={RIGHT_SIDEBAR_EMPTY_CLASS_NAME}>
              {t("rightSidebar.overview.artifacts.empty")}
            </div>
          ) : (
            <ul className={ARTIFACT_DRAWER_LIST_CLASS_NAME}>
              {sortedArtifacts.map((item) => {
                const timeLabel = formatOverviewTime(item.timestamp);
                const sizeLabel = formatAttachmentSize(item.artifact.sizeBytes);
                return (
                  <li key={item.artifactId}>
                    <OverviewArtifactRow
                      chatId={state.chatId} artifactId={item.artifactId} source={item.artifact.url}
                      type="button"
                      className={ARTIFACT_ITEM_CLASS_NAME}
                      onClick={() => handleArtifactClick(item)}
                    >
                      <FileIcon filename={item.artifact.name} size={16} />
                      <span className={ARTIFACT_ITEM_COPY_CLASS_NAME}>
                        <span
                          className={ARTIFACT_ITEM_NAME_CLASS_NAME}
                          title={item.artifact.name}
                        >
                          {item.artifact.name}
                        </span>
                        {sizeLabel ? (
                          <span className={ARTIFACT_ITEM_SUBTITLE_CLASS_NAME}>
                            {sizeLabel}
                          </span>
                        ) : null}
                      </span>
                      {timeLabel !== "--" ? (
                        <span className={ARTIFACT_ITEM_TIME_CLASS_NAME}>
                          {timeLabel}
                        </span>
                      ) : null}
                    </OverviewArtifactRow>
                  </li>
                );
              })}
            </ul>
          )}
        </OverviewSection>
      ),
    },
  ];
  overviewSections.sort((a, b) => Number(b.hasData) - Number(a.hasData));

  return (
    <div className={RIGHT_SIDEBAR_OVERVIEW_CLASS_NAME}>
      <OverviewRunInfoSection
        key={state.chatId}
        info={runInfo}
        hasContent={overviewSections.some((section) => section.hasData)}
      />
      {history.trigger}
      {history.dialog}
      {overviewSections
        .filter((section) => section.hasData)
        .map((section) => (
          <React.Fragment key={section.key}>{section.node}</React.Fragment>
        ))}
    </div>
  );
};

export const OverviewContent: React.FC = () => {
  const state = useAppState();
  const currentWorker = React.useMemo(
    () => resolveCurrentWorkerSummary(state),
    [state],
  );
  const isCoder = React.useMemo(() => {
    if (!currentWorker || currentWorker.type !== "agent") return false;
    return (
      String(
        (currentWorker.raw as Record<string, unknown> | null)?.["mode"] || "",
      ).toUpperCase() === "CODER"
    );
  }, [currentWorker]);
  const currentChat = state.chats.find((chat) => chat.chatId === state.chatId);
  const runInfo = React.useMemo(
    () =>
      buildOverviewRunInfo({
        ...state,
        chat: currentChat,
      }),
    [state, currentChat],
  );
  const teamChat = Boolean(
    String("").trim(),
  );
  return (
    <OverviewContentView
      state={state}
      runInfo={runInfo}
      agentKey={currentWorker?.type === "agent" ? currentWorker.sourceId : ""}
      isCoder={isCoder}
      teamChat={teamChat}
    />
  );
};
