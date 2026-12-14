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
const ARCHIVE_SEARCH_DEBOUNCE_MS = 180;
const ARCHIVE_REFRESH_DEBOUNCE_MS = 120;
const EMPTY_ARCHIVE_LIST: {
  items: ArchivedSummaryResponse[];
  total: number;
} = {
  items: [],
  total: 0,
};

async function deleteArchivedChat(chatId: string) {
  const { data } = await deleteArchive({ chatId });
  return data?.deleted === true ? chatId : null;
}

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
  const [list, setList] = useState(EMPTY_ARCHIVE_LIST);
  const { items, total } = list;
  const [loadingList, setLoadingList] = useState(false);
  const [internalSelectedChatId, setInternalSelectedChatId] = useState("");
  const [detailResult, setDetailResult] = useState<{
    chatId: string;
    data: ArchiveDetailResponse | null;
  } | null>(null);
  const [actionResult, setActionResult] = useState("");

  const selected = (options.selectedChatId ?? internalSelectedChatId).trim();
  const updateSelected = options.onSelectedChatIdChange ?? setInternalSelectedChatId;
  const detailChatId = options.active ? selected : "";
  const detailSettled = detailResult?.chatId === detailChatId;
  const detail = detailSettled ? detailResult.data : null;
  const currentWorker = state.workerIndexByKey.get(state.workerSelectionKey);
  const scopedAgentKey =
    currentWorker?.type === "agent" ? String(currentWorker.sourceId || "") : "";
  const archiveAgentKey = options.showAgentFilter
    ? agentFilter
    : scopedAgentKey;

  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const listTimer = useRef<number>();
  const listVersion = useRef(0);
  const search = query.trim();

  const scheduleList = useCallback((delay: number, onLoaded?: (rows: ArchivedSummaryResponse[]) => void) => {
    if (!options.active) return;
    window.clearTimeout(listTimer.current);
    // Invalidate in-flight pages as soon as a new read is scheduled, before debounce.
    const version = ++listVersion.current;
    const load = async () => {
      setLoadingList(true);
      const params = { agentKey: archiveAgentKey || undefined, limit: ARCHIVE_PAGE_SIZE };
      let rows: ArchivedSummaryResponse[] = [];
      let count: number | undefined;
      try {
        if (search) {
          const { data } = await searchArchives({ ...params, query: search });
          if (version !== listVersion.current) return;
          rows = (data?.results || []).map(asArchiveSummary);
          count = data?.count;
        } else {
          while (true) {
            const { data } = await getArchives({ ...params, offset: rows.length });
            if (version !== listVersion.current) return;
            const page = data?.items || [];
            rows.push(...page);
            if (!page.length || rows.length >= (data?.total || 0)) break;
          }
        }
        setList({ items: rows, total: count || rows.length });
        onLoaded?.(rows);
      } catch (error) {
        if (version !== listVersion.current) return;
        dispatch({ type: "APPEND_DEBUG", line: `[archive list error] ${(error as Error).message}` });
        setList(EMPTY_ARCHIVE_LIST);
      } finally {
        if (version === listVersion.current) setLoadingList(false);
      }
    };
    if (delay) listTimer.current = window.setTimeout(load, delay);
    else void load();
  }, [archiveAgentKey, dispatch, options.active, search]);

  useEffect(() => {
    setList(EMPTY_ARCHIVE_LIST);
    setLoadingList(options.active);
    scheduleList(ARCHIVE_SEARCH_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(listTimer.current);
      listVersion.current++;
    };
  }, [options.active, scheduleList]);

  useEffect(() => {
    if (detailSettled) return;
    setDetailResult(null);
    if (!detailChatId) return;
    let disposed = false;
    // Let StrictMode clean up its first mount before starting the request.
    void Promise.resolve().then(async () => {
      if (disposed) return;
      let data: ArchiveDetailResponse | null = null;
      try {
        const response = await getArchive(detailChatId, false);
        if (response.data?.chatId === detailChatId) data = response.data;
      } catch (error) {
        if (disposed) return;
        dispatch({
          type: "APPEND_DEBUG",
          line: `[archive detail error] ${(error as Error).message}`,
        });
      }
      if (!disposed) setDetailResult({ chatId: detailChatId, data });
    });
    return () => { disposed = true; };
  }, [detailChatId, detailSettled, dispatch]);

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

  // Only a successful refresh for the same selection can clear the detail pane.
  const reloadFromPush = () => scheduleList(ARCHIVE_REFRESH_DEBOUNCE_MS, (rows) => {
    if (selected && selectedRef.current === selected && !rows.some((row) => row.chatId === selected)) {
      updateSelected("");
    }
  });
  usePushSignal("chat.archived", reloadFromPush, options.active);
  usePushSignal("archive.restored", reloadFromPush, options.active);
  usePushSignal("archive.deleted", reloadFromPush, options.active);
  useReconnectSignal(reloadFromPush, options.active);

  const removeArchiveItems = (chatIds: string[]) => {
    if (!chatIds.length) return;
    const removed = new Set(chatIds);
    setList((current) => {
      const nextItems = current.items.filter((item) => !removed.has(item.chatId));
      const removedCount = current.items.length - nextItems.length;
      if (!removedCount) return current;
      return {
        items: nextItems,
        total: Math.max(0, current.total - removedCount),
      };
    });
    if (selectedRef.current && removed.has(selectedRef.current)) updateSelected("");
  };

  const filteredItems = useMemo(
    () => filterArchives(items, { archivedRange, createdRange, lastRunRange }),
    [archivedRange, createdRange, items, lastRunRange],
  );

  const groupTargets = (agentKey: string) => {
    const normalized = String(agentKey || "").trim();
    return filteredItems.filter((item) => archiveAgentKeyOf(item) === normalized);
  };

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
        const deletedId = await deleteArchivedChat(normalizedChatId);
        if (deletedId) removeArchiveItems([deletedId]);
        setActionResult(deletedId ? "" : t("archive.delete.failed"));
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
        removeArchiveItems([normalizedChatId]);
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
        const settled = await Promise.allSettled(targets.map(({ chatId }) => deleteArchivedChat(chatId)));
        const deletedIds = settled.flatMap((result) =>
          result.status === "fulfilled" && result.value ? [result.value] : [],
        );
        removeArchiveItems(deletedIds);
        const success = deletedIds.length;
        const failed = targets.length - success;
        setActionResult(
          failed
            ? t("archive.group.deleteResultWithFailures", { success, failed })
            : t("archive.group.deleteResult", { success }),
        );
      },
    });
  };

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
    loadingDetail: Boolean(detailChatId && !detailSettled),
    resultText: actionResult,
    selectedItem,
    conversation,
    usageSummary: formatArchiveUsageSummary(selectedItem),
    refresh: () => scheduleList(0),
    selectChat(chatId: string) {
      if (chatId !== selected) updateSelected(chatId);
      else if (detailSettled && !detail) setDetailResult(null);
    },
    deleteSelected,
    restoreSelected,
    restoreGroup,
    deleteGroup,
  };
}
