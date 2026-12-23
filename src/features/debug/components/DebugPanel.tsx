import { bindCssModuleClasses } from "@/shared/utils/cssModuleClasses";
import sharedPresentation from "@/shared/ui/Presentation.module.css";
import React from "react";
import { Virtuoso } from "react-virtuoso";
import { useAppDispatch, useAppState } from "@/app/state/AppContext";
import type { AgentEvent } from "@/shared/contracts/agentEvents";
import { formatDebugTimestamp } from "@/shared/utils/debugTime";
import {
  classifyEventGroup,
  type DebugEventGroup,
  getEventId,
  isErrorEventType,
} from "@/features/events/lib/debugEventDisplay";
import { t } from "@/shared/i18n";
import { buildConversationSharePath } from "@/shared/data/conversationSharePath";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { EventInspector } from "@/features/debug/components/EventInspector";
import { UiButton } from "@/shared/ui/UiButton";
import { Tag } from "antd";
import { buildSurfaceRoute, readSurfacePresentationContext } from "@/features/surfaces/lib/surfaceRoutes";
import {
  DEBUG_EVENT_TABS,
  buildDebugEventGroups,
  type DebugTabKey,
} from "@/features/debug/lib/debugPanelModel";
const presentationClasses = bindCssModuleClasses({ ...sharedPresentation });


export {
  DEBUG_EVENT_TABS,
  buildDebugEventGroups,
  type DebugTabKey,
} from "@/features/debug/lib/debugPanelModel";

function formatDebugTime(timestamp?: number): string {
  return formatDebugTimestamp(timestamp);
}

const DEBUG_PANEL_CLASS_NAME =
  "debug-panel tw:flex tw:h-full tw:flex-col tw:overflow-hidden";

const DEBUG_EVENT_LIST_CLASS_NAME =
  "list tw:flex tw:min-h-0 tw:flex-1 tw:flex-col tw:overflow-hidden";

const DEBUG_FILTER_BAR_CLASS_NAME =
  "tw:flex tw:shrink-0 tw:flex-wrap tw:gap-1.5 tw:px-2 tw:pt-2 tw:pb-1.5";

const DEBUG_EVENTS_TAB_CLASS_NAME = "debug-events-tab tw:h-full";

const EVENT_ROW_WRAPPER_CLASS_NAME = "tw:px-2 tw:py-[3px]";

const EVENT_ROW_BASE_CLASS_NAME =
  "event-row tw:relative tw:cursor-pointer tw:rounded-[10px] tw:border tw:py-2 tw:pl-3 tw:pr-2.5 tw:text-xs tw:transition-colors tw:duration-[160ms] tw:ease-in-out tw:[border-color:color-mix(in_srgb,var(--line-soft)_88%,transparent)] tw:hover:border-inherit tw:[html[data-theme=dark]_&]:border-[color-mix(in_srgb,var(--line-soft)_100%,transparent)] tw:[html[data-theme=dark]_&]:bg-[color-mix(in_srgb,var(--bg-elev-1)_92%,var(--bg-elev-2))]";

const EVENT_ROW_ERROR_CLASS_NAME =
  "is-error-type tw:shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--accent-danger)_38%,transparent)]";

const EVENT_ROW_TIME_CLASS_NAME =
  "event-row-time tw:whitespace-nowrap tw:font-code tw:text-[10px] tw:leading-[1.35] tw:text-ink-muted tw:opacity-90";

const EVENT_ROW_ID_CLASS_NAME =
  "event-row-time tw:block tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:font-code tw:text-[10px] tw:leading-[1.35] tw:text-ink-muted tw:opacity-90";

const EVENT_ROW_ACTIONS_CLASS_NAME =
  "event-row-actions tw:mt-1.5 tw:flex tw:flex-wrap tw:items-center tw:gap-1";

const EVENT_ROW_ROUTE_BUTTON_CLASS_NAME =
  "debug-chat-route-btn tw:h-6 tw:min-h-6 tw:px-1.5 tw:py-0 tw:text-[11px] tw:font-semibold tw:[&_.material-icon]:text-[13px]";

const EVENT_ROW_GROUP_CLASS_NAMES: Record<
  Exclude<DebugEventGroup, "">,
  string
