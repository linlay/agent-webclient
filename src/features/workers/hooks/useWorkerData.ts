import { isEventDetailLevel } from "@/shared/data/eventDetailLevel";
import { useCallback, useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { useAppContext } from '@/app/state/AppContext';
import { readChatPinningSnapshot } from '@/features/chats/lib/chatPinningData';
import type { ChatPinningSnapshot } from '@/features/chats/lib/chatPinning';
import { getAgent, getAgents, getChats, setAccessToken, invalidateChatNavigationCache } from '@/shared/data';
import type { Agent } from "@/features/agents/lib/agentState";
import type { Chat } from "@/features/chats/lib/chatState";
import { hasAgentProjectWorkspace } from '@/features/agents/lib/agentState';
import type { WorkerListItem, WorkerRow } from "@/features/workers/lib/workerState";
import { isAppMode } from '@/shared/utils/routing';
import {
  refreshWorkerDataFromAgentsWithChats,
  splitWorkerListItems,
  type WorkerDataSnapshot,
  type WorkerRefreshOverrides,
} from '@/features/workers/lib/workerDataCoordinator';
import { buildWorkerRows } from '@/features/workers/lib/workerListFormatter';
import { buildSelectedWorkerConversationRows } from '@/features/workers/lib/workerConversationFormatter';
import {
  mergeFetchedChats,
} from '@/features/chats/lib/chatSummary';
import { readSidebarAgents } from '@/features/workers/lib/sidebarAgentData';
import { readStoredGeneralAgentKey } from '@/shared/utils/generalAgentPreference';

const INITIAL_AGENT_CHAT_LIMIT = 5;
type AgentListRequestOptions = {
  includeChats?: number;
  chatsPinned?: boolean;
  scope: 'nav' | 'copilot';
};

function isCopilotPath(pathname: string): boolean {
  return pathname === '/copilot' || pathname.startsWith('/copilot/');
}

export function resolveAgentListScope(pathname: string): 'nav' | 'copilot' {
  return isCopilotPath(pathname) ? 'copilot' : 'nav';
}

export function buildAgentListRequestOptions(
  pathname: string,
  includeChats?: number,
): AgentListRequestOptions {
  const scope = resolveAgentListScope(pathname);
  return {
    includeChats: scope === 'copilot' ? undefined : includeChats,
    scope,
  };
}

export function buildAgentListFallbackRequestOptions(
  options: AgentListRequestOptions,
): AgentListRequestOptions | null {
  if (options.scope !== 'copilot') {
    return null;
  }
  return { ...options, scope: 'nav' };
}

export function shouldFallbackMixedWorkerList(
  items: WorkerListItem[],
  options: AgentListRequestOptions,
): boolean {
  return splitWorkerListItems(items).agents.length === 0
    && buildAgentListFallbackRequestOptions(options) !== null;
}

function currentPathname(): string {
  return typeof window === 'undefined' ? '' : window.location.pathname;
}

export function shouldStartInitialWorkerRefresh(input: {
  enabled?: boolean;
  hasStarted: boolean;
  appMode: boolean;
  hasAccessToken: boolean;
}): boolean {
  if (input.enabled === false) {
    return false;
  }

  if (input.hasStarted) {
    return false;
  }

  if (input.appMode && !input.hasAccessToken) {
    return false;
  }

  return true;
}

export function useWorkerData(input: {
  loadChat: (chatId: string, options?: { focusComposerOnComplete?: boolean; forceReload?: boolean }) => Promise<void>;
  selectWorkerConversation: (workerKey: string, options?: {
    focusComposerOnComplete?: boolean;
    preferNewChat?: boolean;
  }) => Promise<void>;
  initialRefreshEnabled?: boolean;
}) {
  const {
    loadChat,
    selectWorkerConversation,
    initialRefreshEnabled = true,
  } = input;
  const { state, dispatch, stateRef } = useAppContext();
  const initialRefreshStartedRef = useRef(false);
  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const refreshAgainRef = useRef(false);
  const appMode = isAppMode();

  const extractAgentWorkerKey = useCallback((detail: { workerKey?: unknown; agentKey?: unknown }): string => {
    const explicitAgentKey = String(detail.agentKey || '').trim();
    if (explicitAgentKey) {
      return `agent:${explicitAgentKey}`;
    }
    const workerKey = String(detail.workerKey || '').trim();
    return workerKey.startsWith('agent:') ? workerKey : '';
  }, []);

  const ensureWorkerSelection = useCallback((rows: WorkerRow[], preferredWorkerKey = ''): string => {
    const preferred = String(preferredWorkerKey || '').trim();
    const currentDetailKey = stateRef.current.currentAgent ? `agent:${stateRef.current.currentAgent.key}` : '';
    if (preferred && (rows.some((row) => row.key === preferred) || preferred === currentDetailKey)) {
      return preferred;
    }
    const current = String(stateRef.current.workerSelectionKey || '').trim();
    if (current && (rows.some((row) => row.key === current) || current === currentDetailKey)) {
      return current;
    }
    if (!isCopilotPath(currentPathname())) {
      const savedKey = readStoredGeneralAgentKey();
      const savedGeneral = rows.find(row => row.key === savedKey && !row.workspaceDir?.trim());
      if (savedGeneral) return savedGeneral.key;
    }
    return '';
  }, [stateRef]);

  const rebuildWorkerRowsFromState = useCallback((overrides: WorkerRefreshOverrides = {}) => {
    const current = stateRef.current;
    const agents = overrides.agents ?? current.agents;
    const chats = overrides.chats ?? current.chats;
    const rows = buildWorkerRows({
      agents,
      chats,
      workerOrderKeys: overrides.workerOrderKeys ?? current.workerOrderKeys,
      workerPriorityKey: overrides.workerPriorityKey ?? current.workerPriorityKey,
    });
    const workerSelectionKey = ensureWorkerSelection(rows, overrides.workerSelectionKey ?? current.workerSelectionKey);
    if (workerSelectionKey !== current.workerSelectionKey) {
      dispatch({ type: 'SET_WORKER_SELECTION_KEY', workerKey: workerSelectionKey });
    }
    dispatch({ type: 'SET_WORKER_ROWS', rows });

    const workerIndexByKey = new Map(rows.map((row) => [row.key, row] as const));
    const workerChats = buildSelectedWorkerConversationRows({
      chats,
      workerSelectionKey,
      workerIndexByKey,
    });
    dispatch({ type: 'SET_WORKER_RELATED_CHATS', chats: workerChats });
  }, [dispatch, ensureWorkerSelection, stateRef]);

  const getWorkerDataSnapshot = useCallback((): WorkerDataSnapshot => ({
    agents: stateRef.current.agents,
    chats: stateRef.current.chats,
    workerOrderKeys: stateRef.current.workerOrderKeys,
    workerSelectionKey: stateRef.current.workerSelectionKey,
    workerPriorityKey: stateRef.current.workerPriorityKey,
  }), [stateRef]);

  const runWithSidebarLoading = useCallback(async <T,>(task: () => Promise<T>): Promise<T> => {
    dispatch({ type: 'START_SIDEBAR_REQUEST' });
    try {
      return await task();
    } finally {
      dispatch({ type: 'FINISH_SIDEBAR_REQUEST' });
    }
  }, [dispatch]);

  const fetchAgentsWithScopeFallback = useCallback(async (options: AgentListRequestOptions): Promise<WorkerListItem[]> => {
    if (options.scope === 'nav') return readSidebarAgents(options);
    const search = new URLSearchParams(window.location.search);
    if (search.get('wsSource') === 'desktop-copilot' && search.get('webWorkspace') === 'website') {
      // This controls only the picker. A Website grants page access to a Run in Desktop.
      const [copilot, navigation] = await Promise.allSettled([
        getAgents(options),
        getAgents({ ...options, scope: 'nav', hasWorkspace: false }),
      ]);
      if (copilot.status === 'rejected' && navigation.status === 'rejected') throw copilot.reason;
      const dedicated: WorkerListItem[] = copilot.status === 'fulfilled' && Array.isArray(copilot.value.data) ? copilot.value.data : [];
      const ordinary: WorkerListItem[] = navigation.status === 'fulfilled' && Array.isArray(navigation.value.data) ? navigation.value.data : [];
      const keys = new Set(dedicated.map(agent => agent.key));
      return [...dedicated, ...ordinary.filter(agent =>
        !keys.has(agent.key) && !hasAgentProjectWorkspace(agent) && agent.mode?.trim().toUpperCase() !== 'BOT',
      )];
    }
    const response = await getAgents(options);
    const items = Array.isArray(response.data) ? (response.data as WorkerListItem[]) : [];
    const fallbackOptions = shouldFallbackMixedWorkerList(items, options)
      ? buildAgentListFallbackRequestOptions(options)
      : null;
    if (!fallbackOptions) {
      return items;
    }
    return readSidebarAgents(fallbackOptions);
  }, []);

  const loadAgents = useCallback(async () => {
    await runWithSidebarLoading(async () => {
      try {
        const workers = splitWorkerListItems(
          await fetchAgentsWithScopeFallback(buildAgentListRequestOptions(currentPathname())),
        );
        dispatch({ type: 'SET_AGENTS', agents: workers.agents });
        dispatch({ type: 'SET_WORKER_ORDER_KEYS', workerOrderKeys: workers.workerOrderKeys });
        rebuildWorkerRowsFromState({
          agents: workers.agents,
          workerOrderKeys: workers.workerOrderKeys,
        });
      } catch (error) {
        dispatch({ type: 'APPEND_DEBUG', line: `[loadAgents error] ${(error as Error).message}` });
      }
    });
  }, [dispatch, fetchAgentsWithScopeFallback, rebuildWorkerRowsFromState, runWithSidebarLoading, stateRef]);

  const loadChats = useCallback(async () => {
    await runWithSidebarLoading(async () => {
      try {
        const response = await getChats();
        const chats = mergeFetchedChats(stateRef.current.chats, (response.data as Chat[]) || []);
        dispatch({ type: 'SET_CHATS', chats });
        rebuildWorkerRowsFromState({ chats });
      } catch (error) {
        dispatch({ type: 'APPEND_DEBUG', line: `[loadChats error] ${(error as Error).message}` });
      }
    });
  }, [dispatch, rebuildWorkerRowsFromState, runWithSidebarLoading, stateRef]);

  const performWorkerRefresh = useCallback(async () => {
    await runWithSidebarLoading(async () => {
      const baseChats = stateRef.current.chats;
      let pins: ChatPinningSnapshot | undefined;
      try {
        pins = await readChatPinningSnapshot();
      } catch (error) {
        dispatch({ type: 'APPEND_DEBUG', line: `[load chat pins error] ${String(error)}` });
      }
      await refreshWorkerDataFromAgentsWithChats({
        fetchAgents: () => fetchAgentsWithScopeFallback({
          ...buildAgentListRequestOptions(currentPathname(), INITIAL_AGENT_CHAT_LIMIT),
          chatsPinned: false,
        }),
        getSnapshot: getWorkerDataSnapshot,
        applyAgents: (agents) => dispatch({ type: 'SET_AGENTS', agents }),
        applyWorkerOrderKeys: (workerOrderKeys) => dispatch({ type: 'SET_WORKER_ORDER_KEYS', workerOrderKeys }),
        applyChats: (chats) => dispatch({ type: 'SET_CHATS', chats }),
        rebuildWorkerRows: rebuildWorkerRowsFromState,
        appendDebug: (line) => dispatch({ type: 'APPEND_DEBUG', line }),
      });
      if (pins && !refreshAgainRef.current && !stateRef.current.chatPinningPending) {
        dispatch({ type: 'SET_CHAT_PINNING', ...pins, baseChats });
      }
    });
  }, [dispatch, fetchAgentsWithScopeFallback, getWorkerDataSnapshot, rebuildWorkerRowsFromState, runWithSidebarLoading, stateRef]);

  const refreshWorkerData = useCallback((): Promise<void> => {
    if (refreshInFlightRef.current) {
      refreshAgainRef.current = true;
      return refreshInFlightRef.current;
    }
    const refresh = async () => {
      do {
        refreshAgainRef.current = false;
        await performWorkerRefresh();
      } while (refreshAgainRef.current);
    };
    refreshInFlightRef.current = refresh().finally(() => {
      refreshInFlightRef.current = null;
    });
    return refreshInFlightRef.current;
  }, [performWorkerRefresh]);

  const ensureAgentLoadedForWorkerSelection = useCallback(async (
    detail: { workerKey?: unknown; agentKey?: unknown },
  ): Promise<string> => {
    const agentWorkerKey = extractAgentWorkerKey(detail);
    if (!agentWorkerKey) {
      return String(detail.workerKey || '').trim();
    }

    const requestedAgentKey = agentWorkerKey.slice('agent:'.length).trim();
    if (!requestedAgentKey) {
      return String(detail.workerKey || '').trim();
    }

    try {
      const response = await getAgent(requestedAgentKey);
      const payload = (response.data || {}) as unknown as Partial<Agent>;
      const resolvedAgentKey = String(payload.key || requestedAgentKey).trim() || requestedAgentKey;
      flushSync(() => {
        dispatch({ type: 'SET_CURRENT_AGENT', agent: { ...payload, key: resolvedAgentKey, name: payload.name || resolvedAgentKey } as Agent });
        rebuildWorkerRowsFromState({
          workerPriorityKey: `agent:${resolvedAgentKey}`,
          workerSelectionKey: `agent:${resolvedAgentKey}`,
        });
      });

      return `agent:${resolvedAgentKey}`;
    } catch (error) {
      dispatch({
        type: 'APPEND_DEBUG',
        line: `[loadAgent error] ${(error as Error).message}`,
      });
      return agentWorkerKey;
    }
  }, [dispatch, extractAgentWorkerKey, rebuildWorkerRowsFromState, stateRef]);

  useEffect(() => {
    setAccessToken(state.accessToken);
  }, [state.accessToken]);

  useEffect(() => {
    if (!shouldStartInitialWorkerRefresh({
      enabled: initialRefreshEnabled,
      hasStarted: initialRefreshStartedRef.current,
      appMode,
      hasAccessToken: Boolean(String(state.accessToken || '').trim()),
    })) {
      return;
    }

    initialRefreshStartedRef.current = true;
    setAccessToken(stateRef.current.accessToken);
    refreshWorkerData().catch(() => undefined);
  }, [appMode, initialRefreshEnabled, refreshWorkerData, state.accessToken, stateRef]);

  useEffect(() => {
    const handler = (e: Event) => {
      const chatId = (e as CustomEvent).detail?.chatId;
      const focusComposerOnComplete = Boolean((e as CustomEvent).detail?.focusComposerOnComplete);
      const forceReload = (e as CustomEvent).detail?.forceReload === true;
      const detail = (e as CustomEvent).detail?.detail;
      const level = isEventDetailLevel(detail) ? detail : undefined;
      if (chatId) loadChat(chatId, { focusComposerOnComplete, ...(forceReload ? { forceReload } : {}), ...(level ? { detail: level } : {}) }).catch(() => undefined);
    };
    window.addEventListener('agent:load-chat', handler);
    return () => window.removeEventListener('agent:load-chat', handler);
  }, [loadChat]);

  useEffect(() => {
    const handler = () => {
      loadAgents().catch(() => undefined);
    };
    window.addEventListener('agent:refresh-agents', handler);
    return () => window.removeEventListener('agent:refresh-agents', handler);
  }, [loadAgents]);

  useEffect(() => {
    const handler = () => {
      loadChats().catch(() => undefined);
    };
    window.addEventListener('agent:refresh-chats', handler);
    return () => window.removeEventListener('agent:refresh-chats', handler);
  }, [loadChats]);

  useEffect(() => {
    const handler = () => {
      invalidateChatNavigationCache();
      refreshWorkerData().catch(() => undefined);
    };
    window.addEventListener('agent:refresh-worker-data', handler);
    return () => window.removeEventListener('agent:refresh-worker-data', handler);
  }, [refreshWorkerData]);

  useEffect(() => {
    rebuildWorkerRowsFromState({
      workerPriorityKey: state.workerPriorityKey,
    });
  }, [rebuildWorkerRowsFromState, state.workerPriorityKey]);

  useEffect(() => {
    rebuildWorkerRowsFromState({
      chats: state.chats,
    });
    if (stateRef.current.temporaryPinnedAgentKey) {
      dispatch({ type: 'SET_TEMPORARY_PINNED_AGENT_KEY', agentKey: '' });
    }
  }, [dispatch, rebuildWorkerRowsFromState, state.chats]);

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = ((e as CustomEvent).detail || {}) as {
        workerKey?: string;
        agentKey?: string;
        focusComposerOnComplete?: boolean;
        preferNewChat?: boolean;
      };
      const focusComposerOnComplete = Boolean(detail.focusComposerOnComplete);
      const preferNewChat = Boolean(detail.preferNewChat);
      const requestedWorkerKey = String(detail.workerKey || '').trim();
      const fallbackWorkerKey = extractAgentWorkerKey(detail);
      const nextWorkerKey = requestedWorkerKey || fallbackWorkerKey;
      if (!nextWorkerKey) return;

      ensureAgentLoadedForWorkerSelection(detail)
        .then((resolvedWorkerKey) => (
          selectWorkerConversation(resolvedWorkerKey || nextWorkerKey, {
            focusComposerOnComplete,
            preferNewChat,
          })
        ))
        .catch(() => undefined);
    };
    window.addEventListener('agent:select-worker', handler);
    return () => window.removeEventListener('agent:select-worker', handler);
  }, [ensureAgentLoadedForWorkerSelection, extractAgentWorkerKey, selectWorkerConversation]);

  return {
    loadAgents,
    loadChats,
    refreshWorkerData,
  };
}
