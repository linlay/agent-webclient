import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Modal } from "antd";
import { useAppContext } from "@/app/state/AppContext";
import type { Agent } from "@/features/agents/lib/agentState";
import type { Chat } from "@/features/chats/lib/chatState";
import {
  usePushSignal,
  useReconnectSignal,
} from "@/features/transport/hooks/useRefreshSignals";
import {
  deleteArchive,
  getAgents,
  getArchive,
  getArchives,
  restoreArchives,
  searchArchives,
  type ArchiveDetailResponse,
  type ArchivedSummaryResponse,
  type ChatSummaryResponse,
} from "@/shared/data";
import { buildArchiveConversationData } from "@/features/archive/lib/archiveConversation";
import {
  archiveAgentKeyOf,
  asArchiveSummary,
  filterArchives,
  formatArchiveUsageSummary,
  normalizeRestoredChat,
  type ArchiveDateRange,
} from "@/features/archive/lib/archiveViewModel";
import { t } from "@/shared/i18n";

const ARCHIVE_PAGE_SIZE = 30;
const ARCHIVE_REFRESH_DEBOUNCE_MS = 120;

export type RestoredArchiveChatSummary = Pick<
  ChatSummaryResponse,
  "agentKey" | "chatId"
>;

export interface UseArchiveRuntimeOptions {
  active: boolean;
  selectedChatId?: string;
  onSelectedChatIdChange?: (chatId: string) => void;
  onOpenRestoredChat?: (summary: RestoredArchiveChatSummary) => void;
  showAgentFilter: boolean;
}