> = {
  request:
    "tw:text-[#5a86c8] tw:bg-[color-mix(in_srgb,#5a86c8_8%,var(--bg-elev-2))]",
  chat: "tw:text-[#6b92bf] tw:bg-[color-mix(in_srgb,#6b92bf_8%,var(--bg-elev-2))]",
  run: "tw:text-[#4476ad] tw:bg-[color-mix(in_srgb,#4476ad_8%,var(--bg-elev-2))]",
  debug:
    "tw:text-[#7c8aa5] tw:bg-[color-mix(in_srgb,#7c8aa5_8%,var(--bg-elev-2))]",
  awaiting:
    "tw:text-[#d2b395] tw:bg-[color-mix(in_srgb,#d2b395_8%,var(--bg-elev-2))]",
  memory: "",
  content:
    "tw:text-[#5aa79d] tw:bg-[color-mix(in_srgb,#5aa79d_8%,var(--bg-elev-2))]",
  reasoning:
    "tw:text-[#7ab9a8] tw:bg-[color-mix(in_srgb,#7ab9a8_7%,var(--bg-elev-2))]",
  planning: "",
  tool: "tw:text-[#d6a05e] tw:bg-[color-mix(in_srgb,#d6a05e_7%,var(--bg-elev-2))]",
  action:
    "tw:text-[#ca9168] tw:bg-[color-mix(in_srgb,#ca9168_8%,var(--bg-elev-2))]",
  plan: "tw:text-[#8e82c4] tw:bg-[color-mix(in_srgb,#8e82c4_8%,var(--bg-elev-2))]",
  task: "tw:text-[#a094d0] tw:bg-[color-mix(in_srgb,#a094d0_8%,var(--bg-elev-2))]",
  artifact:
    "tw:text-[#d98a42] tw:bg-[color-mix(in_srgb,#d98a42_8%,var(--bg-elev-2))]",
  source:
    "tw:text-[#4f9fc7] tw:bg-[color-mix(in_srgb,#4f9fc7_8%,var(--bg-elev-2))]",
};

const EVENT_ROW_UNRECOGNIZED_CLASS_NAME =
  "tw:text-[color-mix(in_srgb,var(--ink-muted)_88%,var(--ink-2))] tw:bg-[color-mix(in_srgb,var(--ink-muted)_5%,var(--bg-elev-2))]";

function resolveEventRowClassName(eventType: string, isError: boolean): string {
  const group = classifyEventGroup(eventType);
  return [
    EVENT_ROW_BASE_CLASS_NAME,
    group
      ? EVENT_ROW_GROUP_CLASS_NAMES[group]
      : EVENT_ROW_UNRECOGNIZED_CLASS_NAME,
    isError ? EVENT_ROW_ERROR_CLASS_NAME : "",
  ]
    .filter(Boolean)
    .join(" ");
}

type DebugChatRouteKind =
  | "agent"
  | "copilot"
  | "overview"
  | "debug"
  | "terminal"
  | "share";

export interface DebugChatRouteTarget {
  kind: DebugChatRouteKind;
  href: string;
  labelKey: string;
  titleKey: string;
}

function readText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function readCurrentSearch(): string {
  if (typeof window === "undefined") {
    return "";
  }
  return window.location.search || "";
}

export function buildDebugChatRouteUrl(
  kind: DebugChatRouteKind,
  input: {
    agentKey?: unknown;
    chatId?: unknown;
    runId?: unknown;
    terminalKey?: unknown;
    shareId?: unknown;
  },
  currentSearch = "",
): string {
  const agentKey = readText(input.agentKey);
  const chatId = readText(input.chatId);
  const presentation = readSurfacePresentationContext(currentSearch);
  const params = new URLSearchParams();
  if (presentation.lang) params.set("lang", presentation.lang);
  if (presentation.theme) params.set("theme", presentation.theme);

  if (kind === "share") {
    const shareId = readText(input.shareId);
    return shareId.startsWith("share_")
      ? buildConversationSharePath(shareId)
      : "";
  }

  if (kind === "agent" || kind === "copilot") {
    if (!agentKey || !chatId) return "";
    params.set("chatId", chatId);
    return `/${kind}/${encodeURIComponent(agentKey)}?${params.toString()}`;
  }
  if (kind === "terminal") {
    return buildSurfaceRoute({
      kind: "terminal",
      agentKey,
      terminalKey: readText(input.terminalKey) || "main",
    }, presentation);
  }
  if (kind !== "overview" && kind !== "debug") return "";
  return buildSurfaceRoute({ kind, chatId }, presentation);
}

