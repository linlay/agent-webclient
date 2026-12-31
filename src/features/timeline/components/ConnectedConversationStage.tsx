import type { MainChat } from "@/features/chats/hooks/useMainChat";
import { useConversationFileDropTarget } from "@/shared/ui/ConversationFileDrop";
import { AgentIcon } from "@/shared/icons/agent";
import { isDesktopAppMode } from "@/shared/utils/routing";
import { resolveStorageIdentity } from "@/shared/data/auth/storageIdentity";
import { useReadAloud } from "@/features/voice/hooks/useReadAloud";
import { readableContentId } from "../lib/readableContent";
import { useRunActivityTimeline } from "../hooks/useRunActivityTimeline";
import { resolveRunActivityAppearance } from "../lib/runActivityAppearance";
import { chatDetailLevel } from "@/features/chats/lib/chatDetailLevel";
import { hasUrlReference, referenceIds } from "@/shared/contracts/references";
import { bindCssModuleClasses } from "@/shared/utils/cssModuleClasses";
import timelinePresentation from "@/features/timeline/components/TimelinePresentation.module.css";
import { useRunTransport } from "@/features/transport/hooks/useRealtimeTransport";
import { isAgentExecutionBlocked } from "@/features/agents/lib/agentAvailability";
import { useAgentWelcome } from "@/features/agents/hooks/useAgentWelcome";
import { AgentSwitcherPopover as TimelineAgentSwitcher } from "@/features/workers/components/AgentSwitcherPopover";
import { buildTimelineAgentOptions } from "@/features/workers/lib/agentSelection";
export { AgentSwitcherPopover as TimelineAgentSwitcher } from "@/features/workers/components/AgentSwitcherPopover";
export { buildTimelineAgentOptions, filterTimelineAgentOptions, dispatchTimelineAgentSwitch } from "@/features/workers/lib/agentSelection";
export type { TimelineAgentOption } from "@/features/workers/lib/agentSelection";
import { useConversationSurface, useConversationPresentationClock } from "@/shared/ui/ConversationSurfaceContext";
import { queryResendSnapshot, referencesForNewChat } from "../lib/queryResend";
import React, {
  useRef,
  useEffect,
  useLayoutEffect,
  useMemo,
  useCallback,
  useState,
} from "react";
import { createPortal } from "react-dom";

const useIsomorphicLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;
import {
  useOptionalAppContext,
  useAppState,
  useAppDispatch,
} from "@/app/state/AppContext";
import { formatTimelineTime } from "@/features/timeline/components/TimelineRow";
import { ConversationStage } from "@/features/timeline/components/ConversationStage";
import { ConversationWatermark, shouldRenderConversationWatermark } from "@/features/timeline/components/ConversationWatermark";
import { isChatWatermarkEnabled } from "@/shared/config/featureFlags";
import { TimelineInteractionProvider, type TimelineInteractionValue } from "@/features/timeline/components/TimelineInteractionContext";
import { registerDesktopContextMenuTarget } from "@/shared/data/desktop/desktopContextMenu";
import { useOpenTarget } from "@/features/surfaces/hooks/useOpenTarget";
import { useTimelineTextSearch } from "@/features/timeline/components/TimelineTextSearchProvider";
import {
  SELECTED_TEXT_TARGET_REVEAL_EVENT,
  type SelectedTextTargetRevealDetail,
} from "@/shared/data/desktop/selectedTextLocate";
import {
  buildTimelineDisplayItemsFromTerminals,
  collectRunTerminals,
  nodesForDetailLevel,
  type RunTerminalInfo,
  type RunTerminalType,
  type TimelineDisplayItem,
} from "@/features/timeline/lib/timelineDisplay";
import {
  buildNodeCollapseTargets,
  buildNodeVirtualIndexMap,
  buildTextSearchRevealKey,
} from "@/features/timeline/lib/timelineTextSearch";
import {
  clearHighlights,
  waitForCurrentThenHighlightAll,
} from "@/features/timeline/lib/timelineTextSearchDom";
import { serializeRunTranscript } from "@/features/timeline/lib/runTranscript";
import { copyText } from "@/shared/utils/copy";
import { formatResponseDuration } from "@/shared/utils/formatResponseDuration";
import { readEpochMillis } from "@/shared/utils/platformTime";
import { UiButton } from "@/shared/ui/UiButton";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { resolveCurrentWorkerSummary } from "@/features/workers/lib/currentWorker";
import { resolvePreferredAgentKey } from "@/features/workers/lib/queryRouting";
import { ToolOutputTerminal } from "@/features/terminal/components/ToolOutputTerminal";
import { useViewPreviewPublisher } from "@/features/viewers/hooks/useViewPreviewTransfer";
import { ViewEmbed } from "@/features/timeline/components/ViewEmbed";
import { MailAskCard } from "./MailAskCard";
import { MarkdownContent } from "@/features/viewers/components/MarkdownContent";
import { TimelineAttachmentView } from "@/features/timeline/components/TimelineAttachmentView";
import { useI18n } from "@/shared/i18n";
import { createRequestId, getAbsoluteResourceBlob, getResourceBlob } from "@/shared/data";
import { GroupMessage } from "@/features/chats/components/GroupMessage";
import { refreshGroups } from "@/features/chats/components/GroupChats";
import { resolvePreferredRunOwner, resolveRunOwner } from "@/features/runs/lib/runOwner";
import {
  Button,
  Dropdown,
  Flex,
  Form,
  Input,
  Popover,
  Tooltip,
} from "antd";
import type { ConversationSurfaceMode } from "@/features/conversation/lib/conversationState";
import type { TimelineNode } from "@/features/timeline/lib/timelineState";
import { LogoLoading } from "@/shared/components/logo-loading";
import { DotLoading } from "@/shared/components/dot-loading";
import { resolveMainChatRuntime } from "@/features/runs/lib/runRuntimeState";
import { resolveWorkspaceFileIntent } from "@/features/surfaces/lib/openTarget";
import { useAppMessage } from "@/shared/ui/useAppMessage";
import type {
  VirtuosoHandle,
  ListRange,
  StateSnapshot,
} from "react-virtuoso";
import {
  createConversationDataSignature,
  createConversationLayoutSignature,
  getConversationScrollBookmark,
  resolveConversationRestoreIndex,
  setConversationScrollBookmark,
  type ConversationScrollBookmark,
} from "@/features/timeline/lib/conversationScrollBookmark";
import {
  CONVERSATION_AT_BOTTOM_THRESHOLD_PX,
  CONVERSATION_GESTURE_SETTLE_MS,
  CONVERSATION_GESTURE_UP_PX,
  CONVERSATION_LAYOUT_GUARD_MS,
  CONVERSATION_SCROLL_BUTTON_REVEAL_DELAY_MS,
  CONVERSATION_SCROLL_SETTLE_DELAY_MS,
  isWithinConversationFollowThreshold,
  resolveConversationFollowIntent,
  shouldPinConversationToBottom,
} from "@/features/timeline/lib/conversationFollow";
import { LOCAL_LAYOUT_TOGGLE_EVENT } from "@/shared/utils/localLayoutToggle";
import type { AgentSkill } from "@/shared/data/api/dto/agents";
import { useAgentSkillsQuery } from "@/shared/data/query/queries";
import timelineStyles from "./Timeline.module.css";
const presentationClasses = bindCssModuleClasses({ ...timelinePresentation });


const EMPTY_AGENT_SKILLS: readonly AgentSkill[] = [];

// 图片卡片按 Run 读取首个终态。普通 delta 会替换 events 数组，
// 只有终态真的变化（包括回放替换、事件裁剪）才需要通知所有交互消费者。
function useRunTerminalTypes(terminals: readonly RunTerminalInfo[]) {
  const committed = useRef(new Map<string, RunTerminalType>());
  const types = useMemo(() => {
    const next = new Map<string, RunTerminalType>();
    for (const { runId, type } of terminals) {
      if (runId && !next.has(runId)) next.set(runId, type);
    }
    const previous = committed.current;
    if (previous.size !== next.size) return next;
    for (const [runId, type] of next) {
      if (previous.get(runId) !== type) return next;
    }
    return previous;
  }, [terminals]);
  useIsomorphicLayoutEffect(() => { committed.current = types; }, [types]);
  return types;
}

type VirtualListItem =
  | {
      kind: "query";
      key: string;
      anchorId: string;
      item: Extract<TimelineDisplayItem, { kind: "query" }>;
    }
  | {
      kind: "run";
      key: string;
      item: Extract<TimelineDisplayItem, { kind: "run" }>;
    }
  | {
      kind: "standalone";
      key: string;
      item: Extract<TimelineDisplayItem, { kind: "standalone" }>;
    };

const QUERY_ANCHOR_MIN_SCROLL_WIDTH = 960;

const TIMELINE_EMPTY_CLASS_NAME =
  "timeline-empty tw:relative tw:break-words tw:whitespace-pre-line tw:text-center tw:text-[28px] tw:font-bold tw:leading-[1.35]";
const CONVERSATION_STAGE_CLASS_NAME =
  "conversation-stage tw:relative tw:min-h-0 tw:flex-1 tw:overflow-hidden tw:animate-fade-slide-in";
const CONVERSATION_STAGE_SCROLL_TO_BOTTOM_CLASS_NAME =
  presentationClasses("conversation-stage-scroll-to-bottom tw:rounded-full tw:pointer-events-auto");
// 兜底选择器：展开/收起控件都会把展开态写在 aria-expanded 上（antd Collapse 的
// header、时间线自己的折叠按钮）。已接 `notifyLocalLayoutToggle` 的模块不依赖它，
// 它只负责接住还没显式上报的可展开控件，避免新模块漏配。
const LOCAL_LAYOUT_TOGGLE_SELECTOR = ".ant-collapse-header, [aria-expanded]";
// 按钮不能放在 Virtuoso 的 Footer 里：Footer 属于滚动内容，sticky 受虚拟列表
// 视口容器（height:100%）限制，滚动一屏后就会跟着内容走。这里把它固定在
// conversation-stage 自身的定位层里，Footer 只保留列表末尾的留白。
const CONVERSATION_STAGE_SCROLL_TO_BOTTOM_DOCK_CLASS_NAME =
  "conversation-stage-scroll-to-bottom-dock tw:pointer-events-none tw:absolute tw:inset-x-0 tw:bottom-3 tw:z-10 tw:flex tw:justify-center tw:gap-2";
const CONVERSATION_STAGE_BOTTOM_SPACER_CLASS_NAME =
  "conversation-stage-bottom-spacer";
const CONVERSATION_TRANSITION_OVERLAY_CLASS_NAME =
  "conversation-transition-overlay tw:absolute tw:inset-0 tw:z-20 tw:grid tw:place-items-center tw:overflow-hidden tw:px-6";
const CONVERSATION_SCROLL_RESTORE_TIMEOUT_MS = 2_000;
const CONVERSATION_TRANSITION_SKELETON_CLASS_NAME =
  "conversation-transition-skeleton";
const CONVERSATION_TRANSITION_SKELETON_BLOCK_CLASS_NAME =
  "conversation-transition-skeleton-block";
const CONVERSATION_TRANSITION_SKELETON_QUERY_BLOCK_CLASS_NAME =
  "conversation-transition-skeleton-block is-query";
const CONVERSATION_TRANSITION_SKELETON_RUN_BLOCK_CLASS_NAME =
  "conversation-transition-skeleton-block is-run";
const CONVERSATION_TRANSITION_SKELETON_CAPTION_CLASS_NAME =
  "conversation-transition-skeleton-caption";
const CONVERSATION_TRANSITION_SKELETON_LINE_CLASS_NAME =
  "conversation-transition-skeleton-line";
const CONVERSATION_TRANSITION_SKELETON_SMALL_LINE_CLASS_NAME =
  "conversation-transition-skeleton-line is-small";
const CONVERSATION_TRANSITION_SKELETON_QUERY_PILL_CLASS_NAME =
  "conversation-transition-skeleton-query-pill";
const CONVERSATION_TRANSITION_SKELETON_DOT_CLASS_NAME =
  "conversation-transition-skeleton-dot";
const CONVERSATION_TRANSITION_SKELETON_CARD_CLASS_NAME =
  "conversation-transition-skeleton-card";
const CONVERSATION_TRANSITION_ERROR_CLASS_NAME =
  "conversation-transition-error tw:flex tw:max-w-[420px] tw:flex-col tw:items-center tw:gap-3 tw:text-center";
const TIMELINE_STACK_CLASS_NAME =
  "timeline-stack tw:relative tw:m-auto tw:min-h-full tw:w-full tw:max-w-[800px]";
const TIMELINE_STACK_EMPTY_CLASS_NAME =
  "is-empty tw:flex tw:items-end tw:justify-center";
const TIMELINE_EMPTY_SCROLL_CLASS_NAME =
  "messages-scroll tw:h-full tw:flex tw:flex-col tw:overflow-y-auto tw:bg-transparent tw:px-5 tw:pb-[26px] tw:pt-5";
const TIMELINE_QUERY_ANCHOR_RAIL_CLASS_NAME = "timeline-query-anchor-rail";
const TIMELINE_QUERY_ANCHOR_PREVIEW_CLASS_NAME =
  "timeline-query-anchor-preview tw:max-w-[360px] tw:text-xs";
const TIMELINE_QUERY_ANCHOR_PREVIEW_QUERY_CLASS_NAME =
  "timeline-query-anchor-preview-query tw:overflow-hidden tw:[display:-webkit-box] tw:[-webkit-box-orient:vertical] tw:[-webkit-line-clamp:2]";