export function useArchiveRuntime(options: UseArchiveRuntimeOptions) {
  const { state, dispatch } = useAppContext();
  const [query, setQuery] = useState("");
  const [agents, setAgents] = useState<Agent[]>([]);
  const [agentFilter, setAgentFilter] = useState("");
  const [archivedRange, setArchivedRange] = useState<ArchiveDateRange>(null);
  const [createdRange, setCreatedRange] = useState<ArchiveDateRange>(null);
  const [lastRunRange, setLastRunRange] = useState<ArchiveDateRange>(null);
  const [items, setItems] = useState<ArchivedSummaryResponse[]>([]);
  const [total, setTotal] = useState(0);
  const [loadingList, setLoadingList] = useState(false);
  const [internalSelectedChatId, setInternalSelectedChatId] = useState("");
  const [detail, setDetail] = useState<ArchiveDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [actionResult, setActionResult] = useState("");

  const selected =
    options.selectedChatId !== undefined
      ? options.selectedChatId
      : internalSelectedChatId;
  const currentWorker = state.workerIndexByKey.get(state.workerSelectionKey);
  const scopedAgentKey =
    currentWorker?.type === "agent" ? String(currentWorker.sourceId || "") : "";
  const archiveAgentKey = options.showAgentFilter
    ? agentFilter
    : scopedAgentKey;

  const updateSelected = useCallback(
    (chatId: string) => {
      if (options.onSelectedChatIdChange) {
        options.onSelectedChatIdChange(chatId);
      } else {
        setInternalSelectedChatId(chatId);
      }
    },
    [options.onSelectedChatIdChange],
  );
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const reloadTimerRef = useRef<number | undefined>(undefined);

  const loadArchives = useCallback(async (): Promise<
    ArchivedSummaryResponse[]
  > => {
    if (!options.active) return [];
    setLoadingList(true);
    try {
      const trimmedQuery = query.trim();
      if (trimmedQuery) {
        const response = await searchArchives({
          query: trimmedQuery,
          agentKey: archiveAgentKey || undefined,
          limit: ARCHIVE_PAGE_SIZE,
        });
        const results = (response.data?.results || []).map(asArchiveSummary);
        setItems(results);
        setTotal(response.data?.count || results.length);
        return results;
      }
      const accumulated: ArchivedSummaryResponse[] = [];
      let offset = 0;
      while (true) {
        const response = await getArchives({
          agentKey: archiveAgentKey || undefined,
          limit: ARCHIVE_PAGE_SIZE,
          offset,
        });
        const pageItems = response.data?.items || [];
        accumulated.push(...pageItems);
        const pageTotal = response.data?.total || pageItems.length;
        offset += pageItems.length;
        if (pageItems.length === 0 || offset >= pageTotal) break;
      }
      setItems(accumulated);
      setTotal(accumulated.length);
      return accumulated;
    } catch (error) {
      dispatch({
        type: "APPEND_DEBUG",
        line: `[archive list error] ${(error as Error).message}`,
      });
      setItems([]);
      setTotal(0);
      return [];
    } finally {
      setLoadingList(false);
    }
  }, [archiveAgentKey, dispatch, options.active, query]);

  const loadArchiveDetail = useCallback(
    async (chatId: string, updateSelection = true) => {
      const normalizedChatId = String(chatId || "").trim();
      if (!normalizedChatId) return;
      if (updateSelection) updateSelected(normalizedChatId);
      setLoadingDetail(true);
      try {
        const response = await getArchive(normalizedChatId, false);
        setDetail(response.data || null);
      } catch (error) {
        dispatch({
          type: "APPEND_DEBUG",
          line: `[archive detail error] ${(error as Error).message}`,
        });
        setDetail(null);
      } finally {
        setLoadingDetail(false);
      }
    },
    [dispatch, updateSelected],
  );

  useEffect(() => {
    if (!options.active) return;
    let disposed = false;
    void getAgents({  scope: "nav" })
      .then((response) => {
        if (disposed) return;
        const items = Array.isArray(response.data) ? (response.data as Agent[]) : [];
        setAgents(
          items.filter(
            (item): item is Agent =>
              Boolean(
                item &&
                  typeof item === "object" &&
                  "key" in item &&
                  String(item.key || "").trim(),
              ),
          ),
        );
      })
      .catch((error) => {
        if (disposed) return;
        dispatch({
          type: "APPEND_DEBUG",
          line: `[archive agents error] ${(error as Error).message}`,
        });
        setAgents([]);
      });
    return () => {
      disposed = true;
    };
  }, [dispatch, options.active]);

  useEffect(() => {
    if (!options.active) return;
    const timer = window.setTimeout(() => void loadArchives(), 180);
    return () => window.clearTimeout(timer);
  }, [loadArchives, options.active]);

  /** Manual reload from the list toolbar. */
  const refresh = useCallback(() => {
    if (!options.active) return;
    void loadArchives();
  }, [loadArchives, options.active]);

  // The conversation shell's Push handler isn't mounted on this route.
  // Reload directly for changes from other windows and after reconnects.
  const reloadFromPush = useCallback(() => {
    if (!options.active) return;
    if (reloadTimerRef.current !== undefined) {
      window.clearTimeout(reloadTimerRef.current);
    }
    reloadTimerRef.current = window.setTimeout(() => {
      reloadTimerRef.current = undefined;
      void loadArchives().then((nextItems) => {
        const currentSelected = String(selectedRef.current || "").trim();
        if (!currentSelected) return;
        if (nextItems.some((item) => item.chatId === currentSelected)) return;
        updateSelected("");
        setDetail(null);
      });
    }, ARCHIVE_REFRESH_DEBOUNCE_MS);
  }, [loadArchives, options.active, updateSelected]);
  useEffect(
    () => () => {
      if (reloadTimerRef.current !== undefined) {
        window.clearTimeout(reloadTimerRef.current);
        reloadTimerRef.current = undefined;
      }
    },
    [],
  );
  usePushSignal("chat.archived", reloadFromPush, options.active);
  usePushSignal("archive.restored", reloadFromPush, options.active);
  usePushSignal("archive.deleted", reloadFromPush, options.active);
  useReconnectSignal(reloadFromPush, options.active);

  useEffect(() => {
    if (!options.active) return;
    const normalizedSelected = String(selected || "").trim();
    if (!normalizedSelected) {
      setDetail(null);
      return;
    }
    void loadArchiveDetail(normalizedSelected, false);
  }, [loadArchiveDetail, options.active, selected]);

  const removeArchiveItems = useCallback(
    (chatIds: string[]) => {
      if (chatIds.length === 0) return;
      const removed = new Set(chatIds);
      setItems((current) => current.filter((item) => !removed.has(item.chatId)));
      setTotal((current) => Math.max(0, current - removed.size));
      if (selectedRef.current && removed.has(selectedRef.current)) {
        updateSelected("");
        setDetail(null);
      }
    },
    [updateSelected],
  );

  const removeArchiveItem = useCallback(
    (chatId: string) => removeArchiveItems([chatId]),
    [removeArchiveItems],
  );

  const groupTargets = useCallback(
    (agentKey: string) => {
      const normalized = String(agentKey || "").trim();
      return items.filter((item) => archiveAgentKeyOf(item) === normalized);
    },
    [items],
  );

  const archiveAgentName = useCallback(
    (agentKey: string) => {
      const normalized = String(agentKey || "").trim();
      if (!normalized) return t("archive.group.unknown");
      const agent = agents.find(
        (item) => String(item.key || "").trim() === normalized,
      );
      return String(agent?.name || "").trim() || normalized;
    },
    [agents],
  );

  const deleteSelected = (chatId: string) => {
    const normalizedChatId = String(chatId || "").trim();
    if (!normalizedChatId) return;
    const selectedItem = items.find((item) => item.chatId === normalizedChatId);
    Modal.confirm({
      title: t("archive.deleteConfirm.title"),
      content: `《${selectedItem?.chatName || normalizedChatId}》`,
      okText: t("archive.action.delete"),
      okButtonProps: { danger: true },
      cancelText: t("archive.action.cancel"),
      onOk: async () => {
        await deleteArchive({ chatId: normalizedChatId });
        removeArchiveItem(normalizedChatId);
      },
    });
  };

  const restoreSelected = (chatId: string, openAfterRestore = false) => {
    const normalizedChatId = String(chatId || "").trim();
    if (!normalizedChatId) return;
    const selectedItem = items.find((item) => item.chatId === normalizedChatId);
    Modal.confirm({
      title: t("archive.restoreConfirm.title"),
      content: selectedItem?.chatName || normalizedChatId,
      okText: openAfterRestore
        ? t("archive.action.restoreAndOpen")
        : t("archive.action.restore"),
      cancelText: t("archive.action.cancel"),
      onOk: async () => {
        const response = await restoreArchives({ chatIds: [normalizedChatId] });
        const result = response.data?.results?.[0];
        if (!result?.success)
          throw new Error(result?.error || t("archive.restore.failed"));
        const restored = normalizeRestoredChat(result.summary, selectedItem);
        if (restored.chatId)
          dispatch({
            type: "UPSERT_CHAT",
            chat: restored as Partial<Chat> & Pick<Chat, "chatId">,
          });
        window.dispatchEvent(new CustomEvent("agent:refresh-worker-data"));
        removeArchiveItem(normalizedChatId);
        setActionResult(t("archive.restore.result"));
        if (openAfterRestore && result.summary)
          options.onOpenRestoredChat?.(result.summary);
      },
    });
  };

  const restoreGroup = (agentKey: string) => {
    const targets = groupTargets(agentKey);
    if (targets.length === 0) return;
    const agentName = archiveAgentName(agentKey);
    Modal.confirm({
      title: t("archive.group.restoreConfirm.title"),
      content: t("archive.group.restoreConfirm.content", {
        agent: agentName,
        count: targets.length,
      }),
      okText: t("archive.group.restoreAll"),
      cancelText: t("archive.action.cancel"),
      onOk: async () => {
        const response = await restoreArchives({
          chatIds: targets.map((item) => item.chatId),
        });
        const results = response.data?.results || [];
        const restoredIds: string[] = [];
        results
          .filter((result) => result.success)
          .forEach((result) => {
            const fallback = targets.find(
              (item) => item.chatId === result.chatId,
            );
            const restored = normalizeRestoredChat(result.summary, fallback);
            if (!restored.chatId) return;
            restoredIds.push(restored.chatId);
            dispatch({
              type: "UPSERT_CHAT",
              chat: restored as Partial<Chat> & Pick<Chat, "chatId">,
            });
          });
        removeArchiveItems(restoredIds);
        if (restoredIds.length > 0)
          window.dispatchEvent(new CustomEvent("agent:refresh-worker-data"));
        const failed = results.length - restoredIds.length;
        setActionResult(
          failed > 0
            ? t("archive.group.restoreResultWithFailures", {
                success: restoredIds.length,
                failed,
              })
            : t("archive.group.restoreResult", {
                success: restoredIds.length,
              }),
        );
      },
    });
  };

  const deleteGroup = (agentKey: string) => {
    const targets = groupTargets(agentKey);
    if (targets.length === 0) return;
    const agentName = archiveAgentName(agentKey);
    Modal.confirm({
      title: t("archive.group.deleteConfirm.title"),
      content: t("archive.group.deleteConfirm.content", {
        agent: agentName,
        count: targets.length,
      }),
      okText: t("archive.group.deleteAll"),
      okButtonProps: { danger: true },
      cancelText: t("archive.action.cancel"),
      onOk: async () => {
        const settled = await Promise.allSettled(
          targets.map((item) => deleteArchive({ chatId: item.chatId })),
        );
        const deletedIds = targets
          .filter((_item, index) => {
            const result = settled[index];
            return (
              result.status === "fulfilled" &&
              result.value.data?.deleted !== false
            );
          })
          .map((item) => item.chatId);
        removeArchiveItems(deletedIds);
        const failed = targets.length - deletedIds.length;
        setActionResult(
          failed > 0
            ? t("archive.group.deleteResultWithFailures", {
                success: deletedIds.length,
                failed,
              })
            : t("archive.group.deleteResult", {
                success: deletedIds.length,
              }),
        );
      },
    });
  };

  const filteredItems = useMemo(
    () => filterArchives(items, { archivedRange, createdRange, lastRunRange }),
    [archivedRange, createdRange, items, lastRunRange],
  );

  const resetFilters = useCallback(() => {
    setAgentFilter("");
    setArchivedRange(null);
    setCreatedRange(null);
    setLastRunRange(null);
  }, []);

  const selectedItem = items.find((item) => item.chatId === selected);
  const conversation = useMemo(
    () => buildArchiveConversationData(detail),
    [detail],
  );
  return {
    agents,
    query,
    setQuery,
    agentFilter,
    setAgentFilter,
    archivedRange,
    setArchivedRange,
    createdRange,
    setCreatedRange,
    lastRunRange,
    setLastRunRange,
    resetFilters,
    items: filteredItems,
    totalCount: total,
    loadingList,
    selected,
    detail,
    loadingDetail,
    resultText: actionResult,
    selectedItem,
    conversation,
    usageSummary: formatArchiveUsageSummary(selectedItem),
    refresh,
    loadArchiveDetail,
    deleteSelected,
    restoreSelected,
    restoreGroup,
    deleteGroup,
  };
}