export function buildDebugChatStartOpenTargets(
  event: AgentEvent,
  currentSearch = readCurrentSearch(),
  fallbackAgentKey = "",
  fallbackShareId = "",
): DebugChatRouteTarget[] {
  if (String(event.type || "") !== "chat.start") {
    return [];
  }

  const chatId = readText(event.chatId);
  const agentKey =
    readText(event.agentKey) ||
    readText(event.firstAgentKey) ||
    readText(fallbackAgentKey);
  const shareId =
    readText((event as Record<string, unknown>).shareId) ||
    readText(fallbackShareId);
  if (!chatId || !agentKey) {
    return [];
  }

  const targets: DebugChatRouteTarget[] = [
    {
      kind: "agent",
      href: buildDebugChatRouteUrl(
        "agent",
        { agentKey, chatId },
        currentSearch,
      ),
      labelKey: "rightSidebar.debug.openChat.agent",
      titleKey: "rightSidebar.debug.openChat.agentTitle",
    },
    {
      kind: "copilot",
      href: buildDebugChatRouteUrl(
        "copilot",
        { agentKey, chatId },
        currentSearch,
      ),
      labelKey: "rightSidebar.debug.openChat.copilot",
      titleKey: "rightSidebar.debug.openChat.copilotTitle",
    },
    {
      kind: "overview",
      href: buildDebugChatRouteUrl(
        "overview",
        { agentKey, chatId, runId: event.runId },
        currentSearch,
      ),
      labelKey: "copilot.panel.overview",
      titleKey: "copilot.panel.overview",
    },
    {
      kind: "debug",
      href: buildDebugChatRouteUrl(
        "debug",
        { agentKey, chatId, runId: event.runId },
        currentSearch,
      ),
      labelKey: "copilot.panel.debug",
      titleKey: "copilot.panel.debug",
    },
    {
      kind: "terminal",
      href: buildDebugChatRouteUrl(
        "terminal",
        { agentKey, terminalKey: "main" },
        currentSearch,
      ),
      labelKey: "terminal.panelAria",
      titleKey: "terminal.panelAria",
    },
  ];
  const shareHref = buildDebugChatRouteUrl("share", { shareId });
  if (shareHref) {
    targets.push({
      kind: "share",
      href: shareHref,
      labelKey: "share.label",
      titleKey: "share.label",
    });
  }
  return targets;
}

function openDebugChatRoute(href: string): void {
  if (
    !href ||
    typeof window === "undefined" ||
    typeof window.open !== "function"
  ) {
    return;
  }
  window.open(href, "_blank", "noopener,noreferrer");
}

type DebugEventEntry = { event: AgentEvent; index: number };