const TIMELINE_QUERY_ANCHOR_PREVIEW_CONTENT_CLASS_NAME =
  "timeline-query-anchor-preview-content tw:overflow-hidden tw:text-ink-muted tw:[display:-webkit-box] tw:[-webkit-box-orient:vertical] tw:[-webkit-line-clamp:3]";
const TIMELINE_QUERY_ANCHOR_LINE_CLASS_NAME =
  "timeline-query-anchor-line tw:relative tw:inline-flex tw:min-h-[10px] tw:w-[26px] tw:items-center tw:justify-start tw:rounded-none tw:border-0 tw:bg-transparent tw:p-0 tw:text-ink-muted tw:opacity-0 tw:shadow-none tw:hover:bg-transparent tw:hover:text-ink-2 tw:hover:shadow-none tw:hover:outline-none tw:hover:[&_.timeline-query-anchor-line-bar]:opacity-100 tw:active:transform-none";
const TIMELINE_QUERY_ANCHOR_LINE_ACTIVE_CLASS_NAME =
  "is-active tw:[.timeline-query-anchor-rail:not(:hover)_&_.timeline-query-anchor-line-bar]:opacity-100";
const TIMELINE_QUERY_ANCHOR_LINE_BAR_CLASS_NAME =
  "timeline-query-anchor-line-bar tw:block tw:h-[2px] tw:origin-left tw:bg-ink-1 tw:opacity-30 tw:transition-[width,opacity] tw:duration-100";
const TIMELINE_META_ROW_CLASS_NAME =
  "timeline-meta-row tw:flex tw:min-w-0 tw:flex-nowrap tw:items-center tw:gap-3";
const TIMELINE_RUN_META_CLASS_NAME =
  "timeline-run-meta tw:flex tw:min-w-0 tw:flex-nowrap tw:items-center tw:gap-3 tw:mt-[4px]";
const TIMELINE_META_ACTIONS_CLASS_NAME =
  "timeline-meta-actions tw:inline-flex tw:shrink-0 tw:items-center tw:gap-1";
const TIMELINE_META_BUTTON_CLASS_NAME =
  "timeline-meta-btn ui-icon-hover-20 tw:!h-5 tw:!min-h-5 tw:!w-5 tw:!min-w-5 tw:!rounded-lg tw:!p-0 tw:text-ink-muted tw:[&_.material-icon]:text-sm tw:[&_.ui-btn-label]:inline-flex tw:[&_.ui-btn-label]:items-center tw:[&_.ui-btn-label]:gap-1";
const TIMELINE_RUN_ACTION_BUTTON_CLASS_NAME =
  `timeline-meta-btn ui-icon-hover-20 ${timelineStyles.runActionButton}`;
const TIMELINE_META_BUTTON_DOWNVOTED_CLASS_NAME =
  "is-downvoted tw:bg-[color-mix(in_srgb,var(--accent-danger)_12%,transparent)] tw:text-[color-mix(in_srgb,var(--accent-danger)_78%,var(--ink-1))]";
const TIMELINE_ROW_TIME_CLASS_NAME =
  presentationClasses("timeline-row-time tw:ml-auto tw:shrink-0 tw:pl-2 tw:text-[12px] tw:leading-none tw:text-ink-muted tw:tracking-[0.02em]");
const TIMELINE_RUN_INFO_CLASS_NAME =
  "timeline-run-info tw:inline-flex tw:min-w-0 tw:shrink-0 tw:items-center tw:gap-2";
const TIMELINE_RUN_TIME_CLASS_NAME =
  "timeline-run-time tw:shrink-0 tw:text-[12px] tw:leading-none tw:text-ink-muted tw:tracking-[0.02em]";

// 保持列表末尾原有的留白高度，让浮动的“滚动到底部”按钮落在空白带里，
// 不遮挡最后一条消息。
const ConversationStageBottomSpacer: React.FC = () => (
  <div
    className={CONVERSATION_STAGE_BOTTOM_SPACER_CLASS_NAME}
    aria-hidden="true"
  />
);

export function shouldEnableQueryAnchors(width: number): boolean {
  return Number.isFinite(width) && width >= QUERY_ANCHOR_MIN_SCROLL_WIDTH;
}

function buildQueryAnchorId(nodeId: string): string {
  return `query-${nodeId}`;
}

function findLastRunContentText(
  item: Extract<TimelineDisplayItem, { kind: "run" }>,
): string {
  const nodes = Array.isArray(item.nodes) ? item.nodes : [];
  for (let index = nodes.length - 1; index >= 0; index -= 1) {
    const node = nodes[index];
    if (node?.kind !== "content") continue;
    const text = String(node.text || "").trim();
    if (text) return text;
  }
  return "";
}

const RunElapsedTime: React.FC<{ startTimeMs: number | null }> = ({
  startTimeMs,
}) => {
  const { t } = useI18n();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (startTimeMs == null) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [startTimeMs]);

  if (startTimeMs == null)
    return <div>{t("conversationStage.scrollToBottom")}</div>;

  const duration = formatResponseDuration(Math.max(0, now - startTimeMs), t);
  return (
    <Flex vertical align="center">
      <div>{t("conversationStage.scrollToBottom")}</div>
      <div className="tw:text-xs tw:text-text-muted">
        {t("timeline.run.processed", { duration })}
      </div>
    </Flex>
  );
};

function buildVirtualItemsDataSignature(
  items: readonly VirtualListItem[],
  expandedTaskGroups: Record<string, boolean>,
  expandedRunCollapses: Record<string, boolean>,
): string {
  const itemRevisions = items.map((item) => {
    let revision = "";
    try {
      revision = JSON.stringify(item.item);
    } catch {
      revision = item.key;
    }
    return [
      item.key,
      revision,
      Boolean(expandedTaskGroups[item.key]),
      Boolean(expandedRunCollapses[item.key]),
    ];
  });
  return createConversationDataSignature([
    ...itemRevisions,
    Object.entries(expandedTaskGroups).sort(([left], [right]) =>
      left.localeCompare(right),
    ),
    Object.entries(expandedRunCollapses).sort(([left], [right]) =>
      left.localeCompare(right),
    ),
  ]);
}

function readRootFontSize(): string {
  if (
    typeof document === "undefined" ||
    typeof getComputedStyle !== "function"
  ) {
    return "";
  }
  return getComputedStyle(document.documentElement).fontSize;
}

function findVisibleConversationAnchor(
  scroller: HTMLElement,
  itemKeys: readonly string[],
): { key: string; index: number; offset: number } | null {
  const viewportRect = scroller.getBoundingClientRect();
  const elements = scroller.querySelectorAll<HTMLElement>(
    "[data-conversation-item-key]",
  );
  for (const element of elements) {
    const rect = element.getBoundingClientRect();
    if (rect.bottom <= viewportRect.top || rect.top >= viewportRect.bottom) {
      continue;
    }
    const key = String(element.dataset.conversationItemKey || "").trim();
    const index = itemKeys.indexOf(key);
    if (key && index >= 0) {
      return { key, index, offset: rect.top - viewportRect.top };
    }
  }
  return null;
}

function findConversationItemElement(
  scroller: HTMLElement,
  itemKey: string,
): HTMLElement | null {
  const elements = scroller.querySelectorAll<HTMLElement>(
    "[data-conversation-item-key]",
  );
  for (const element of elements) {
    if (element.dataset.conversationItemKey === itemKey) return element;
  }
  return null;
}

function isConversationScrollerAtBottom(scroller: HTMLElement): boolean {
  const maximumScrollTop = Math.max(
    0,
    scroller.scrollHeight - scroller.clientHeight,
  );
  return maximumScrollTop - scroller.scrollTop <= 1;
}

function ConversationTransitionOverlay({
  busy,
  error,
  phase,
  onRetry,
  onTransitionEnd,
  retryLabel,
}: {
  busy: boolean;
  error: string;
  phase: "visible" | "exiting";
  onRetry: () => void;
  onTransitionEnd: (event: React.TransitionEvent<HTMLDivElement>) => void;
  retryLabel: string;
}) {
  return (
    <div
      className={[
        CONVERSATION_TRANSITION_OVERLAY_CLASS_NAME,
        phase === "exiting" ? "is-exiting" : "is-visible",
      ].join(" ")}
      aria-busy={busy}
      data-transition-phase={phase}
      onTransitionEnd={onTransitionEnd}
      role={error ? "alert" : "status"}
    >
      {error ? (
        <div className={CONVERSATION_TRANSITION_ERROR_CLASS_NAME}>
          <MaterialIcon name="error" />
          <strong>{error}</strong>
          <UiButton size="sm" onClick={onRetry}>
            {retryLabel}
          </UiButton>
        </div>
      ) : (
        <div
          className={CONVERSATION_TRANSITION_SKELETON_CLASS_NAME}
          aria-hidden="true"
        >
          <div
            className={CONVERSATION_TRANSITION_SKELETON_QUERY_BLOCK_CLASS_NAME}
          >
            <div
              className={CONVERSATION_TRANSITION_SKELETON_QUERY_PILL_CLASS_NAME}
            />
            <div
              className={`${CONVERSATION_TRANSITION_SKELETON_SMALL_LINE_CLASS_NAME} tw:w-24 tw:mr-[10px]`}
            />
          </div>
          <div className={CONVERSATION_TRANSITION_SKELETON_BLOCK_CLASS_NAME}>
            <div
              className={CONVERSATION_TRANSITION_SKELETON_CAPTION_CLASS_NAME}
            >
              <span
                className={CONVERSATION_TRANSITION_SKELETON_DOT_CLASS_NAME}
              />
              <span
                className={`${CONVERSATION_TRANSITION_SKELETON_LINE_CLASS_NAME} tw:w-20`}
              />
            </div>
          </div>
          <div
            className={CONVERSATION_TRANSITION_SKELETON_RUN_BLOCK_CLASS_NAME}
          >
            <div className={CONVERSATION_TRANSITION_SKELETON_CARD_CLASS_NAME}>
              <div
                className={`${CONVERSATION_TRANSITION_SKELETON_SMALL_LINE_CLASS_NAME} tw:w-[38%]`}
              />
              <div
                className={`${CONVERSATION_TRANSITION_SKELETON_SMALL_LINE_CLASS_NAME} tw:w-[56%]`}
              />
              <div
                className={`${CONVERSATION_TRANSITION_SKELETON_SMALL_LINE_CLASS_NAME} tw:w-[48%]`}
              />
            </div>
          </div>
          <div className={CONVERSATION_TRANSITION_SKELETON_BLOCK_CLASS_NAME}>
            <div
              className={CONVERSATION_TRANSITION_SKELETON_CAPTION_CLASS_NAME}
            >
              <span
                className={`${CONVERSATION_TRANSITION_SKELETON_DOT_CLASS_NAME} dot-blue`}
              />
              <span
                className={`${CONVERSATION_TRANSITION_SKELETON_LINE_CLASS_NAME} tw:w-20`}
              />
            </div>
          </div>
          <div
            className={CONVERSATION_TRANSITION_SKELETON_RUN_BLOCK_CLASS_NAME}
          >
            <div
              className={`${CONVERSATION_TRANSITION_SKELETON_CARD_CLASS_NAME} tw:h-[70px]`}
            />
            <div
              className={`${CONVERSATION_TRANSITION_SKELETON_CARD_CLASS_NAME} tw:h-[70px]`}
            />
          </div>

          <div className={CONVERSATION_TRANSITION_SKELETON_BLOCK_CLASS_NAME}>
            <div
              className={CONVERSATION_TRANSITION_SKELETON_CAPTION_CLASS_NAME}
            >
              <span
                className={`${CONVERSATION_TRANSITION_SKELETON_DOT_CLASS_NAME} dot-green`}
              />
              <span
                className={`${CONVERSATION_TRANSITION_SKELETON_LINE_CLASS_NAME} tw:w-[70%]`}
              />
            </div>
          </div>

          <div
            className={CONVERSATION_TRANSITION_SKELETON_RUN_BLOCK_CLASS_NAME}
          >
            <span
              className={`${CONVERSATION_TRANSITION_SKELETON_LINE_CLASS_NAME} tw:w-[90%]`}
            />
            <span
              className={`${CONVERSATION_TRANSITION_SKELETON_LINE_CLASS_NAME} tw:w-[80%]`}
            />
            <span
              className={`${CONVERSATION_TRANSITION_SKELETON_LINE_CLASS_NAME} tw:w-[40%]`}
            />
          </div>
        </div>
      )}
    </div>
  );
}

interface ConversationStageProps {
  mainChat?: MainChat;
  surfaceMode: ConversationSurfaceMode;
  deriveChatAction: {
    isDisabled: (runId: string) => boolean;
    execute: (runId: string) => Promise<void>;
  };
  onFeedback: (
    runId: string,
    downvoted: boolean,
    comment?: string,
  ) => Promise<void>;
  expectedChatId?: string;
  showEmptyState?: boolean;
  /** Share the full chat timeline with a host-owned, observation-only surface. */
  readOnly?: boolean;
  onResendInNewChat?: (message: string, snapshot?: import("../lib/queryResend").QueryResendSnapshot) => void;
}

