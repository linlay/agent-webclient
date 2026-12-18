import { agentDisplayName } from "@/shared/utils/agentDisplayName";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import styles from "./HistoryModal.module.css";
import { Flex, Input, InputRef, Tooltip } from "antd";
import type { AppState } from "@/app/state/AppContext";
import type { Chat } from "@/features/chats/lib/chatState";
import { isChatUnread, normalizeChatReadState } from "@/features/chats/lib/chatReadState";
import { isChatActiveRun } from "@/features/chats/lib/chatRunState";
import {
  formatChatTimeLabel,
  resolveConversationDisplayTitle,
} from "@/features/chats/lib/chatListFormatter";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { UiListItem } from "@/shared/ui/UiListItem";
import { UiButton } from "@/shared/ui/UiButton";
import useApp from "antd/es/app/useApp";
import { useI18n } from "@/shared/i18n";
import {
  getChats,
  markChatRead,
  searchGlobal,
} from "@/shared/data";
import { getOpenedChats } from "@/shared/data/api/requests/chats";
import { mergeFetchedChats } from "@/features/chats/lib/chatSummary";
import { useAppContext } from "@/app/state/provider";
import {
  HistoryFilter,
  type HistoryDateRange,
} from "@/features/chats/components/HistoryFilter";
import { ModalTitleBar } from "@/shared/ui/ModalTitleBar";
import { AwaitingStatusChip } from "@/shared/ui/AwaitingStatusChip";
import { StatusChip } from "@/shared/ui/StatusChip";
import { readEpochMillis } from "@/shared/utils/platformTime";
import { useChatOperations, useChatUnreadAction } from "@/features/chats/hooks/useChatOperations";

function isChatForAgent(chat: Chat, agentKey: string): boolean {
  if (!agentKey) return true;
  const chatAgentKey = String(
    chat?.agentKey || chat?.firstAgentKey || "",
  ).trim();
  return chatAgentKey === agentKey;
}

function isChatInDateRange(
  chat: Chat,
  dateRange: HistoryDateRange,
): boolean {
  if (!dateRange) return true;
  const [start, end] = dateRange;
  const updatedAt = readEpochMillis(chat.updatedAt);
  if (updatedAt === undefined) return false;
  if (start && updatedAt < start.startOf("day").valueOf()) return false;
  if (end && updatedAt > end.endOf("day").valueOf()) return false;
  return true;
}

function resolveCurrentAgentKey(
  state: Pick<
    AppState,
    "chatId" | "chats" | "chatAgentById" | "workerSelectionKey"
  >,
): string {
  const chatId = String(state.chatId || "").trim();
  if (chatId) {
    const chat = (Array.isArray(state.chats) ? state.chats : []).find(
      (item) => String(item?.chatId || "") === chatId,
    );
    const agentKey = String(
      chat?.agentKey ||
        chat?.firstAgentKey ||
        state.chatAgentById?.get(chatId) ||
        "",
    ).trim();
    if (agentKey) return agentKey;
  }
  const selectionKey = String(state.workerSelectionKey || "").trim();
  if (selectionKey.startsWith("agent:")) {
    return selectionKey.slice("agent:".length);
  }
  return "";
}

function compareChatFreshness(a: Chat, b: Chat): number {
  const updatedA = readEpochMillis(a?.updatedAt) ?? 0;
  const updatedB = readEpochMillis(b?.updatedAt) ?? 0;
  if (updatedA !== updatedB) return updatedB - updatedA;
  return String(a?.chatId || "").localeCompare(String(b?.chatId || ""));
}

function clampIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  return Math.max(0, Math.min(index, length - 1));
}