const EventRow = React.memo<{
  event: AgentEvent;
  index: number;
  fallbackAgentKey?: string;
  fallbackShareId?: string;
  onSelect: (event: AgentEvent, index: number, target: HTMLDivElement) => void;
}>(({
  event,
  index,
  fallbackAgentKey = "",
  fallbackShareId = "",
  onSelect,
}) => {
  const type = String(event.type || "");
  const ts = formatDebugTime(event.timestamp);
  const hasError = isErrorEventType(type);
  const id = getEventId(event);
  const fullTimeTitle = event.timestamp
    ? new Date(event.timestamp).toLocaleString()
    : undefined;
  const chatRouteTargets = React.useMemo(
    () =>
      buildDebugChatStartOpenTargets(
        event,
        readCurrentSearch(),
        fallbackAgentKey,
        fallbackShareId,
      ),
    [event, fallbackAgentKey, fallbackShareId],
  );
  const handleRowClick = React.useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      onSelect(event, index, e.currentTarget);
    },
    [event, index, onSelect],
  );
  const handleRouteClick = React.useCallback(
    (e: React.MouseEvent<HTMLButtonElement>, href: string) => {
      e.stopPropagation();
      openDebugChatRoute(href);
    },
    [],
  );

  return (
    <div
      className={`${resolveEventRowClassName(type, hasError)} tw:flex tw:items-center`}
      data-event-index={index}
      onClick={handleRowClick}
    >
      <div className="tw:flex tw:min-w-0 tw:flex-1 tw:flex-col tw:overflow-hidden">
        <div className="tw:flex tw:items-center tw:justify-between tw:gap-2">
          <strong className="tw:min-w-0 tw:truncate">{type}</strong>
          <span className={EVENT_ROW_TIME_CLASS_NAME} title={fullTimeTitle}>
            {ts}
          </span>
        </div>
        <div className={EVENT_ROW_ID_CLASS_NAME} title={id || undefined}>
          {id}
        </div>
        {chatRouteTargets.length > 0 ? (
          <div className={EVENT_ROW_ACTIONS_CLASS_NAME}>
            {chatRouteTargets.map((target) => {
              const label = t(target.labelKey);
              const title = t(target.titleKey);
              return (
                <UiButton
                  key={target.kind}
                  className={EVENT_ROW_ROUTE_BUTTON_CLASS_NAME}
                  size="sm"
                  variant="ghost"
                  aria-label={title}
                  title={title}
                  onClick={(e) => handleRouteClick(e, target.href)}
                >
                  <MaterialIcon name="open_in_new" />
                  {label}
                </UiButton>
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
});
EventRow.displayName = "EventRow";

const computeDebugEventKey = (idx: number, entry?: DebugEventEntry): string =>
  entry ? `${entry.index}-${String(entry.event.type || "")}` : `empty-${idx}`;

const DebugEventListView = React.memo<{
  visibleEvents: AgentEvent[];
  fallbackAgentKey: string;
  chatAgentKeyById: ReadonlyMap<string, string>;
  chatShareIdById: ReadonlyMap<string, string>;
  onSelectEvent: (event: AgentEvent, index: number, target: HTMLDivElement) => void;
}>(({
  visibleEvents,
  fallbackAgentKey,
  chatAgentKeyById,
  chatShareIdById,
  onSelectEvent,
}) => {
  const [activeTab, setActiveTab] = React.useState<DebugTabKey>("all");
  const eventsByTab = React.useMemo(
    () => buildDebugEventGroups(visibleEvents),
    [visibleEvents],
  );
  const visibleTabs = React.useMemo(
    () =>
      DEBUG_EVENT_TABS.flatMap((tab) => {
        const entries = eventsByTab.get(tab.key) || [];
        if (tab.key !== "all" && entries.length === 0) {
          return [];
        }
        return [
          {
            key: tab.key,
            label: t("rightSidebar.debug.tabs.labelWithCount", {
              label: t(tab.labelKey),
              count: entries.length,
            }),
            color: tab.color,
            entries,
          },
        ];
      }),
    [eventsByTab],
  );
  const effectiveTab: DebugTabKey = visibleTabs.some(
    (tab) => tab.key === activeTab,
  )
    ? activeTab
    : "all";
  const activeEntries = React.useMemo(
    () =>
      visibleTabs.find((tab) => tab.key === effectiveTab)?.entries ||
      eventsByTab.get("all") ||
      [],
    [effectiveTab, eventsByTab, visibleTabs],
  );
  const renderEventItem = React.useCallback(
    (_idx: number, entry: DebugEventEntry) => {
      const eventChatId = readText(entry.event.chatId);
      return (
        <div className={EVENT_ROW_WRAPPER_CLASS_NAME}>
          <EventRow
            event={entry.event}
            index={entry.index}
            fallbackAgentKey={
              chatAgentKeyById.get(eventChatId) || fallbackAgentKey
            }
            fallbackShareId={chatShareIdById.get(eventChatId)}
            onSelect={onSelectEvent}
          />
        </div>
      );
    },
    [chatAgentKeyById, chatShareIdById, fallbackAgentKey, onSelectEvent],
  );

  return (
    <>
      <div className={DEBUG_FILTER_BAR_CLASS_NAME} role="tablist">
        {visibleTabs.map((item) => (
          <Tag
            key={item.key}
            role="tab"
            aria-selected={effectiveTab === item.key}
            style={{ cursor: "pointer", borderRadius: 12 }}
            color={effectiveTab === item.key ? item.color : undefined}
            onClick={() => setActiveTab(item.key)}
          >
            {item.label}
          </Tag>
        ))}
      </div>
      <div className="tw:min-h-0 tw:flex-1">
        <Virtuoso
          key={effectiveTab}
          className={DEBUG_EVENTS_TAB_CLASS_NAME}
          data={activeEntries}
          initialItemCount={Math.min(activeEntries.length, 30)}
          increaseViewportBy={300}
          computeItemKey={computeDebugEventKey}
          itemContent={renderEventItem}
        />
      </div>
    </>
  );
});
DebugEventListView.displayName = "DebugEventListView";

export const DebugPanelContent: React.FC<{
  independentDetails?: boolean;
  events?: AgentEvent[];
  fallbackAgentKey?: string;
  chatAgentKeyById?: ReadonlyMap<string, string>;
  chatShareIdById?: ReadonlyMap<string, string>;
}> = ({
  independentDetails = false,
  events,
  fallbackAgentKey = "",
  chatAgentKeyById: injectedChatAgentKeyById,
  chatShareIdById: injectedChatShareIdById,
}) => {
  const state = useAppState();
  const dispatch = useAppDispatch();
  const [selectedEvent, setSelectedEvent] = React.useState<{
    event: AgentEvent;
    index: number;
    anchor: { x: number; y: number };
  } | null>(null);
  const globalPopoverRef = React.useRef({
    index: state.eventPopoverIndex,
    event: state.eventPopoverEventRef,
  });
  globalPopoverRef.current = {
    index: state.eventPopoverIndex,
    event: state.eventPopoverEventRef,
  };
  const visibleEvents = events ?? state.debugEvents;

  const openEventPopover = React.useCallback(
    (event: AgentEvent, idx: number, target: HTMLDivElement) => {
      const rect = target.getBoundingClientRect();
      const anchor = { x: rect.left, y: rect.bottom };
      if (independentDetails) {
        setSelectedEvent((current) =>
          current && current.event === event ? null : { event, index: idx, anchor },
        );
        return;
      }
      const current = globalPopoverRef.current;
      if (
        current.index >= 0 &&
        (current.event ? current.event === event : current.index === idx)
      ) {
        dispatch({
          type: "SET_EVENT_POPOVER",
          index: -1,
          event: null,
          anchor: null,
        });
        return;
      }
      dispatch({
        type: "SET_EVENT_POPOVER",
        index: idx,
        event,
        anchor,
      });
    },
    [dispatch, independentDetails],
  );
  const handleCloseSelectedEvent = React.useCallback(() => {
    setSelectedEvent(null);
  }, []);

  const chatAgentKeyById = React.useMemo(() => {
    if (events !== undefined) {
      return new Map(injectedChatAgentKeyById || []);
    }
    const next = new Map<string, string>();
    state.chatAgentById.forEach((agentKey, chatId) => {
      const normalizedChatId = readText(chatId);
      const normalizedAgentKey = readText(agentKey);
      if (normalizedChatId && normalizedAgentKey) {
        next.set(normalizedChatId, normalizedAgentKey);
      }
    });
    state.chats.forEach((chat) => {
      const chatId = readText(chat?.chatId);
      const agentKey =
        readText(chat?.agentKey) || readText(chat?.firstAgentKey);
      if (chatId && agentKey && !next.has(chatId)) {
        next.set(chatId, agentKey);
      }
    });
    const activeChatId = readText(state.chatId);
    const activeAgentKey =
      readText(state.currentRunAgentKey) ||
      readText(state.pendingNewChatAgentKey);
    if (activeChatId && activeAgentKey && !next.has(activeChatId)) {
      next.set(activeChatId, activeAgentKey);
    }
    return next;
  }, [
    events,
    injectedChatAgentKeyById,
    state.chatAgentById,
    state.chatId,
    state.chats,
    state.currentRunAgentKey,
    state.pendingNewChatAgentKey,
  ]);
  const chatShareIdById = React.useMemo(() => {
    if (events !== undefined) {
      return new Map(injectedChatShareIdById || []);
    }
    const next = new Map<string, string>();
    state.chats.forEach((chat) => {
      const chatId = readText(chat?.chatId);
      const shareId = readText(chat?.shareId);
      if (chatId && buildConversationSharePath(shareId)) {
        next.set(chatId, shareId);
      }
    });
    return next;
  }, [events, injectedChatShareIdById, state.chats]);

  return (
    <div className={DEBUG_PANEL_CLASS_NAME}>
      <div className={DEBUG_EVENT_LIST_CLASS_NAME} id="events-list">
        {visibleEvents.length === 0 ? (
          <div className={presentationClasses("status-line")}>{t("rightSidebar.debug.empty")}</div>
        ) : (
          <DebugEventListView
            visibleEvents={visibleEvents}
            fallbackAgentKey={fallbackAgentKey}
            chatAgentKeyById={chatAgentKeyById}
            chatShareIdById={chatShareIdById}
            onSelectEvent={openEventPopover}
          />
        )}
      </div>
      {independentDetails && selectedEvent ? (
        <EventInspector
          event={selectedEvent.event}
          events={visibleEvents}
          index={selectedEvent.index}
          anchor={selectedEvent.anchor}
          onClose={handleCloseSelectedEvent}
        />
      ) : null}
    </div>
  );
};