export const ConnectedConversationStage: React.FC<ConversationStageProps> = ({ mainChat, ...props }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const fileDrop = useConversationFileDropTarget();
  const group = mainChat?.group;
  return (
    <div className={CONVERSATION_STAGE_CLASS_NAME} ref={containerRef} {...(group ? {} : fileDrop.handlers)}>
      {group ? <ConversationStage group={group} refreshGroups={refreshGroups} GroupMessage={GroupMessage} /> : <ChatTimeline {...props} mainChat={mainChat} containerRef={containerRef} />}
    </div>
  );
};

// Private Run subscriptions, tool actions and scroll bookmarks have no public
// group counterpart. Keep them scoped to the personal source of the same stage.
const ChatTimeline: React.FC<ConversationStageProps & { containerRef: React.RefObject<HTMLDivElement> }> = ({
  containerRef,
  mainChat,
  surfaceMode,
  deriveChatAction,
  onFeedback,
  expectedChatId,
  showEmptyState = true,
  readOnly = false,
  onResendInNewChat,
}) => {
  const { t } = useI18n();
  const message = useAppMessage();
  const state = useAppState();
  const reading = useReadAloud(state.chatId, !readOnly && state.inputMode !== "voice"
    ? state.voiceChat?.capabilities?.readAloud : undefined, () => message.error(t("timeline.run.readAloudFailed")),
    resolveStorageIdentity(state.accessToken));
  const [readingButton, setReadingButton] = useState<HTMLButtonElement | null>(null);
  const [readingOffscreen, setReadingOffscreen] = useState(false);
  useEffect(() => {
    if (!readingButton || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setReadingOffscreen(!entry.isIntersecting));
    observer.observe(readingButton);
    return () => observer.disconnect();
  }, [readingButton]);
  useViewPreviewPublisher(isDesktopAppMode() || surfaceMode === "main" ? state.chatId : "", state.timelineNodes);
  const dispatch = useAppDispatch();
  const appContext = useOptionalAppContext();
  const openTarget = useOpenTarget();
  const virtuosoRef = useRef<VirtuosoHandle>(null);
  const scrollerRef = useRef<HTMLElement | null>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const statusTimerRef = useRef<Map<string, number>>(new Map());
  const [actionStatus, setActionStatus] = useState<Record<string, string>>({});
  const [queryAnchorsEnabled, setQueryAnchorsEnabled] = useState(false);
  const [queryAnchorRailHost, setQueryAnchorRailHost] = useState<HTMLElement | null>(null);
  const [activeQueryAnchorId, setActiveQueryAnchorId] = useState("");
  const [derivingRunId, setDerivingRunId] = useState("");
  const [expandedTaskGroups, setExpandedTaskGroups] = useState<
    Record<string, boolean>
  >({});
  const [expandedRunCollapses, setExpandedRunCollapses] = useState<
    Record<string, boolean>
  >({});
  const [scrollToBottomVisible, setScrollToBottomVisible] = useState(false);
  // 用户展开局部区块期间把 followOutput 直接切成布尔 false：函数值挡不住
  // react-virtuoso 内部的“条目长高就贴底”（scrolling to bottom due to
  // increased size），那条路径会在条目长高后自己 scrollTo 到列表底部。
  const [layoutFrozen, setLayoutFrozen] = useState(false);
  // 阅读历史时冻结时间线内容：手指滚动期间不再重渲染流式正文，
  // 避免新内容导致整行位置变化。松手/惯性结束后再一次性补最新内容。
  const [timelineFrozen, setTimelineFrozen] = useState(false);
  const [containerWidth, setContainerWidth] = useState(0);
  const isAtBottomRef = useRef(true);
  // 跟随意图独立于“当前是否在底部”：内容长高会让 atBottom 短暂变 false，
  // 但只有用户主动上滚才应该退出跟随。
  const followActiveRef = useRef(true);
  const lastScrollerScrollTopRef = useRef(0);
  // 累计向上位移：手机触摸单帧只有不到 1px，单帧差值识别不了“慢慢上滑”。
  const scrollUpDistanceRef = useRef(0);
  // 手指手势与抬起后的惯性期。期间不自动写 scrollTop：程序化滚动和原生
  // 触摸手势同时改 scrollTop 会让视口在两者之间反复跳动。active 表示手指按住，
  // settleUntil 覆盖抬手后的惯性，moved 表示这次手势真的上滑过（纯点按不延长窗口）。
  const gestureRef = useRef({ active: false, settleUntil: 0, moved: false });
  const gestureSettleTimerRef = useRef<number | null>(null);
  const touchStartRef = useRef<{ y: number; scrollTop: number } | null>(null);
  const lastTouchYRef = useRef<number | null>(null);
  const pinFrameRef = useRef<number | null>(null);
  // 用户展开/收起条目内局部区块后，视口归用户：不再按新输出贴底，直到用户
  // 自己回到真实底部。用状态而不是固定时间窗，是因为展开内容的高度经常晚到
  // （工具输出终端、图片、VIEW iframe），一次性判定会在窗口过期后又贴回底部。
  const layoutOwnedRef = useRef(false);
  // 展开瞬间的最小免贴底保护期：Virtuoso 可能还拿旧高度报“仍在底部”，
  // 这段时间即使跟随被误恢复也不允许贴底。
  const layoutGuardUntilRef = useRef(0);
  // 展开瞬间的滚动位置硬保护：保护期内任何非用户写 scrollTop 都还原到锚点，
  // 兜住虚拟列表测量补偿、原生滚动锚定等我们控制不到的程序化滚动。
  const layoutAnchorTopRef = useRef(0);
  const layoutAnchorUntilRef = useRef(0);
  const layoutAnchorRestoresRef = useRef(0);
  // 用户是否真的开始了滚动（滚轮、拖动、触摸滑、键盘、拖滚动条）。只有真实
  // 滚动才允许结束“视口归用户”和撤销位置保护：展开瞬间 Virtuoso/测量补偿
  // 也会派发 scroll 事件，不能把它们当成用户回到顶部。
  const userScrollIntentRef = useRef(false);
  const explicitScrollTimerRef = useRef<number | null>(null);
  const scrollToBottomRevealTimerRef = useRef<number | null>(null);
  const restorationReadyRef = useRef(false);
  const scrollerGestureCleanupRef = useRef<(() => void) | null>(null);
  const restoringRef = useRef(false);
  const restoreTargetModeRef = useRef<"anchor" | "bottom" | null>(null);
  const restoreAtBottomObservedRef = useRef(false);
  const rangeRef = useRef<ListRange>({ startIndex: 0, endIndex: 0 });
  const saveTimerRef = useRef<number | null>(null);
  const restoredTransitionRef = useRef<{
    seq: number;
    targetChatId: string;
  } | null>(null);
  const restoreAttemptRef = useRef<{
    seq: number;
    targetChatId: string;
    startedAt: number;
  } | null>(null);
  const lastScrollRequestIdRef = useRef(
    state.conversationScrollRequest?.id || 0,
  );
  const currentWorker = resolveCurrentWorkerSummary(state);
  const mainChatRuntime = appContext
    ? resolveMainChatRuntime(
        appContext.stateRef,
        appContext.activeQuerySessionRequestIdRef,
        appContext.querySessionsRef,
      )
    : null;
  const isMainChatRunning = Boolean(mainChatRuntime?.running);

  const timelineAgentOptions = useMemo(
    () =>
      buildTimelineAgentOptions({
        agents: state.agents,
        workerRows: state.workerRows,
        currentWorker,
      }),
    [currentWorker, state.agents, state.workerRows],
  );
  const canSwitchEmptyAgent =
    mainChat?.mode !== "work" && currentWorker?.type === "agent" &&
    timelineAgentOptions.some(
      (option) => option.key !== currentWorker.sourceId,
    );

  const detailLevel = chatDetailLevel(state);
  const activityRunId = mainChatRuntime?.runId || state.currentChatActiveRun?.runId || state.runId;
  const activityChatId = expectedChatId || state.chatTransition?.targetChatId || state.chatId;
  const activityScopeKey = JSON.stringify([activityChatId, activityRunId]);
  const conversationRunning =
    activityChatId === state.chatId &&
    Boolean(isMainChatRunning || state.streaming || state.currentChatActiveRun);
  const rawTimelineNodes = useMemo(() => state.timelineOrder
    .map(id => state.timelineNodes.get(id))
    .filter((node): node is TimelineNode => Boolean(node)), [state.timelineOrder, state.timelineNodes]);
  const activityTimelineNodes = useRunActivityTimeline(rawTimelineNodes, {
    scopeKey: activityScopeKey,
    runId: activityRunId,
    active: conversationRunning,
    detailLevel,
    events: state.events,
  });
  const timelineEntries = useMemo(() => nodesForDetailLevel(activityTimelineNodes, detailLevel),
    [activityTimelineNodes, detailLevel]);
  const currentAgentKey =
    currentWorker?.type === "agent"
      ? String(currentWorker.sourceId || "").trim()
      : "";
  const { greeting } = useAgentWelcome(currentAgentKey, !state.chatId && showEmptyState);
  const hasSkillReferences = useMemo(
    () => timelineEntries.some((node) => referenceIds(node.references, "skill").length > 0),
    [timelineEntries],
  );
  const skillCatalogQuery = useAgentSkillsQuery(currentAgentKey, {
    enabled: Boolean(!readOnly && currentAgentKey && hasSkillReferences),
  });
  const activeAgentSkills =
    skillCatalogQuery.data?.skills ?? EMPTY_AGENT_SKILLS;
  const terminals = useMemo(() => collectRunTerminals(state.events), [state.events]);
  const terminalTypes = useRunTerminalTypes(terminals);
  const displayItems = useMemo(() => {
    return buildTimelineDisplayItemsFromTerminals(
      timelineEntries,
      terminals,
      state.taskItemsById,
      // attach 续接观察的 run 没有 query 头，events 里也暂无终结事件；
      // 传入活跃 run 标记，避免流式期间的节点全部退化为 standalone
      { hasActiveRun: Boolean(state.currentChatActiveRun) },
    );
  }, [
    timelineEntries,
    terminals,
    state.taskItemsById,
    state.currentChatActiveRun,
  ]);

  const expandRunCollapse = useCallback((key: string) => {
    setExpandedRunCollapses((current) =>
      current[key] ? current : { ...current, [key]: true },
    );
  }, []);

  const expandTaskGroup = useCallback((key: string) => {
    setExpandedTaskGroups((current) =>
      current[key] ? current : { ...current, [key]: true },
    );
  }, []);

  const textSearch = useTimelineTextSearch();
  const refreshHighlights =
    textSearch?.refreshHighlights ?? (() => undefined);

  const nodeVirtualIndexMap = useMemo(
    () => buildNodeVirtualIndexMap(displayItems),
    [displayItems],
  );
  const collapseTargets = useMemo(
    () => buildNodeCollapseTargets(displayItems),
    [displayItems],
  );

  const revealTimelineNode = useCallback(
    (nodeId: string, behavior: "auto" | "smooth" = "smooth"): boolean => {
      const virtualIndex = nodeVirtualIndexMap.get(nodeId);
      if (virtualIndex == null) return false;
      const runKey = collapseTargets.runKeyByNodeId.get(nodeId);
      if (runKey && !expandedRunCollapses[runKey]) expandRunCollapse(runKey);
      const taskGroupKey = collapseTargets.taskGroupKeyByNodeId.get(nodeId);
      if (taskGroupKey && !expandedTaskGroups[taskGroupKey]) {
        expandTaskGroup(taskGroupKey);
      }
      // 定位/引用跳转是用户主动导航，撤销展开瞬间的位置硬保护。
      layoutAnchorUntilRef.current = 0;
      virtuosoRef.current?.scrollToIndex({
        index: virtualIndex,
        behavior,
        align: "center",
      });
      return true;
    },
    [
      collapseTargets,
      expandedRunCollapses,
      expandedTaskGroups,
      expandRunCollapse,
      expandTaskGroup,
      nodeVirtualIndexMap,
    ],
  );

  /** 当前命中位置（会话 + 关键词 + 节点 + 序数）的稳定标识，只由它决定要不要滚动。 */
  const textSearchRevealKey = useMemo(() => {
    if (!textSearch || !textSearch.open || textSearch.activeIndex < 0) return "";
    return buildTextSearchRevealKey(
      state.chatId,
      textSearch.query,
      textSearch.matches.matches[textSearch.activeIndex],
    );
  }, [state.chatId, textSearch]);

  const revealedSearchKeyRef = useRef("");

  useEffect(() => {
    if (!textSearch || !textSearch.open || !textSearchRevealKey) {
      revealedSearchKeyRef.current = "";
      clearHighlights();
      return;
    }

    // 命中位置没变（只是流式更新换了 matches / searchableNodeIds 的身份）时只重建高亮：
    // 否则运行中每个 chunk 都会把视口拖回命中处，用户根本滚不到底部。
    if (revealedSearchKeyRef.current === textSearchRevealKey) {
      refreshHighlights();
      return;
    }
    revealedSearchKeyRef.current = textSearchRevealKey;

    const match = textSearch.matches.matches[textSearch.activeIndex];
    if (!match) return;

    revealTimelineNode(match.nodeId);
    waitForCurrentThenHighlightAll(
      match.nodeId,
      textSearch.query,
      textSearch.searchableNodeIds,
      match.nodeId,
      match.ordinalInNode,
    );
  }, [
    refreshHighlights,
    revealTimelineNode,
    state.chatId,
    textSearch,
    textSearchRevealKey,
  ]);

  useEffect(() => {
    const reveal = (event: Event) => {
      const detail = (event as CustomEvent<SelectedTextTargetRevealDetail>)
        .detail;
      if (!detail || detail.handled) return;
      if (revealTimelineNode(detail.nodeId, "auto")) detail.handled = true;
    };
    window.addEventListener(SELECTED_TEXT_TARGET_REVEAL_EVENT, reveal);
    return () =>
      window.removeEventListener(SELECTED_TEXT_TARGET_REVEAL_EVENT, reveal);
  }, [revealTimelineNode]);

  const runStartedAt = useMemo(() => {
    if (!isMainChatRunning && !state.streaming) return null;
    const lastQuery = displayItems?.findLast((event) => event.kind === "query");
    if (!lastQuery) return null;
    const timestamp = lastQuery.node.ts;
    if (timestamp) return readEpochMillis(timestamp) ?? null;
    return null;
  }, [isMainChatRunning, state.streaming, displayItems]);

  const queryAnchorItems = useMemo(() => {
    const anchors: Array<{
      key: string;
      anchorId: string;
      queryText: string;
      lastRunContent: string;
    }> = [];
    for (let index = 0; index < displayItems.length; index += 1) {
      const item = displayItems[index];
      // Anchors list the user's questions; Agent-delivered input is not one.
      if (item.kind !== "query" || item.node.inbound) continue;

      const nextItem = displayItems[index + 1];
      anchors.push({
        key: item.key,
        anchorId: buildQueryAnchorId(item.node.id),
        queryText:
          String(item.node.text || "").trim() || t("timeline.query.noText"),
        lastRunContent:
          nextItem?.kind === "run" ? findLastRunContentText(nextItem) : "",
      });
    }
    return anchors;
  }, [displayItems, t]);

  const virtualItems = useMemo((): VirtualListItem[] => {
    return displayItems.map((item) => {
      if (item.kind === "query") {
        return {
          kind: "query",
          key: item.key,
          anchorId: buildQueryAnchorId(item.node.id),
          item,
        };
      }
      if (item.kind === "run") {
        return { kind: "run", key: item.key, item };
      }
      return { kind: "standalone", key: item.key, item };
    });
  }, [displayItems]);

  const frozenVirtualItemsRef = useRef(virtualItems);
  if (!timelineFrozen) frozenVirtualItemsRef.current = virtualItems;
  const renderedVirtualItems = timelineFrozen
    ? frozenVirtualItemsRef.current
    : virtualItems;

  const virtualItemKeys = useMemo(
    () => virtualItems.map((item) => item.key),
    [virtualItems],
  );
  // 流式更新大多没有可复用的书签。仅在保存或校验候选快照时序列化这版数据，
  // 各调用点共享同一结果，书签中只保存签名和数字，不持有历史节点。
  const getDataSignature = useMemo(() => {
    let signature: string | undefined;
    return () => signature ??= buildVirtualItemsDataSignature(
      virtualItems, expandedTaskGroups, expandedRunCollapses,
    );
  }, [expandedRunCollapses, expandedTaskGroups, virtualItems]);
  const textLength = useMemo(() => {
    let length = 0;
    for (const node of timelineEntries) {
      if (node.inbound?.child) continue;
      length += (node.text?.length ?? 0) + (node.argsText?.length ?? 0) + (node.result?.text?.length ?? 0);
      for (const segment of node.toolOutput?.segments ?? []) length += segment.text.length;
    }
    return length;
  }, [timelineEntries]);
  const layoutSignature = useMemo(
    () =>
      createConversationLayoutSignature({
        surfaceMode,
        containerWidth,
        themeMode: state.themeMode,
        rootFontSize: readRootFontSize(),
      }),
    [containerWidth, state.themeMode, surfaceMode],
  );
  const currentBookmark = useMemo(
    () =>
      state.chatId
        ? getConversationScrollBookmark({ surfaceMode, chatId: state.chatId })
        : null,
    [getDataSignature, layoutSignature, state.chatId, surfaceMode],
  );
  // 组件重新挂载（例如切换 Surface）时 transition 可能早已 ready，恢复流程不会再跑。
  // 等容器量出真实宽度后再按已保存书签决定是否跟随，避免图片等晚到布局
  // 把中部阅读位置拽回底部。
  const initialFollowResolvedRef = useRef(false);
  useIsomorphicLayoutEffect(() => {
    if (initialFollowResolvedRef.current) return;
    if (containerWidth <= 0) return;
    initialFollowResolvedRef.current = true;
    if (!currentBookmark) return;
    const bookmarkMatchesTimeline =
      currentBookmark.layoutSignature === layoutSignature &&
      currentBookmark.dataSignature === getDataSignature();
    followActiveRef.current = bookmarkMatchesTimeline
      ? currentBookmark.atBottom
      : true;
    layoutOwnedRef.current = false;
    layoutGuardUntilRef.current = 0;
    setLayoutFrozen(false);
  }, [containerWidth]);
  const transition = state.chatTransition;
  const sharedPresentation = useConversationSurface();
  // Local fallback for independently mounted timelines; shells share one clock.
  const targetChatId =
    expectedChatId || transition?.targetChatId || state.chatId;
  const matchingTransition =
    transition?.targetChatId === targetChatId ? transition : null;
  const mismatch = Boolean(targetChatId && targetChatId !== state.chatId);
  const background =
    !mismatch && matchingTransition?.displayMode === "background";
  const localPresentation = useConversationPresentationClock(
    {
      targetChatId,
      identity: `${targetChatId}:${matchingTransition?.seq || "route"}`,
      pending:
        mismatch ||
        (!background &&
          Boolean(
            matchingTransition &&
            ["loading", "applying", "restoring"].includes(
              matchingTransition.phase,
            ),
          )),
      error:
        matchingTransition?.phase === "error" ? matchingTransition.error : "",
      background,
    },
    !sharedPresentation,
  );
  const presentation = sharedPresentation || localPresentation;
  const restorationReady = presentation.restorationReady;
  restorationReadyRef.current = restorationReady;
  const matchingSnapshot = Boolean(
    currentBookmark?.snapshot &&
    currentBookmark.layoutSignature === layoutSignature &&
    (currentBookmark.textLength === undefined || currentBookmark.textLength === textLength) &&
    currentBookmark.dataSignature === getDataSignature(),
  )
    ? currentBookmark?.snapshot
    : undefined;
  const virtuosoInstanceKey = `${surfaceMode}:${state.chatId}:${
    transition?.kind === "same-chat-reload" &&
    transition.targetChatId === state.chatId
      ? transition.seq
      : 0
  }`;

  const flashActionStatus = useCallback((key: string, text: string) => {
    const existing = statusTimerRef.current.get(key);
    if (existing) {
      window.clearTimeout(existing);
    }
    setActionStatus((current) => ({ ...current, [key]: text }));
    const timer = window.setTimeout(() => {
      setActionStatus((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
      statusTimerRef.current.delete(key);
    }, 1600);
    statusTimerRef.current.set(key, timer);
  }, []);

  const handleCopy = useCallback(
    async (key: string, text: string) => {
      try {
        await copyText(text);
        flashActionStatus(key, t("timeline.toolPill.copy.copied"));
        message.success(t("timeline.toolPill.copy.copied"));
      } catch {
        flashActionStatus(key, t("timeline.toolPill.copy.failed"));
        message.error(t("timeline.toolPill.copy.failed"));
      }
    },
    [flashActionStatus, message, t],
  );

  const agentExecutionBlocked = readOnly || isAgentExecutionBlocked(state);

  const handleResend = useCallback(
    (text: string, snapshot: import("../lib/queryResend").QueryResendSnapshot) => {
      if (agentExecutionBlocked || isMainChatRunning || !text.trim() || hasUrlReference(snapshot.references)) return;
      window.dispatchEvent(
        new CustomEvent("agent:send-message", { detail: { message: text, ...snapshot } }),
      );
    },
    [agentExecutionBlocked, isMainChatRunning],
  );

  const handleResendInNewChat = useCallback(
    (text: string, snapshot: import("../lib/queryResend").QueryResendSnapshot) => {
      const messageText = text.trim();
      if (agentExecutionBlocked || isMainChatRunning || !messageText) return;
      if (onResendInNewChat) {
        onResendInNewChat(messageText, snapshot);
        return;
      }

      const workerDetail: Record<string, string | boolean> = {
        preserveWorkerContext: true,
        focusComposerOnComplete: false,
      };
      let references: unknown[];
      try { references = referencesForNewChat(snapshot.references, state.chatId, currentWorker?.type === "agent" ? currentWorker.sourceId : ""); }
      catch { message.error(t("timeline.query.resendInNewChatFailed")); return; }
      const sendDetail: Record<string, unknown> = { message: messageText, references };
      if (currentWorker?.type === "agent" && currentWorker.sourceId) {
        workerDetail.agentKey = currentWorker.sourceId;
        sendDetail.agentKey = currentWorker.sourceId;
      }

      window.dispatchEvent(
        new CustomEvent("agent:start-new-conversation", {
          detail: workerDetail,
        }),
      );
      window.dispatchEvent(
        new CustomEvent("agent:send-message", { detail: sendDetail }),
      );
    },
    [agentExecutionBlocked, currentWorker, isMainChatRunning, onResendInNewChat, state.chatId, message, t],
  );

  const handleDeriveChat = useCallback(
    async (runId: string) => {
      if (readOnly || deriveChatAction.isDisabled(runId)) return;

      setDerivingRunId(runId);
      try {
        await deriveChatAction.execute(runId);
      } finally {
        setDerivingRunId((current) => (current === runId ? "" : current));
      }
    },
    [deriveChatAction, readOnly],
  );

  const captureCurrentBookmark = useCallback(() => {
    const chatId = String(state.chatId || "").trim();
    if (!chatId || restoringRef.current) return;
    const fallbackIndex = Math.max(
      0,
      Math.min(virtualItemKeys.length - 1, rangeRef.current.startIndex || 0),
    );
    const visibleAnchor = scrollerRef.current
      ? findVisibleConversationAnchor(scrollerRef.current, virtualItemKeys)
      : null;
    const anchorIndex = visibleAnchor?.index ?? fallbackIndex;
    const anchorItemKey =
      visibleAnchor?.key || virtualItemKeys[anchorIndex] || null;
    const bookmarkBase: ConversationScrollBookmark = {
      anchorItemKey,
      anchorIndex,
      previousItemKey:
        anchorIndex > 0 ? virtualItemKeys[anchorIndex - 1] || null : null,
      nextItemKey: virtualItemKeys[anchorIndex + 1] || null,
      anchorOffset: visibleAnchor?.offset || 0,
      atBottom: isAtBottomRef.current,
      dataSignature: getDataSignature(),
      textLength,
      layoutSignature,
      savedAt: Date.now(),
    };
    const commit = (snapshot?: StateSnapshot) => {
      setConversationScrollBookmark(
        { surfaceMode, chatId },
        { ...bookmarkBase, ...(snapshot ? { snapshot } : {}) },
      );
    };
    if (virtuosoRef.current) {
      virtuosoRef.current.getState((snapshot) => commit(snapshot));
    } else {
      commit();
    }
  }, [
    getDataSignature,
    textLength,
    layoutSignature,
    state.chatId,
    surfaceMode,
    virtualItemKeys,
  ]);

  const captureCurrentBookmarkRef = useRef(captureCurrentBookmark);
  captureCurrentBookmarkRef.current = captureCurrentBookmark;

  useIsomorphicLayoutEffect(() => {
    const viewportHandle = appContext?.conversationViewportRef;
    if (!viewportHandle) return;
    const handle = {
      captureCurrent: () => captureCurrentBookmarkRef.current(),
    };
    viewportHandle.current = handle;
    return () => {
      captureCurrentBookmarkRef.current();
      if (viewportHandle.current === handle) {
        viewportHandle.current = null;
      }
    };
  }, [appContext?.conversationViewportRef]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        captureCurrentBookmarkRef.current();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  const clearScrollToBottomRevealTimer = useCallback(() => {
    if (scrollToBottomRevealTimerRef.current !== null) {
      window.clearTimeout(scrollToBottomRevealTimerRef.current);
      scrollToBottomRevealTimerRef.current = null;
    }
  }, []);

  const hideScrollToBottom = useCallback(() => {
    clearScrollToBottomRevealTimer();
    setScrollToBottomVisible(false);
  }, [clearScrollToBottomRevealTimer]);

  const showScrollToBottom = useCallback(() => {
    clearScrollToBottomRevealTimer();
    setScrollToBottomVisible(true);
  }, [clearScrollToBottomRevealTimer]);

  // 生长把内容顶出视口时先给贴底一帧机会；只有缺口真的留在那里才亮按钮。
  const revealScrollToBottomLater = useCallback(() => {
    if (scrollToBottomRevealTimerRef.current !== null) return;
    scrollToBottomRevealTimerRef.current = window.setTimeout(() => {
      scrollToBottomRevealTimerRef.current = null;
      const scroller = scrollerRef.current;
      if (!scroller) return;
      // 以真实滚动位置为准：期间可能已经贴底，只是 atBottom 回调还没回来。
      if (
        isWithinConversationFollowThreshold({
          scrollHeight: scroller.scrollHeight,
          clientHeight: scroller.clientHeight,
          scrollTop: scroller.scrollTop,
        })
      ) {
        return;
      }
      setScrollToBottomVisible(true);
    }, CONVERSATION_SCROLL_BUTTON_REVEAL_DELAY_MS);
  }, []);

  const isUserGestureActive = useCallback(
    () =>
      gestureRef.current.active ||
      Date.now() < gestureRef.current.settleUntil,
    [],
  );

  const isScrollerAtBottom = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return false;
    return isWithinConversationFollowThreshold({
      scrollHeight: scroller.scrollHeight,
      clientHeight: scroller.clientHeight,
      scrollTop: scroller.scrollTop,
    });
  }, []);

  const cancelPendingPin = useCallback(() => {
    if (pinFrameRef.current !== null) {
      window.cancelAnimationFrame(pinFrameRef.current);
      pinFrameRef.current = null;
    }
  }, []);

  const isLocalLayoutChangeProtected = useCallback(
    () =>
      layoutOwnedRef.current ||
      Date.now() < layoutGuardUntilRef.current,
    [],
  );

  // 展开/收起过程折叠、任务组、思考、工具、来源、等待、计划正文、来信、长消息
  // 属于“原地长高”：新增高度应该往下延伸，而不是被贴底塞进视口底部、把已有
  // 内容整块向上顶。用户动过条目内布局就把视口交给他：取消排队中的贴底、
  // 退出跟随，直到用户自己重新回到真实底部。
  const beginLocalLayoutChange = useCallback(() => {
    cancelPendingPin();
    layoutOwnedRef.current = true;
    layoutGuardUntilRef.current = Date.now() + CONVERSATION_LAYOUT_GUARD_MS;
    userScrollIntentRef.current = false;
    followActiveRef.current = false;
    scrollUpDistanceRef.current = 0;
    const scroller = scrollerRef.current;
    if (scroller) {
      lastScrollerScrollTopRef.current = scroller.scrollTop;
      layoutAnchorTopRef.current = scroller.scrollTop;
      layoutAnchorUntilRef.current = Date.now() + CONVERSATION_LAYOUT_GUARD_MS;
      layoutAnchorRestoresRef.current = 0;
    }
    setLayoutFrozen(true);
  }, [cancelPendingPin]);

  // 用户自己重新贴底（滚动/触摸/显式请求）时交还视口，恢复正常跟随。
  const releaseLocalLayoutOwnership = useCallback(() => {
    userScrollIntentRef.current = false;
    layoutOwnedRef.current = false;
    layoutGuardUntilRef.current = 0;
    layoutAnchorUntilRef.current = 0;
    setLayoutFrozen(false);
  }, []);

  // 用户自己开始滚动（滚轮、触摸、拖滚动条、键盘）就撤销位置硬保护。
  const cancelLayoutAnchorLock = useCallback(() => {
    layoutAnchorUntilRef.current = 0;
  }, []);

  // 层级较深的展开控件（思考、工具、来源、等待、计划正文、长消息）自己广播
  // 布局变化；作为兜底，舞台还会在点击捕获层识别 antd Collapse 的 header 和
  // 任何 aria-expanded 控件，避免新增的可展开模块漏配。
  useEffect(() => {
    const handleLocalLayoutToggle = () => beginLocalLayoutChange();
    window.addEventListener(LOCAL_LAYOUT_TOGGLE_EVENT, handleLocalLayoutToggle);
    return () => {
      window.removeEventListener(
        LOCAL_LAYOUT_TOGGLE_EVENT,
        handleLocalLayoutToggle,
      );
    };
  }, [beginLocalLayoutChange]);

  const handleStageClickCapture = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (!target.closest(LOCAL_LAYOUT_TOGGLE_SELECTOR)) return;
      beginLocalLayoutChange();
    },
    [beginLocalLayoutChange],
  );

  // 用户已经接管视口：取消排队中的贴底，并把下一帧的滚动基线对齐到当前位置，
  // 否则贴底写回底部会被当成“向下滚动”。
  const leaveFollow = useCallback(() => {
    cancelPendingPin();
    scrollUpDistanceRef.current = 0;
    followActiveRef.current = false;
    const scroller = scrollerRef.current;
    if (scroller) lastScrollerScrollTopRef.current = scroller.scrollTop;
    if (!isScrollerAtBottom()) showScrollToBottom();
  }, [cancelPendingPin, isScrollerAtBottom, showScrollToBottom]);

  const toggleTaskGroup = useCallback((key: string) => {
    beginLocalLayoutChange();
    setExpandedTaskGroups((current) => ({
      ...current,
      [key]: !current[key],
    }));
  }, [beginLocalLayoutChange]);

  const toggleRunCollapse = useCallback((key: string) => {
    beginLocalLayoutChange();
    setExpandedRunCollapses((current) => ({
      ...current,
      [key]: !current[key],
    }));
  }, [beginLocalLayoutChange]);

  // 手指抬起后接住惯性：只有真的停在底部才恢复跟随，别在用户还在看历史时
  // 被 atBottom 回调重新装填。
  const settleUserGesture = useCallback(() => {
    gestureSettleTimerRef.current = null;
    gestureRef.current.settleUntil = 0;
    setTimelineFrozen(false);
    if (gestureRef.current.active || restoringRef.current) return;
    if (!isScrollerAtBottom()) return;
    followActiveRef.current = true;
    releaseLocalLayoutOwnership();
    scrollUpDistanceRef.current = 0;
    hideScrollToBottom();
  }, [hideScrollToBottom, isScrollerAtBottom, releaseLocalLayoutOwnership]);
  const settleUserGestureRef = useRef(settleUserGesture);
  settleUserGestureRef.current = settleUserGesture;
  const leaveFollowRef = useRef(leaveFollow);
  leaveFollowRef.current = leaveFollow;
  const isScrollerAtBottomRef = useRef(isScrollerAtBottom);
  isScrollerAtBottomRef.current = isScrollerAtBottom;
  const cancelPendingPinRef = useRef(cancelPendingPin);
  cancelPendingPinRef.current = cancelPendingPin;

  const trackScrollerScroll = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    // 展开后的保护期内，非用户滚动一律还原到锚点：展开只应向下长高。
    const anchorUntil = layoutAnchorUntilRef.current;
    if (anchorUntil !== 0) {
      if (
        Date.now() > anchorUntil ||
        layoutAnchorRestoresRef.current >= 40
      ) {
        layoutAnchorUntilRef.current = 0;
      } else if (scroller.scrollTop !== layoutAnchorTopRef.current) {
        layoutAnchorRestoresRef.current += 1;
        const anchor = layoutAnchorTopRef.current;
        scroller.scrollTop = anchor;
        lastScrollerScrollTopRef.current = anchor;
        scrollUpDistanceRef.current = 0;
        return;
      }
    }
    const scrollTop = scroller.scrollTop;
    const previousScrollTop = lastScrollerScrollTopRef.current;
    lastScrollerScrollTopRef.current = scrollTop;
    if (restoringRef.current) return;
    // 展开期间只接受用户滚动的输入：程序化滚动/测量补偿不改变跟随意图，
    // 也不结束“视口归用户”，否则展开瞬间就会被判定为“回到底部”。
    if (layoutOwnedRef.current && !userScrollIntentRef.current) return;
    if (scrollTop < previousScrollTop) {
      scrollUpDistanceRef.current += previousScrollTop - scrollTop;
    } else if (scrollTop > previousScrollTop) {
      // 向下滚动或程序化贴底把位置写回底部：累计清零。
      scrollUpDistanceRef.current = 0;
    }
    const atBottom = isWithinConversationFollowThreshold({
      scrollHeight: scroller.scrollHeight,
      clientHeight: scroller.clientHeight,
      scrollTop,
    });
    followActiveRef.current = resolveConversationFollowIntent({
      following: followActiveRef.current,
      atBottom,
      scrollTop,
      previousScrollTop,
      scrollUpDistancePx: scrollUpDistanceRef.current,
    });
    // 用户自己滚回底部：交还视口，恢复正常跟随。
    if (followActiveRef.current && userScrollIntentRef.current) {
      releaseLocalLayoutOwnership();
    }
    if (atBottom) {
      hideScrollToBottom();
    } else if (!followActiveRef.current) {
      // 用户已经主动停在非底部位置：立即给按钮反馈，不走防抖。
      showScrollToBottom();
    }
  }, [hideScrollToBottom, releaseLocalLayoutOwnership, showScrollToBottom]);
  const trackScrollerScrollRef = useRef(trackScrollerScroll);
  trackScrollerScrollRef.current = trackScrollerScroll;

  const handleScrollerRef = useCallback(
    (ref: HTMLElement | Window | null) => {
      const element = ref instanceof HTMLElement ? ref : null;
      if (scrollerRef.current === element) return;
      scrollerGestureCleanupRef.current?.();
      scrollerGestureCleanupRef.current = null;
      scrollerRef.current = element;
      if (!element) return;
      // 在真实滚动元素上关闭浏览器滚动锚定：流式增长时原生锚定会擅自改
      // scrollTop，和虚拟列表的测量互相拉扯，表现为可见文字整行跳动。
      element.style.setProperty("overflow-anchor", "none");
      lastScrollerScrollTopRef.current = element.scrollTop;
      layoutOwnedRef.current = false;
      layoutGuardUntilRef.current = 0;
      layoutAnchorUntilRef.current = 0;
      setLayoutFrozen(false);
      scrollUpDistanceRef.current = 0;
      gestureRef.current = { active: false, settleUntil: 0, moved: false };
      touchStartRef.current = null;
      lastTouchYRef.current = null;

      const listener = () => trackScrollerScrollRef.current();
      const clearSettleTimer = () => {
        if (gestureSettleTimerRef.current !== null) {
          window.clearTimeout(gestureSettleTimerRef.current);
          gestureSettleTimerRef.current = null;
        }
      };
      // 触摸滚动时程序化写 scrollTop 会和原生手势抢推进权：手指按住、以及抬起后
      // 的惯性期一律不贴底。用 touch/wheel 的方向做意图，不再依赖单帧像素差。
      const onTouchStart = (event: TouchEvent) => {
        const touch = event.touches[0];
        gestureRef.current.active = true;
        gestureRef.current.settleUntil = 0;
        gestureRef.current.moved = false;
        clearSettleTimer();
        cancelPendingPinRef.current();
        touchStartRef.current = touch
          ? { y: touch.clientY, scrollTop: element.scrollTop }
          : null;
        lastTouchYRef.current = touch ? touch.clientY : null;
        if (!isScrollerAtBottomRef.current()) leaveFollowRef.current();
      };
      const onTouchMove = (event: TouchEvent) => {
        userScrollIntentRef.current = true;
        layoutAnchorUntilRef.current = 0;
        const touch = event.touches[0];
        if (!touch) return;
        const start = touchStartRef.current;
        const previousY = lastTouchYRef.current;
        lastTouchYRef.current = touch.clientY;
        if (!start || previousY === null) return;
        // 手指往下走 = 内容往上翻 = 看更早的消息；反方向不改变意图。
        if (touch.clientY <= previousY) return;
        if (touch.clientY - start.y < CONVERSATION_GESTURE_UP_PX) return;
        // 已经滚到尽头时手指仍会带出橡皮筋但不产生位移，这种情况不算离开阅读位置。
        const scrolledUp = start.scrollTop - element.scrollTop;
        if (scrolledUp <= 0 && isScrollerAtBottomRef.current()) return;
        gestureRef.current.moved = true;
        setTimelineFrozen(true);
        leaveFollowRef.current();
      };
      const finishTouch = () => {
        gestureRef.current.active = false;
        touchStartRef.current = null;
        lastTouchYRef.current = null;
        clearSettleTimer();
        // 只是点按（没有上滑）不延长抑制窗口：否则点一下消息后的新内容会短暂不跟随。
        if (!gestureRef.current.moved) {
          gestureRef.current.settleUntil = 0;
          setTimelineFrozen(false);
          return;
        }
        gestureRef.current.settleUntil =
          Date.now() + CONVERSATION_GESTURE_SETTLE_MS;
        gestureSettleTimerRef.current = window.setTimeout(() => {
          settleUserGestureRef.current();
        }, CONVERSATION_GESTURE_SETTLE_MS);
      };
      const onTouchEnd = (event: TouchEvent) => {
        if (event.touches.length > 0) return;
        finishTouch();
      };
      const onWheel = (event: WheelEvent) => {
        userScrollIntentRef.current = true;
        layoutAnchorUntilRef.current = 0;
        if (event.deltaY >= 0) return;
        if (!isScrollerAtBottomRef.current()) leaveFollowRef.current();
      };
      // 拖滚动条时事件目标是滚动元素本身；点条目里的按钮/折叠头不算滚动意图。
      const onPointerDown = (event: PointerEvent) => {
        layoutAnchorUntilRef.current = 0;
        if (event.target === element) userScrollIntentRef.current = true;
      };
      const onKeyDown = () => {
        userScrollIntentRef.current = true;
        layoutAnchorUntilRef.current = 0;
      };

      element.addEventListener("scroll", listener, { passive: true });
      element.addEventListener("pointerdown", onPointerDown, { passive: true });
      element.addEventListener("keydown", onKeyDown);
      element.addEventListener("touchstart", onTouchStart, { passive: true });
      element.addEventListener("touchmove", onTouchMove, { passive: true });
      element.addEventListener("touchend", onTouchEnd, { passive: true });
      element.addEventListener("touchcancel", onTouchEnd, { passive: true });
      element.addEventListener("wheel", onWheel, { passive: true });
      scrollerGestureCleanupRef.current = () => {
        element.removeEventListener("scroll", listener);
        element.removeEventListener("touchstart", onTouchStart);
        element.removeEventListener("touchmove", onTouchMove);
        element.removeEventListener("touchend", onTouchEnd);
        element.removeEventListener("touchcancel", onTouchEnd);
        element.removeEventListener("wheel", onWheel);
        element.removeEventListener("pointerdown", onPointerDown);
        element.removeEventListener("keydown", onKeyDown);
        clearSettleTimer();
        gestureRef.current = { active: false, settleUntil: 0, moved: false };
      };
    },
    [],
  );

  const handleIsScrolling = useCallback(
    (scrolling: boolean) => {
      if (scrolling) {
        if (saveTimerRef.current !== null) {
          window.clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        return;
      }
      if (restoringRef.current) return;
      // 惯性结束且确实回到最底部（例如向下甩回底部）才恢复跟随。
      if (
        !isUserGestureActive() &&
        isScrollerAtBottom() &&
        (!layoutOwnedRef.current || userScrollIntentRef.current)
      ) {
        followActiveRef.current = true;
        releaseLocalLayoutOwnership();
        scrollUpDistanceRef.current = 0;
        setTimelineFrozen(false);
        hideScrollToBottom();
      }
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        captureCurrentBookmarkRef.current();
      }, 150);
    },
    [
      hideScrollToBottom,
      isScrollerAtBottom,
      isUserGestureActive,
      releaseLocalLayoutOwnership,
    ],
  );

  const handleAtBottomStateChange = useCallback((atBottom: boolean) => {
    if (restoringRef.current) {
      if (restoreTargetModeRef.current === "bottom") {
        restoreAtBottomObservedRef.current = atBottom;
      }
      return;
    }
    // 不在底部时不直接关跟随：高度增长、视口变矮也会让 atBottom 变 false，
    // 只有真实的向上滚动/触摸手势才算用户离开底部。
    // 反过来，用户手势期间贴底被禁止，这时的 atBottom 可能来自上一帧的贴底或
    // 手指回压，不能借此把刚取消的跟随重新装填。
    // 展开瞬间 Virtuoso 可能还按旧高度报“到底”，此时不能恢复跟随，否则下一
    // 次高度变化就会补一帧贴底、把刚展开的内容顶走。真正的重新贴底由用户的
    // 滚动/触摸/“回到底部”驱动。
    if (atBottom && !isUserGestureActive() && !layoutOwnedRef.current) {
      followActiveRef.current = true;
      scrollUpDistanceRef.current = 0;
      setTimelineFrozen(false);
    }
    isAtBottomRef.current = atBottom;
    if (atBottom) {
      hideScrollToBottom();
    } else {
      // 内容生长会在下一帧被贴底修复；先不亮按钮，避免每个 chunk 闪一下。
      revealScrollToBottomLater();
    }
  }, [hideScrollToBottom, isUserGestureActive, revealScrollToBottomLater]);

  const pinConversationToBottom = useCallback(() => {
    virtuosoRef.current?.scrollToIndex({
      index: "LAST",
      align: "end",
      behavior: "auto",
    });
  }, []);

  // followOutput 只对条目数量变化求值；流式回答是最后一条自己长高，
  // 必须由总高度变化补一次贴底，否则缺口会一直累积。用户展开局部区块期间
  // 的高度变化是“原地长高”，交给内容自然向下延伸，不在这里补贴底。
  const handleTotalListHeightChanged = useCallback(() => {
    if (pinFrameRef.current !== null) return;
    const shouldPin = () =>
      shouldPinConversationToBottom({
        following: followActiveRef.current,
        restorationReady: restorationReadyRef.current,
        restoring: restoringRef.current,
        userGestureActive: isUserGestureActive(),
        userLayoutChangeActive: isLocalLayoutChangeProtected(),
      });
    if (!shouldPin()) return;
    pinFrameRef.current = window.requestAnimationFrame(() => {
      pinFrameRef.current = null;
      if (!shouldPin()) return;
      pinConversationToBottom();
    });
  }, [isLocalLayoutChangeProtected, isUserGestureActive, pinConversationToBottom]);

  const handleRangeChanged = useCallback(
    (range: ListRange) => {
      rangeRef.current = range;
      refreshHighlights();
      if (!queryAnchorsEnabled) return;
      let activeAnchorId = "";
      for (let i = range.startIndex; i >= 0; i--) {
        const item = virtualItems[i];
        if (item?.kind === "query") {
          activeAnchorId = item.anchorId;
          break;
        }
      }
      setActiveQueryAnchorId((current) =>
        current === activeAnchorId ? current : activeAnchorId,
      );
    },
    [queryAnchorsEnabled, refreshHighlights, virtualItems],
  );

  const handleQueryAnchorClick = useCallback(
    (anchorId: string) => {
      const normalizedAnchorId = String(anchorId || "").trim();
      if (!normalizedAnchorId) return;
      const index = virtualItems.findIndex(
        (item) => item.kind === "query" && item.anchorId === normalizedAnchorId,
      );
      if (index >= 0 && virtuosoRef.current) {
        layoutAnchorUntilRef.current = 0;
        virtuosoRef.current.scrollToIndex({
          index,
          behavior: "smooth",
          align: "start",
        });
        setActiveQueryAnchorId(normalizedAnchorId);
      }
    },
    [virtualItems],
  );

  const handleScrollToBottomClick = () => {
    dispatch({
      type: "REQUEST_CONVERSATION_SCROLL",
      chatId: state.chatId,
      reason: "user-click",
    });
  };

  useEffect(() => {
    const request = state.conversationScrollRequest;
    if (!request || request.id <= lastScrollRequestIdRef.current) return;
    lastScrollRequestIdRef.current = request.id;
    if (
      request.target !== "bottom" ||
      request.chatId !== state.chatId ||
      !restorationReady
    ) {
      return;
    }
    followActiveRef.current = true;
    layoutOwnedRef.current = false;
    layoutGuardUntilRef.current = 0;
    layoutAnchorUntilRef.current = 0;
    setLayoutFrozen(false);
    isAtBottomRef.current = true;
    scrollUpDistanceRef.current = 0;
    setTimelineFrozen(false);
    hideScrollToBottom();
    virtuosoRef.current?.scrollToIndex({
      index: "LAST",
      behavior: "smooth",
      align: "end",
    });
    // 平滑滚动只算一次目标：内容在动画期间继续变高就会停在半路。
    // 动画结束后用 auto 校正一次；后续生长由 totalListHeightChanged 接管。
    if (explicitScrollTimerRef.current !== null) {
      window.clearTimeout(explicitScrollTimerRef.current);
    }
    explicitScrollTimerRef.current = window.setTimeout(() => {
      explicitScrollTimerRef.current = null;
      if (!followActiveRef.current) return;
      const scroller = scrollerRef.current;
      if (!scroller || isConversationScrollerAtBottom(scroller)) return;
      pinConversationToBottom();
    }, CONVERSATION_SCROLL_SETTLE_DELAY_MS);
  }, [
    hideScrollToBottom,
    pinConversationToBottom,
    restorationReady,
    state.chatId,
    state.conversationScrollRequest,
  ]);

  useIsomorphicLayoutEffect(() => {
    if (
      !transition ||
      transition.phase !== "applying" ||
      transition.targetChatId !== state.chatId
    ) {
      return;
    }
    dispatch({
      type: "ADVANCE_CHAT_TRANSITION",
      seq: transition.seq,
      targetChatId: transition.targetChatId,
      phase: "restoring",
    });
  }, [dispatch, state.chatId, transition]);

  useIsomorphicLayoutEffect(() => {
    if (
      !transition ||
      transition.phase !== "restoring" ||
      transition.targetChatId !== state.chatId ||
      (restoredTransitionRef.current?.seq === transition.seq &&
        restoredTransitionRef.current.targetChatId === transition.targetChatId)
    ) {
      return;
    }

    restoringRef.current = true;
    const existingAttempt = restoreAttemptRef.current;
    const restoreAttempt =
      existingAttempt?.seq === transition.seq &&
      existingAttempt.targetChatId === transition.targetChatId
        ? existingAttempt
        : {
            seq: transition.seq,
            targetChatId: transition.targetChatId,
            startedAt: Date.now(),
          };
    restoreAttemptRef.current = restoreAttempt;
    const bookmark = currentBookmark;
    const bookmarkMatchesCurrentTimeline = Boolean(
      bookmark &&
      bookmark.layoutSignature === layoutSignature &&
      bookmark.dataSignature === getDataSignature(),
    );
    const restorableBookmark = bookmarkMatchesCurrentTimeline ? bookmark : null;
    const resolvedBookmarkIndex =
      restorableBookmark && !restorableBookmark.atBottom
        ? resolveConversationRestoreIndex(restorableBookmark, virtualItemKeys)
        : -1;
    const shouldRestoreBottom = Boolean(
      !restorableBookmark ||
      restorableBookmark.atBottom ||
      resolvedBookmarkIndex < 0,
    );
    isAtBottomRef.current = shouldRestoreBottom;
    if (shouldRestoreBottom) {
      hideScrollToBottom();
    } else {
      showScrollToBottom();
    }
    followActiveRef.current = shouldRestoreBottom;
    layoutOwnedRef.current = false;
    layoutGuardUntilRef.current = 0;
    setLayoutFrozen(false);
    scrollUpDistanceRef.current = 0;
    restoreTargetModeRef.current = shouldRestoreBottom ? "bottom" : "anchor";
    restoreAtBottomObservedRef.current = false;
    let cancelled = false;
    let frameId = 0;
    let stableFrameCount = 0;
    let issuedIndexScroll = false;
    const targetIndex = shouldRestoreBottom
      ? virtualItemKeys.length - 1
      : resolvedBookmarkIndex;
    const targetItemKey = targetIndex >= 0 ? virtualItemKeys[targetIndex] : "";
    const restoreStartedAt = restoreAttempt.startedAt;
    const fallbackReason = !bookmark
      ? "missing-bookmark"
      : !bookmarkMatchesCurrentTimeline
        ? "signature-mismatch"
        : !bookmark.atBottom && resolvedBookmarkIndex < 0
          ? "unresolved-anchor"
          : "";
    dispatch({
      type: "APPEND_DEBUG",
      line: `[chat-scroll-restore-start] chatId=${transition.targetChatId} transitionSeq=${transition.seq} mode=${shouldRestoreBottom ? "bottom" : "anchor"} targetIndex=${targetIndex} targetKey=${targetItemKey || "none"} targetOffset=${restorableBookmark?.anchorOffset || 0}`,
    });
    if (fallbackReason) {
      dispatch({
        type: "APPEND_DEBUG",
        line: `[chat-scroll-restore-fallback-bottom] chatId=${transition.targetChatId} transitionSeq=${transition.seq} reason=${fallbackReason}`,
      });
    }

    const isStillCurrent = () => {
      const latest = appContext?.stateRef.current.chatTransition;
      return Boolean(
        latest &&
        latest.seq === transition.seq &&
        latest.targetChatId === transition.targetChatId &&
        latest.phase === "restoring",
      );
    };
    if (!isStillCurrent()) {
      restoringRef.current = false;
      restoreTargetModeRef.current = null;
      restoreAtBottomObservedRef.current = false;
      return;
    }
    let timeoutId: number | null = null;
    let completed = false;
    const finish = (reason: "empty" | "stable" | "timeout") => {
      if (cancelled || completed || !isStillCurrent()) return;
      completed = true;
      restoredTransitionRef.current = {
        seq: transition.seq,
        targetChatId: transition.targetChatId,
      };
      if (
        restoreAttemptRef.current?.seq === transition.seq &&
        restoreAttemptRef.current.targetChatId === transition.targetChatId
      ) {
        restoreAttemptRef.current = null;
      }
      window.cancelAnimationFrame(frameId);
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
      restoringRef.current = false;
      restoreTargetModeRef.current = null;
      restoreAtBottomObservedRef.current = false;
      followActiveRef.current = shouldRestoreBottom;
      layoutOwnedRef.current = false;
      layoutGuardUntilRef.current = 0;
      setLayoutFrozen(false);
      scrollUpDistanceRef.current = 0;
      const scroller = scrollerRef.current;
      lastScrollerScrollTopRef.current =
        scroller?.scrollTop ?? lastScrollerScrollTopRef.current;
      const elapsedMs = Math.max(0, Date.now() - restoreStartedAt);
      if (reason === "timeout") {
        const scrollTop = scroller?.scrollTop || 0;
        const remainingErrorPx =
          shouldRestoreBottom && scroller
            ? Math.max(
                0,
                scroller.scrollHeight - scroller.clientHeight - scrollTop,
              )
            : (() => {
                const element =
                  targetItemKey && scroller
                    ? findConversationItemElement(scroller, targetItemKey)
                    : null;
                if (!element || !scroller) return "unknown";
                return Math.abs(
                  element.getBoundingClientRect().top -
                    scroller.getBoundingClientRect().top -
                    (restorableBookmark?.anchorOffset || 0),
                );
              })();
        dispatch({
          type: "APPEND_DEBUG",
          line: `[chat-scroll-restore-timeout] chatId=${transition.targetChatId} transitionSeq=${transition.seq} mode=${shouldRestoreBottom ? "bottom" : "anchor"} targetIndex=${targetIndex} targetKey=${targetItemKey || "none"} scrollTop=${scrollTop} remainingErrorPx=${remainingErrorPx} elapsedMs=${elapsedMs}`,
        });
      }
      dispatch({
        type: "APPEND_DEBUG",
        line: `[chat-scroll-restore-ready] chatId=${transition.targetChatId} transitionSeq=${transition.seq} mode=${shouldRestoreBottom ? "bottom" : "anchor"} targetIndex=${targetIndex} targetKey=${targetItemKey || "none"} targetOffset=${restorableBookmark?.anchorOffset || 0} scrollTop=${scroller?.scrollTop || 0} elapsedMs=${elapsedMs}`,
      });
      dispatch({
        type: "ADVANCE_CHAT_TRANSITION",
        seq: transition.seq,
        targetChatId: transition.targetChatId,
        phase: "ready",
      });
      if (transition.focusComposerOnReady) {
        window.requestAnimationFrame(() => {
          window.dispatchEvent(new CustomEvent("agent:focus-composer"));
        });
      }
    };
    const settle = () => {
      if (cancelled || !isStillCurrent()) return;
      if (virtualItemKeys.length === 0) {
        finish("empty");
        return;
      }
      if (shouldRestoreBottom) {
        if (!issuedIndexScroll) {
          issuedIndexScroll = true;
          virtuosoRef.current?.scrollToIndex({
            index: "LAST",
            behavior: "auto",
            align: "end",
          });
        }
        const scroller = scrollerRef.current;
        const bottomReached =
          restoreAtBottomObservedRef.current ||
          Boolean(scroller && isConversationScrollerAtBottom(scroller));
        stableFrameCount = bottomReached ? stableFrameCount + 1 : 0;
      } else {
        const scroller = scrollerRef.current;
        const element =
          targetItemKey && scroller
            ? findConversationItemElement(scroller, targetItemKey)
            : null;
        if (!element || !scroller) {
          if (!issuedIndexScroll && targetIndex >= 0) {
            issuedIndexScroll = true;
            virtuosoRef.current?.scrollToIndex({
              index: targetIndex,
              behavior: "auto",
              align: "start",
            });
          }
          stableFrameCount = 0;
        } else {
          const delta =
            element.getBoundingClientRect().top -
            scroller.getBoundingClientRect().top -
            (restorableBookmark?.anchorOffset || 0);
          if (Math.abs(delta) <= 1) {
            stableFrameCount += 1;
          } else {
            stableFrameCount = 0;
            virtuosoRef.current?.scrollBy({
              top: delta,
              behavior: "auto",
            });
          }
        }
      }
      if (stableFrameCount >= 2) {
        finish("stable");
        return;
      }
      frameId = window.requestAnimationFrame(settle);
    };

    if (!shouldRestoreBottom && !matchingSnapshot && targetIndex >= 0) {
      issuedIndexScroll = true;
      virtuosoRef.current?.scrollToIndex({
        index: targetIndex,
        behavior: "auto",
        align: "start",
      });
    }
    const timeoutDelayMs = Math.max(
      0,
      CONVERSATION_SCROLL_RESTORE_TIMEOUT_MS -
        Math.max(0, Date.now() - restoreStartedAt),
    );
    timeoutId = window.setTimeout(() => finish("timeout"), timeoutDelayMs);
    frameId = window.requestAnimationFrame(settle);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frameId);
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
      restoringRef.current = false;
      restoreTargetModeRef.current = null;
      restoreAtBottomObservedRef.current = false;
    };
  }, [
    appContext?.stateRef,
    currentBookmark,
    getDataSignature,
    dispatch,
    layoutSignature,
    matchingSnapshot,
    state.chatId,
    transition,
    virtualItemKeys,
  ]);

  // 切会话时不继承“视口归用户”：新会话按书签/底部重新决定跟随。
  useEffect(() => {
    layoutOwnedRef.current = false;
    layoutGuardUntilRef.current = 0;
    setLayoutFrozen(false);
  }, [state.chatId]);

  useEffect(() => {
    return () => {
      statusTimerRef.current.forEach((timer) => window.clearTimeout(timer));
      statusTimerRef.current.clear();
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      if (pinFrameRef.current !== null) {
        window.cancelAnimationFrame(pinFrameRef.current);
        pinFrameRef.current = null;
      }
      if (explicitScrollTimerRef.current !== null) {
        window.clearTimeout(explicitScrollTimerRef.current);
        explicitScrollTimerRef.current = null;
      }
      if (scrollToBottomRevealTimerRef.current !== null) {
        window.clearTimeout(scrollToBottomRevealTimerRef.current);
        scrollToBottomRevealTimerRef.current = null;
      }
      if (gestureSettleTimerRef.current !== null) {
        window.clearTimeout(gestureSettleTimerRef.current);
        gestureSettleTimerRef.current = null;
      }
      scrollerGestureCleanupRef.current?.();
      scrollerGestureCleanupRef.current = null;
    };
  }, []);

  // The shared stage owns this ref and attaches it after child layout effects.
  useEffect(() => {
    const parent = containerRef.current?.parentElement;
    if (!(parent instanceof HTMLElement)) {
      setQueryAnchorRailHost(null);
      return;
    }
    setQueryAnchorRailHost(
      parent.classList.contains("app-shell-center") ||
        parent.classList.contains("app-shell")
        ? parent
        : null,
    );
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateWidthState = (width = el.clientWidth) => {
      setContainerWidth(width);
      setQueryAnchorsEnabled(shouldEnableQueryAnchors(width));
    };

    updateWidthState();
    if (typeof ResizeObserver === "undefined") {
      if (typeof window === "undefined") return;
      const handleResize = () => updateWidthState();
      window.addEventListener("resize", handleResize);
      return () => window.removeEventListener("resize", handleResize);
    }

    const observer = new ResizeObserver(() => {
      updateWidthState(el.clientWidth);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const currentAgent = state.agents.find(agent => agent.key === currentWorker?.sourceId);
  const emptyAgentIdentity = (
    <span className="timeline-empty-agent-identity tw:inline-flex tw:items-baseline tw:gap-2 tw:align-baseline">
      {canSwitchEmptyAgent ? (
        <TimelineAgentSwitcher currentWorker={currentWorker} options={timelineAgentOptions} />
      ) : <span>{currentWorker?.displayName}</span>}
      <span data-agent-identity="" className="timeline-empty-agent-icon tw:me-2 tw:inline-flex tw:self-center">
        <AgentIcon type="agent" icon={currentAgent?.icon} mode={currentAgent?.mode} props={{ icon: { width: 40, height: 40 } }} />
      </span>
    </span>
  );
  const emptyStateContent = !state.chatId && showEmptyState && (
    <div className={TIMELINE_EMPTY_CLASS_NAME}>
      {greeting ? greeting.split("${agent}").map((part, index) => (
        <React.Fragment key={index}>
          {index > 0 && emptyAgentIdentity}
          {part}
        </React.Fragment>
      )) : currentWorker?.displayName ? (
        <>
          {t("timeline.empty.withAgentPrefix")}
          {emptyAgentIdentity}
          {t("timeline.empty.withAgentSuffix")}
        </>
      ) : t("timeline.empty.default")}
    </div>
  );

  const scrollToBottomRunning = isMainChatRunning || state.streaming;
  const showScrollToBottomControl = Boolean(state.chatId) && scrollToBottomVisible;

  const renderScrollToBottomControl = () => {
    // The active row can scroll out of view or be unmounted by Virtuoso.
    const showStop = reading.active && (!readingButton || readingOffscreen);
    if (!showScrollToBottomControl && !showStop) return null;
    const stopLabel = reading.active?.loading ? t("timeline.run.cancelReading") : t("timeline.run.stopReading");
    return (
      <div className={CONVERSATION_STAGE_SCROLL_TO_BOTTOM_DOCK_CLASS_NAME}>
        {showStop && <Tooltip title={stopLabel} placement="top">
          <UiButton className={CONVERSATION_STAGE_SCROLL_TO_BOTTOM_CLASS_NAME} iconOnly size="sm"
            aria-label={stopLabel} onClick={reading.stop}>
            <MaterialIcon name="stop_circle_filled" />
          </UiButton>
        </Tooltip>}
        {showScrollToBottomControl && <Tooltip
          title={
            scrollToBottomRunning ? (
              <RunElapsedTime startTimeMs={runStartedAt} />
            ) : (
              t("conversationStage.scrollToBottom")
            )
          }
          placement="top"
        >
          <UiButton
            className={CONVERSATION_STAGE_SCROLL_TO_BOTTOM_CLASS_NAME}
            iconOnly
            size="sm"
            onClick={handleScrollToBottomClick}
          >
            {scrollToBottomRunning ? (
              <DotLoading
                color="primary"
                height={15}
                ariaLabel={t("leftSidebar.loading")}
              />
            ) : (
              <MaterialIcon name="arrow_downward" />
            )}
          </UiButton>
        </Tooltip>}
      </div>
    );
  };

  const queryAnchorRail =
    queryAnchorItems.length > 0 && queryAnchorsEnabled ? (
      <nav
        ref={anchorRef}
        className={TIMELINE_QUERY_ANCHOR_RAIL_CLASS_NAME}
        style={
          {
            "--hover-index": (queryAnchorItems.length + 999).toString(),
          } as React.CSSProperties
        }
        onMouseLeave={() => {
          if (!anchorRef.current) return;
          anchorRef.current.style.setProperty(
            "--hover-index",
            (queryAnchorItems.length + 999).toString(),
          );
        }}
      >
        {queryAnchorItems.map((anchor, index) => {
          const active = activeQueryAnchorId === anchor.anchorId;
          return (
            <Tooltip
              key={anchor.key}
              rootClassName={TIMELINE_QUERY_ANCHOR_PREVIEW_CLASS_NAME}
              trigger="hover"
              placement="right"
              title={
                <div>
                  <div
                    className={TIMELINE_QUERY_ANCHOR_PREVIEW_QUERY_CLASS_NAME}
                  >
                    {anchor.queryText}
                  </div>
                  <div
                    className={TIMELINE_QUERY_ANCHOR_PREVIEW_CONTENT_CLASS_NAME}
                  >
                    {anchor.lastRunContent}
                  </div>
                </div>
              }
            >
              <button
                className={[
                  TIMELINE_QUERY_ANCHOR_LINE_CLASS_NAME,
                  active ? TIMELINE_QUERY_ANCHOR_LINE_ACTIVE_CLASS_NAME : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                type="button"
                aria-current={active ? "location" : undefined}
                aria-label={t("conversationStage.queryAnchor", {
                  index: index + 1,
                })}
                onMouseEnter={() => {
                  if (!anchorRef.current) return;
                  anchorRef.current.style.setProperty(
                    "--hover-index",
                    index.toString(),
                  );
                }}
                onClick={() => handleQueryAnchorClick(anchor.anchorId)}
              >
                <span
                  className={TIMELINE_QUERY_ANCHOR_LINE_BAR_CLASS_NAME}
                  aria-hidden="true"
                  style={
                    {
                      "--index": index,
                    } as React.CSSProperties
                  }
                />
              </button>
            </Tooltip>
          );
        })}
      </nav>
    ) : null;

  const renderQueryMeta = (item: Extract<TimelineDisplayItem, { kind: "query" }>) => {
    const time = formatTimelineTime(item.node.ts);
    // Agent-delivered input is not the user's to copy or resend; it keeps its time only.
    if (item.node.inbound) {
      return time.short ? <div className={TIMELINE_ROW_TIME_CLASS_NAME} title={time.full}>{time.short}</div> : null;
    }
    const copyKey = `${item.key}:copy`;
    const copyStatus = actionStatus[copyKey] || t("timeline.toolPill.copy.action");
    const newChatOnly = hasUrlReference(item.node.references || []);
    return <div className={TIMELINE_META_ROW_CLASS_NAME}>
      <div className={TIMELINE_META_ACTIONS_CLASS_NAME}>
        <UiButton className={TIMELINE_META_BUTTON_CLASS_NAME} variant="ghost" size="sm" iconOnly
          title={copyStatus} aria-label={copyStatus}
          onClick={() => handleCopy(copyKey, item.node.text || "")}>
          <MaterialIcon name="content_copy" />
        </UiButton>
        {!readOnly && <Dropdown placement="bottomRight" menu={{
          onClick: ({ key }) => key === "resend"
            ? handleResend(item.node.text || "", queryResendSnapshot(item.node))
            : handleResendInNewChat(item.node.text || "", queryResendSnapshot(item.node)),
          items: [
            ...(!newChatOnly ? [{ key: "resend", icon: <MaterialIcon name="refresh" className="tw:!h-3.5 tw:!w-3.5 tw:!text-sm" />, label: t("timeline.query.resend") }] : []),
            { key: "resendInNewChat", icon: <MaterialIcon name="open_in_new" className="tw:!h-3.5 tw:!w-3.5 tw:!text-sm" />, label: t("timeline.query.resendInNewChat") },
          ],
        }}>
          <UiButton className={TIMELINE_META_BUTTON_CLASS_NAME} variant="ghost" size="sm" iconOnly
            disabled={agentExecutionBlocked || isMainChatRunning} title={t("timeline.query.resend")} aria-label={t("timeline.query.resend")}>
            <MaterialIcon name="refresh" />
          </UiButton>
        </Dropdown>}
      </div>
      {time.short && <div className={TIMELINE_ROW_TIME_CLASS_NAME} title={time.full}>{time.short}</div>}
    </div>;
  };

  const renderRunMeta = (item: Extract<TimelineDisplayItem, { kind: "run" }>, duration: string) => {
    const time = formatTimelineTime(item.completedAt);
    const runId = String(item.runId || "").trim();
    const contentId = reading.enabled && runId && item.terminalType === "run.complete"
      ? readableContentId(item.nodes) : "";
    const active = reading.active?.runId === runId;
    const readLabel = !active ? t("timeline.run.readAloud")
      : reading.active?.loading ? t("timeline.run.cancelReading") : t("timeline.run.stopReading");
    const isDownvoted = Boolean(runId && state.downvotedRunKeys.has(runId));
    const copyKey = `${item.key}:copy`;
    const copyStatus = actionStatus[copyKey] || t("timeline.toolPill.copy.action");
    const timeNode = time.short
      ? <div className={TIMELINE_RUN_TIME_CLASS_NAME} title={time.full}>{time.short}</div>
      : null;
    const durationNode = item.terminalType === "run.complete" && duration
      ? <span className="timeline-run-duration tw:inline-flex tw:shrink-0 tw:items-center tw:gap-1 tw:text-xs tw:leading-none tw:text-ink-muted" title={t("timeline.run.responseDuration", { duration })}>{duration}</span>
      : null;
    const actionsNode = <div className={`${TIMELINE_META_ACTIONS_CLASS_NAME}`}>
      <UiButton className={TIMELINE_RUN_ACTION_BUTTON_CLASS_NAME} variant="ghost" size="sm" iconOnly title={copyStatus} aria-label={copyStatus}
        onClick={() => handleCopy(copyKey, serializeRunTranscript(item.queryNode, item.nodes))}>
        <MaterialIcon name="content_copy" />
      </UiButton>
      {!readOnly && (isDownvoted ? <UiButton className={`${TIMELINE_RUN_ACTION_BUTTON_CLASS_NAME} ${TIMELINE_META_BUTTON_DOWNVOTED_CLASS_NAME}`}
        variant="ghost" size="sm" iconOnly active title={t("timeline.feedback.clearDownvote")}
        aria-label={t("timeline.feedback.clearDownvote")} disabled={!runId}
        onClick={() => onFeedback(runId, false)}><MaterialIcon name="thumb_down" /></UiButton>
        : <Popover destroyOnHidden trigger={["click"]} content={<FeedbackModal onFinish={({ reason }) => { void onFeedback(runId, true, reason); }} />}>
          <UiButton className={TIMELINE_RUN_ACTION_BUTTON_CLASS_NAME} variant="ghost" size="sm" iconOnly
            title={t("timeline.feedback.downvote")} aria-label={t("timeline.feedback.downvote")} disabled={!runId}>
            <MaterialIcon name="thumb_down" />
          </UiButton>
        </Popover>)}
      {contentId && <Tooltip title={readLabel} placement="top">
        <UiButton className={TIMELINE_RUN_ACTION_BUTTON_CLASS_NAME} variant="ghost" size="sm" iconOnly
          ref={active ? setReadingButton : undefined}
          aria-label={readLabel} onClick={() => reading.toggle(runId, contentId)}>
          <MaterialIcon name={!active ? "volume_up" : reading.active?.loading ? "progress_activity" : "stop_circle_filled"}
            className={active && reading.active?.loading ? timelineStyles.readingSpinner : undefined} />
        </UiButton>
      </Tooltip>}
      {!readOnly && item.terminalType === "run.complete" && <UiButton className={TIMELINE_RUN_ACTION_BUTTON_CLASS_NAME} variant="ghost" size="sm" iconOnly
        loading={derivingRunId === runId} title={t("timeline.run.deriveChat")}
        aria-label={t("timeline.run.deriveChat")} disabled={deriveChatAction.isDisabled(runId)}
        onClick={() => handleDeriveChat(runId)}><MaterialIcon name="fork_chat" /></UiButton>}
    </div>;
    // 精简过程不显示结束图标，操作按钮在前，时间与耗时排在按钮右侧；
    // 整行默认透明，由样式在悬停或键盘聚焦该 Run 时显示。
    if (detailLevel === "simple") {
      return <div className={TIMELINE_RUN_META_CLASS_NAME} data-meta-variant="simple" data-reading={active || undefined}>
        {actionsNode}{timeNode}{durationNode}
      </div>;
    }
    return <div className={TIMELINE_RUN_META_CLASS_NAME} data-reading={active || undefined}>
      <div className={TIMELINE_RUN_INFO_CLASS_NAME}>
        <MaterialIcon name="stop_circle" aria-hidden="true" className="tw:shrink-0 tw:leading-none tw:text-ink-muted" />
        {timeNode}{durationNode}
      </div>
      {actionsNode}
    </div>;
  };

  const waitTransport = useRunTransport();
  const timelineAgentKey = resolvePreferredAgentKey(state);
  const { agents, chatId: surfaceChatId, themeMode } = state;
  const conversationActive = isMainChatRunning || state.streaming;
  const runtimeRunId = mainChatRuntime?.runId;
  const recovering = Boolean(mainChatRuntime?.hasActiveRun && !mainChatRuntime.streaming);
  // 只有点击操作读取最新提交的状态。渲染所需数据仍显式参与 context 更新。
  const actionState = useRef(state);
  useIsomorphicLayoutEffect(() => { actionState.current = state; }, [state]);
  const interaction = useMemo<TimelineInteractionValue>(() => ({
    agents,
    detailLevel,
    activityAppearance: resolveRunActivityAppearance(agents.find(agent => agent.key === timelineAgentKey)),
    // "Continue now" is a blank steer, which Platform treats as "continue"; a
    // request.steer without content renders no user message.
    continueWait: async (runId) => {
      const state = actionState.current;
      if (readOnly || state.chatId !== surfaceChatId) return false;
      const chatId = String(state.chatId || "").trim();
      const owner = resolveRunOwner({ chatId, chats: state.chats, fallbackOwner: resolvePreferredRunOwner(state) });
      if (!chatId || !owner || isAgentExecutionBlocked(state)) return false;
      const response = await waitTransport.steer({
        requestId: createRequestId("req"),
        chatId,
        runId,
        owner,
        message: "",
        references: [],
        planningMode: Boolean(state.planningMode),
      });
      return (response?.data as { accepted?: unknown } | null | undefined)?.accepted === true;
    },
    copyText,
    getChatHref: (chat) => `/?${new URLSearchParams({ chatId: chat.chatId })}`,
    onCopyResult: (success, text) => success
      ? message.success(text ?? t("timeline.toolPill.copy.copied"))
      : message.error(text ?? t("timeline.toolPill.copy.failed")),
    conversationActive,
    getRunStatus: (node) => {
      const active = (!node.runId || runtimeRunId === node.runId) && isMainChatRunning;
      return { active, recovering: active && recovering,
        terminal: node.runId ? terminalTypes.get(node.runId) : undefined };
    },
    readOnly,
    openChat: readOnly ? undefined : ({ chatId, agentKey }) => {
      window.dispatchEvent(new CustomEvent("agent:load-chat", { detail: { chatId, agentKey } }));
    },
    registerContextMenuTarget: readOnly ? undefined : registerDesktopContextMenuTarget,
    surfaceContext: { chatId: surfaceChatId, agentKey: timelineAgentKey },
    openTarget,
    renderToolView: (view, chatId, error, payloadRaw, node) =>
      <ViewEmbed allowSidebar={surfaceMode === "main"} chatId={chatId} view={view} viewError={error} payloadRaw={payloadRaw} runId={node?.runId} sourceId={node?.id} viewIndex="tool" />,
    renderToolOutput: (output) =>
      <ToolOutputTerminal output={output} themeMode={themeMode} />,
    renderContentView: (segment, chatId, binding, runId, sourceId) =>
      <ViewEmbed allowSidebar={surfaceMode === "main"} chatId={chatId} view={binding.view} viewError={binding.viewError} payloadRaw={segment.payloadRaw || "{}"} rawData={segment.payloadRaw} runId={runId} sourceId={sourceId} viewIndex={String(segment.index)} />,
    renderMarkdown: (props) => <MarkdownContent {...props} htmlPreview externalProtocolLinks />,
    renderMailAsk: (mailId, metadata) => <MailAskCard mailId={mailId} metadata={metadata} />,
    vision: { getAbsoluteResourceBlob, getResourceBlob, resolveWorkspaceFileIntent, warning: text => message.warning(text) },
    renderAttachment: (attachment, options) => <TimelineAttachmentView
      attachment={attachment}
      surfaceContext={{ chatId: surfaceChatId, agentKey: timelineAgentKey }}
      options={options} openTarget={openTarget} />,
    setExpanded: (nodeId, expanded) => {
      const state = actionState.current;
      if (state.chatId !== surfaceChatId) return;
      const node = state.timelineNodes.get(nodeId);
      if (!node) return;
      beginLocalLayoutChange();
      if (node.kind === "thinking") {
        for (const [reasoningId, id] of state.reasoningNodeById) {
          if (id !== nodeId) continue;
          const timer = state.reasoningCollapseTimers.get(reasoningId);
          if (timer) {
            clearTimeout(timer);
            dispatch({ type: "CLEAR_REASONING_COLLAPSE_TIMER", reasoningId });
          }
          break;
        }
      }
      dispatch({ type: "SET_TIMELINE_NODE", id: nodeId, node: { ...node, expanded } });
    },
    openSource: (source, node) => {
      const publishId = String(node?.sourcePublishId || "").trim();
      if (!publishId) return;
      openTarget({ version: 1, kind: "source", chatId: surfaceChatId,
        publishId, sourceId: source.id, source, title: source.title || source.name });
    },
  }), [
    agents, beginLocalLayoutChange, conversationActive, detailLevel, dispatch, isMainChatRunning,
    message, openTarget, readOnly, recovering, runtimeRunId, surfaceChatId, surfaceMode,
    t, terminalTypes, themeMode, timelineAgentKey, waitTransport,
  ]);

  return (
    <TimelineInteractionProvider value={interaction}>
      {isChatWatermarkEnabled() && shouldRenderConversationWatermark(surfaceMode, readOnly, Boolean(state.chatId))
        ? <ConversationWatermark />
        : null}
      <div
        className="tw:absolute tw:inset-0 tw:flex tw:flex-col"
        data-conversation-content="timeline"
        onClickCapture={handleStageClickCapture}
        aria-hidden={presentation.blocked || undefined}
        {...(presentation.blocked ? { inert: "" } : {})}
        style={{ visibility: presentation.blocked ? "hidden" : undefined, zIndex: 1 }}
      >
        {queryAnchorRail
          ? queryAnchorRailHost
            ? createPortal(queryAnchorRail, queryAnchorRailHost)
            : queryAnchorRail
          : null}

        {!state.chatId ? (
          showEmptyState ? (
            <div
              className={[
                TIMELINE_EMPTY_SCROLL_CLASS_NAME,
                TIMELINE_STACK_CLASS_NAME,
                TIMELINE_STACK_EMPTY_CLASS_NAME,
              ].join(" ")}
            >
              {isMainChatRunning || state.streaming ? (
                <LogoLoading text={t("logoLoading.text")} />
              ) : (
                emptyStateContent
              )}
            </div>
          ) : null
        ) : (
          <ConversationStage
            items={renderedVirtualItems}
            agents={state.agents}
            skills={activeAgentSkills}
            fallbackAgentKey={currentWorker?.type === "agent" ? currentWorker.sourceId : ""}
            tasks={state.taskItemsById}
            expandedRuns={expandedRunCollapses}
            onToggleRun={toggleRunCollapse}
            expandedTasks={expandedTaskGroups}
            onToggleTask={toggleTaskGroup}
            detailLevel={detailLevel}
            pointerSurface
            queryMeta={renderQueryMeta}
            runMeta={renderRunMeta}
            viewport={{
              instanceKey: virtuosoInstanceKey,
              ref: virtuosoRef,
              snapshot: matchingSnapshot,
              scrollerRef: handleScrollerRef,
              followOutput: layoutFrozen
                ? false
                : (atBottom) => restorationReady && !restoringRef.current &&
                  followActiveRef.current && atBottom && !isUserGestureActive()
                  ? "auto" : false,
              atBottomThreshold: CONVERSATION_AT_BOTTOM_THRESHOLD_PX,
              atBottomStateChange: handleAtBottomStateChange,
              totalListHeightChanged: handleTotalListHeightChanged,
              rangeChanged: handleRangeChanged,
              isScrolling: handleIsScrolling,
              Footer: ConversationStageBottomSpacer,
            }}
          />
        )}

        {renderScrollToBottomControl()}
      </div>
      {presentation.blocked ? (
        <ConversationTransitionOverlay
          busy={presentation.busy}
          error={presentation.error}
          phase={presentation.phase}
          retryLabel={t("surface.retry")}
          onTransitionEnd={presentation.onTransitionEnd}
          onRetry={() => {
            const targetChatId = String(presentation.targetChatId).trim();
            if (!targetChatId) return;
            window.dispatchEvent(
              new CustomEvent("agent:load-chat", {
                detail: {
                  chatId: targetChatId,
                  focusComposerOnComplete:
                    transition?.focusComposerOnReady === true,
                },
              }),
            );
          }}
        />
      ) : null}
    </TimelineInteractionProvider>
  );
};

const FeedbackModal: React.FC<{
  onFinish: (values: { reason?: string }) => void;
}> = (props) => {
  const { onFinish } = props;
  const { t } = useI18n();

  return (
    <Form onFinish={onFinish} size="small" style={{ width: 320 }}>
      <strong>{t("timeline.feedback.title")}</strong>
      <Form.Item name="reason" style={{ margin: "10px 0" }}>
        <Input.TextArea
          placeholder={t("timeline.feedback.placeholder")}
          rows={4}
        />
      </Form.Item>
      <Flex gap={10} justify="flex-end">
        <Button type="primary" htmlType="submit">
          {t("timeline.feedback.submit")}
        </Button>
      </Flex>
    </Form>
  );
};