export const HistoryModal: React.FC<{
  onSelectChat: (chatId: string) => void;
  onClose?: () => void;
  titleBarVariant?: "default" | "drawer";
  initialAgentKey?: string;
  includeOpenedChats?: boolean;
}> = ({ onSelectChat, onClose, titleBarVariant = "default", initialAgentKey, includeOpenedChats = false }) => {
  const { modal, message } = useApp();
  const inputRef = useRef<InputRef>(null);
  const historyListRef = useRef<HTMLDivElement>(null);
  const historyItemRefs = useRef<Array<HTMLElement | null>>([]);
  const { state, dispatch } = useAppContext();
  const { t } = useI18n();
  const { canMarkUnread, markUnread } = useChatUnreadAction(t);
  const { pending, archive, remove, removeMany, exportChat } = useChatOperations(
    state.chatId, dispatch, t,
  );
  const [remoteHistoryRows, setRemoteHistoryRows] = useState<Chat[] | null>(
    null,
  );
  const [openedHistory, setOpenedHistory] = useState<{ agentKey: string; ids: Set<string> }>({ agentKey: "", ids: new Set() });
  const [historySearch, setHistorySearch] = useState("");
  const [historyIndex, setHistoryIndex] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedChatIds, setSelectedChatIds] = useState<string[]>([]);
  const [selectedAgentKey, setSelectedAgentKey] = useState(
    () => initialAgentKey ?? resolveCurrentAgentKey(state),
  );
  const [dateRange, setDateRange] = useState<HistoryDateRange>(null);
  const defaultSelectionAppliedRef = useRef(false);
  const chatsRef = useRef(state.chats);

  useEffect(() => {
    chatsRef.current = state.chats;
  }, [state.chats]);

  const agents = useMemo(
    () => (Array.isArray(state.agents) ? state.agents : []),
    [state.agents],
  );

  const agentNameByKey = useMemo(() => {
    const map = new Map<string, string>();
    agents.forEach((agent) => {
      if (agent?.key) map.set(String(agent.key), agentDisplayName(agent.name || agent.key, agent));
    });
    return map;
  }, [agents]);

  const resolveAgentName = (chat: Chat): string => {
    const key = String(chat?.agentKey || chat?.firstAgentKey || "").trim();
    return key ? agentNameByKey.get(key) || key : "";
  };

  const localHistoryRows = useMemo(() => {
    const chats = Array.isArray(state.chats) ? state.chats : [];
    return chats
      .filter(
        (chat) =>
          (isChatForAgent(chat, selectedAgentKey) || (openedHistory.agentKey === selectedAgentKey && openedHistory.ids.has(chat.chatId))) &&
          isChatInDateRange(chat, dateRange) &&
          String(chat?.chatId || ""),
      )
      .slice()
      .sort(compareChatFreshness);
  }, [state.chats, selectedAgentKey, dateRange, openedHistory]);

  const totalChatCount = useMemo(() => {
    const chats = Array.isArray(state.chats) ? state.chats : [];
    return chats.filter((chat) => String(chat?.chatId || "")).length;
  }, [state.chats]);

  const filteredChatCount = localHistoryRows.length;

  useEffect(() => {
    const query = historySearch.trim();
    setRemoteHistoryRows(null);
    if (!selectedAgentKey || !query) return;
    let disposed = false;
    const timer = window.setTimeout(() => {
      void searchGlobal({ query, agentKey: selectedAgentKey, limit: 30 })
        .then((response) => {
          if (disposed) return;
          const seenChatIds = new Set<string>();
          const rows: Chat[] = [];
          const results = Array.isArray(response.data?.results)
            ? response.data.results
            : [];
          results.forEach((result) => {
            const chat: Chat = {
              chatId: String(result.chatId || ""),
              chatName: String(result.chatName || ""),
              agentKey: result.agentKey,

              updatedAt: readEpochMillis(result.timestamp) ?? 0,
              lastRunId: String(result.runId || ""),
              lastRunContent: String(result.snippet || ""),
              searchSnippet: String(result.snippet || ""),
            };
            if (!chat.chatId || seenChatIds.has(chat.chatId)) return;
            seenChatIds.add(chat.chatId);
            rows.push(chat);
          });
          setRemoteHistoryRows(rows);
        })
        .catch((error) => {
          if (disposed) return;
          dispatch({
            type: "APPEND_DEBUG",
            line: `[search error] ${(error as Error).message}`,
          });
          setRemoteHistoryRows([]);
        });
    }, 250);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, [dispatch, historySearch, selectedAgentKey]);

  const historyRows = useMemo(() => {
    const search = historySearch.trim().toLowerCase();
    if (remoteHistoryRows) {
      const openedMatches = localHistoryRows.filter(chat => openedHistory.agentKey === selectedAgentKey && openedHistory.ids.has(chat.chatId) &&
        [chat.chatName, chat.chatId, chat.lastRunContent].join(" ").toLowerCase().includes(search));
      const byId = new Map(localHistoryRows.map(row => [row.chatId, row]));
      return mergeFetchedChats(openedMatches, remoteHistoryRows.map(row => {
        const local = byId.get(row.chatId);
        return local ? { ...row, read: local.read, lastRunId: local.lastRunId } : row;
      })).sort(compareChatFreshness);
    }
    if (!search) return localHistoryRows;
    return localHistoryRows.filter((chat) =>
      [chat.chatName, chat.chatId, chat.lastRunContent]
        .join(" ")
        .toLowerCase()
        .includes(search),
    );
  }, [localHistoryRows, historySearch, remoteHistoryRows, openedHistory, selectedAgentKey]);

  const activeIndex = clampIndex(historyIndex, historyRows.length);
  const unreadCount = historyRows.reduce(
    (count, chat) => count + (isChatUnread(chat) ? 1 : 0),
    0,
  );
  // 删除范围只取当前筛选结果里仍可见的选中项，避免删到列表外的对话。
  const selectedRows = historyRows.filter((chat) =>
    selectedChatIds.includes(chat.chatId),
  );
  const allVisibleSelected =
    historyRows.length > 0 && selectedRows.length === historyRows.length;

  const toggleSelectMode = () => {
    if (selectMode) setSelectedChatIds([]);
    setSelectMode(!selectMode);
  };

  const toggleChatSelected = (chatId: string) => {
    setSelectedChatIds((ids) =>
      ids.includes(chatId)
        ? ids.filter((id) => id !== chatId)
        : [...ids, chatId],
    );
  };

  const toggleSelectAllVisible = () => {
    setSelectedChatIds(allVisibleSelected ? [] : historyRows.map((chat) => chat.chatId));
  };

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [selectedAgentKey]);

  const loadChats = useCallback(
    async (agentKey: string, options?: { replace?: boolean }) => {
      setRefreshing(true);
      try {
        const [response, opened] = await Promise.all([
          getChats(agentKey ? { agentKey } : {}),
          includeOpenedChats && agentKey ? getOpenedChats(agentKey) : Promise.resolve(null),
        ]);
        const openedChats: Chat[] = (Array.isArray(opened?.data) ? opened.data : []).map(chat => ({
          ...chat, read: normalizeChatReadState(chat.read),
          hasActiveRun: chat.hasActiveRun ?? Boolean(chat.activeRun),
          hasPendingAwaiting: chat.hasPendingAwaiting ?? Boolean(chat.awaiting),
        }));
        setOpenedHistory({ agentKey, ids: new Set(openedChats.map(chat => chat.chatId)) });
        const fetchedChats = Array.isArray(response.data)
          ? (response.data as Chat[])
          : [];
        let chats = mergeFetchedChats(
          options?.replace ? [] : chatsRef.current,
          [...fetchedChats, ...openedChats],
        );
        if (options?.replace && agentKey) {
          // 单 Agent 刷新只替换自身目录，保留其他 Agent 的本地摘要。
          const fetchedChatIds = new Set(
            chats.map((chat) => String(chat?.chatId || "")),
          );
          chatsRef.current.forEach((chat) => {
            const chatId = String(chat?.chatId || "");
            if (!chatId || fetchedChatIds.has(chatId)) return;
            if (isChatForAgent(chat, agentKey)) return;
            chats = [chat, ...chats];
          });
        }
        chatsRef.current = chats;
        dispatch({ type: "SET_CHATS", chats });
      } catch (error) {
        dispatch({
          type: "APPEND_DEBUG",
          line: `[loadChats error] ${(error as Error).message}`,
        });
      } finally {
        setRefreshing(false);
      }
    },
    [dispatch, includeOpenedChats],
  );

  useEffect(() => {
    void loadChats(selectedAgentKey);
  }, [loadChats, selectedAgentKey]);

  useEffect(() => {
    defaultSelectionAppliedRef.current = false;
  }, [selectedAgentKey]);

  useEffect(() => {
    if (historySearch) {
      defaultSelectionAppliedRef.current = false;
      return;
    }
    if (defaultSelectionAppliedRef.current) return;
    const currentChatId = String(state.chatId || "").trim();
    if (!currentChatId) return;
    const currentChatIndex = historyRows.findIndex(
      (chat) => String(chat.chatId || "") === currentChatId,
    );
    if (currentChatIndex < 0) return;
    defaultSelectionAppliedRef.current = true;
    if (historyIndex !== currentChatIndex) {
      setHistoryIndex(currentChatIndex);
    }
  }, [historyRows, historyIndex, historySearch, state.chatId]);

  useEffect(() => {
    historyItemRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const getHistoryTitle = (chat: Chat) =>
    resolveConversationDisplayTitle(chat, t("leftSidebar.titleUntitled"));

  const removeRemoteHistoryRow = (chatId: string) => {
    setRemoteHistoryRows((rows) =>
      rows ? rows.filter((row) => String(row.chatId || "") !== chatId) : rows,
    );
  };

  const handleHistoryKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (historyRows.length === 0) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      const delta = event.key === "ArrowDown" ? 1 : -1;
      setHistoryIndex(clampIndex(activeIndex + delta, historyRows.length));
      const listElement = historyListRef.current;
      if (!listElement || !listElement.contains(event.target as Node)) {
        window.requestAnimationFrame(() => {
          listElement?.focus();
        });
      }
      return;
    }
    if (event.key === "Enter") {
      const target = historyRows[activeIndex];
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      if (selectMode) {
        toggleChatSelected(target.chatId);
        return;
      }
      onSelectChat(target.chatId);
    }
  };

  const handleAgentChange = (agentKey: string) => {
    setSelectedAgentKey(agentKey);
    setRemoteHistoryRows(null);
    setHistoryIndex(0);
  };

  const handleDateRangeChange = (range: HistoryDateRange) => {
    setDateRange(range);
    setHistoryIndex(0);
  };

  const handleResetFilters = () => {
    setSelectedAgentKey("");
    setDateRange(null);
    setRemoteHistoryRows(null);
    setHistoryIndex(0);
  };

  const handleRefresh = () => {
    setHistorySearch("");
    void loadChats(selectedAgentKey, { replace: true });
  };

  const handleMarkAllRead = async (event: React.MouseEvent<HTMLElement>) => {
    event.stopPropagation();
    const agentKeys =
      selectedAgentKey
        ? [selectedAgentKey]
        : agents
            .map((agent) => String(agent?.key || "").trim())
            .filter(Boolean);
    if (agentKeys.length === 0) return;
    agentKeys.forEach((agentKey) =>
      dispatch({ type: "MARK_AGENT_CHATS_READ", agentKey }),
    );
    try {
      await Promise.all(
        agentKeys.map((agentKey) => markChatRead({ agentKey })),
      );
    } catch (error) {
      dispatch({
        type: "APPEND_DEBUG",
        line: `[mark all read error] ${(error as Error).message}`,
      });
      window.dispatchEvent(new CustomEvent("agent:refresh-worker-data"));
    }
  };

  const handleExport = async (chatId: string, format: "markdown" | "html") => {
    if (!chatId || pending) return;
    try {
      const outcome = await exportChat(chatId, format);
      if (outcome.status === "canceled") return;
      if (outcome.status === "started") { message.info(t("api.downloadStarted")); return; }
      message.success(
        t(format === "html" ? "history.exportedHtml" : "history.exported"),
      );
    } catch (error) {
      message.error(
        error instanceof Error ? error.message : t(
          format === "html"
            ? "history.exportHtmlFailed"
            : "history.exportFailed",
        ),
      );
    }
  };
  const handleArchive = (chat: Chat) => {
    if (!chat || !chat?.chatId || pending) return;
    modal.confirm({
      title: t("chatActions.archive.title"),
      content: getHistoryTitle(chat),
      okText: t("chatActions.archive.ok"),
      cancelText: t("chatActions.cancel"),
      onOk: async () => {
        await archive(chat.chatId, removeRemoteHistoryRow);
      },
    });
  };
  const handleDelete = (chat: Chat) => {
    if (!chat || !chat?.chatId || pending) return;
    modal.confirm({
      title: t("chatActions.delete.title"),
      content: getHistoryTitle(chat),
      okText: t("chatActions.delete.ok"),
      okButtonProps: { danger: true },
      cancelText: t("chatActions.cancel"),
      onOk: async () => {
        await remove(chat.chatId, removeRemoteHistoryRow);
      },
    });
  };
  const handleBatchDelete = () => {
    if (pending || selectedRows.length === 0) return;
    const chatIds = selectedRows.map((chat) => chat.chatId);
    modal.confirm({
      title: t("history.batchDelete.title"),
      content: t("history.batchDelete.content", { count: chatIds.length }),
      okText: t("chatActions.delete.ok"),
      okButtonProps: { danger: true },
      cancelText: t("chatActions.cancel"),
      onOk: async () => {
        const results = await removeMany(chatIds, removeRemoteHistoryRow);
        const resultByChatId = new Map(
          results.map((result) => [result.chatId, result]),
        );
        let deleted = 0;
        let skipped = 0;
        let failed = 0;
        for (const chatId of chatIds) {
          const result = resultByChatId.get(chatId);
          if (result?.success) deleted += 1;
          else if (result?.code === "active_run") skipped += 1;
          else failed += 1;
        }
        setSelectedChatIds(
          chatIds.filter((chatId) => !resultByChatId.get(chatId)?.success),
        );
        if (failed > 0) {
          message.error(t("history.batchDelete.partial", { deleted, skipped, failed }));
        } else if (skipped > 0) {
          message.warning(t("history.batchDelete.skipped", { deleted, skipped }));
        } else {
          message.success(t("history.batchDelete.success", { count: deleted }));
        }
      },
    });
  };
  return (
    <div className={`command-modal-section ${styles.historyPanel}`}>
      <ModalTitleBar
        variant={titleBarVariant}
        drawerAction="back"
        onClose={() => onClose?.()}
        className="history-modal-title"
      >
        <Input
          ref={inputRef}
          prefix={
            <MaterialIcon
              name="search"
              className="sidebar-static-icon"
              style={{ color: "var(--text-muted)" }}
            />
          }
          variant="borderless"
          placeholder={t("history.searchPlaceholder")}
          value={historySearch}
          onKeyDown={handleHistoryKeyDown}
          onChange={(event) => {
            setHistorySearch(event.target.value);
            setRemoteHistoryRows(null);
            setHistoryIndex(0);
          }}
        />
        {selectMode ? (
          <div className="history-batch-bar">
            <span className="history-batch-count">
              {t("history.batchSelected", { count: selectedRows.length })}
            </span>
            <UiButton
              variant="ghost"
              size="sm"
              disabled={historyRows.length === 0}
              onClick={toggleSelectAllVisible}
            >
              {t(allVisibleSelected ? "history.batchClearSelection" : "history.batchSelectAll")}
            </UiButton>
            <Tooltip title={t("history.batchDelete.action")}>
              <UiButton
                className="ui-icon-hover-24"
                variant="ghost"
                color="danger"
                size="sm"
                iconOnly
                loading={pending}
                disabled={selectedRows.length === 0}
                aria-label={t("history.batchDelete.action")}
                onClick={handleBatchDelete}
              >
                <MaterialIcon name="delete" />
              </UiButton>
            </Tooltip>
          </div>
        ) : null}
        <UiButton
          className="history-batch-toggle"
          size="sm"
          variant="ghost"
          active={selectMode}
          aria-pressed={selectMode}
          onClick={toggleSelectMode}
        >
          {t(selectMode ? "history.batchCancel" : "history.batchManage")}
        </UiButton>
        {titleBarVariant === "drawer" ? null : (
          <HistoryFilter
            agentKey={selectedAgentKey}
            agents={agents}
            dateRange={dateRange}
            filteredCount={filteredChatCount}
            totalCount={totalChatCount}
            onAgentChange={handleAgentChange}
            onDateRangeChange={handleDateRangeChange}
            onReset={handleResetFilters}
          />
        )}
        {unreadCount > 0 && (
          <UiButton
            variant="ghost"
            color="accent"
            size="sm"
            onClick={handleMarkAllRead}
          >
            {t("history.markAllRead")}
          </UiButton>
        )}
        <Tooltip title={t("history.refresh")}>
          <UiButton
            className="ui-icon-hover-24"
            size="sm"
            variant="ghost"
            iconOnly
            loading={refreshing}
            aria-label={t("history.refresh")}
            onClick={handleRefresh}
          >
            <MaterialIcon name="refresh" />
          </UiButton>
        </Tooltip>
      </ModalTitleBar>
      {historyRows.length === 0 ? (
        <div className="command-empty-state">{t("history.empty")}</div>
      ) : (
        <div
          ref={historyListRef}
          className="command-modal-list command-modal-list-focusable history-list-container"
          tabIndex={0}
          role={selectMode ? "group" : "listbox"}
          aria-label={t("history.ariaLabel")}
          onKeyDown={handleHistoryKeyDown}
        >
          {historyRows.map((chat, index) => {
            const historyTitle = getHistoryTitle(chat);
            const agentName = resolveAgentName(chat);
            const checked = selectMode && selectedChatIds.includes(chat.chatId);
            return (
              <UiListItem
                ref={(element) => {
                  historyItemRefs.current[index] = element;
                }}
                key={chat.chatId}
                className={`command-list-item history-list-item ${index === activeIndex ? "is-active" : ""} ${selectMode ? "is-selectable" : ""} ${checked ? "is-checked" : ""}`}
                selected={index === activeIndex}
                role={selectMode ? "checkbox" : "option"}
                aria-selected={selectMode ? undefined : index === activeIndex}
                aria-checked={selectMode ? checked : undefined}
                onClick={() =>
                  selectMode
                    ? toggleChatSelected(chat.chatId)
                    : onSelectChat(chat.chatId)
                }
              >
                {selectMode ? (
                  <span className="history-list-checkbox" aria-hidden="true">
                    {checked ? <MaterialIcon name="check" /> : null}
                  </span>
                ) : null}
                <Flex align="center" gap={6} className="history-list-summary">
                  <span className="history-list-title">{historyTitle}</span>
                  {isChatUnread(chat) ? (
                    <span className="history-list-unread-dot" role="img" aria-label={t("history.unread")} />
                  ) : null}
                  {isChatActiveRun(chat) ? (
                    <StatusChip tone="active" dot pulse className="history-list-status">
                      {t("history.running")}
                    </StatusChip>
                  ) : null}
                  {chat.hasPendingAwaiting ? (
                    <AwaitingStatusChip mode={chat.awaiting?.mode} className="history-list-status" />
                  ) : null}
                  {agentName ? (
                    <span className="history-list-agent-name">{agentName}</span>
                  ) : null}
                  <span className="history-list-action-time">
                    {formatChatTimeLabel(readEpochMillis(chat.updatedAt))}
                  </span>
                </Flex>
                {selectMode ? null : (
                  <Flex align="center" className="history-list-actions">
                    <Tooltip title={t("chatActions.markUnread")}>
                      <span onClick={event => event.stopPropagation()}>
                        <UiButton className="ui-icon-hover-24" size="sm" variant="ghost" iconOnly
                          aria-label={t("chatActions.markUnread")} disabled={!canMarkUnread(chat)}
                          onClick={() => void markUnread(chat)}>
                          <MaterialIcon name="draft" />
                        </UiButton>
                      </span>
                    </Tooltip>
                    <Tooltip title={t("history.action.export")}>
                      <UiButton
                        className="ui-icon-hover-24"
                        size="sm"
                        variant="ghost"
                        iconOnly
                        loading={pending}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleExport(chat.chatId, "markdown");
                        }}
                      >
                        <MaterialIcon
                          name="export"
                          style={{ color: "var(--accent)" }}
                        />
                      </UiButton>
                    </Tooltip>
                    <Tooltip title={t("history.action.exportHtml")}>
                      <UiButton
                        className="ui-icon-hover-24"
                        size="sm"
                        variant="ghost"
                        iconOnly
                        loading={pending}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleExport(chat.chatId, "html");
                        }}
                      >
                        <MaterialIcon
                          name="html"
                          style={{ color: "var(--accent)" }}
                        />
                      </UiButton>
                    </Tooltip>
                    <Tooltip title={t("history.action.archive")}>
                      <UiButton
                        className="ui-icon-hover-24"
                        size="sm"
                        variant="ghost"
                        iconOnly
                        onClick={(e) => {
                          e.stopPropagation();
                          handleArchive(chat);
                        }}
                      >
                        <MaterialIcon name="inventory_2" />
                      </UiButton>
                    </Tooltip>
                    <Tooltip title={t("history.action.delete")}>
                      <UiButton
                        className="ui-icon-hover-24"
                        size="sm"
                        variant="ghost"
                        iconOnly
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDelete(chat);
                        }}
                      >
                        <MaterialIcon
                          name="delete"
                          style={{ color: "var(--accent-danger)" }}
                        />
                      </UiButton>
                    </Tooltip>
                  </Flex>
                )}
                <div className="command-list-preview">
                  {chat.searchSnippet ||
                    chat.lastRunContent ||
                    t("history.noPreview")}
                </div>
              </UiListItem>
            );
          })}
        </div>
      )}
    </div>
  );
};
