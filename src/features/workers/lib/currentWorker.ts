import { agentDisplayName } from "@/shared/utils/agentDisplayName";
import type { Agent } from "@/features/agents/lib/agentState";
import type { AppState } from "@/app/state/AppContext";
import type { Chat } from "@/features/chats/lib/chatState";
import type { WorkerConversationRow, WorkerRow } from "@/features/workers/lib/workerState";
import { buildWorkerConversationRows } from '@/features/workers/lib/workerConversationFormatter';
import { toText } from '@/shared/utils/eventUtils';

function toDisplayName(primary: unknown, fallback: unknown): string {
  return toText(primary) || toText(fallback) || '--';
}

function findAgentByKey(agents: Agent[], agentKey: string): Agent | null {
  const normalized = toText(agentKey);
  return agents.find((agent) => toText(agent?.key) === normalized) || null;
}



function findChatById(chats: Chat[], chatId: string): Chat | null {
  const normalized = toText(chatId);
  return chats.find((chat) => toText(chat?.chatId) === normalized) || null;
}

function resolveWorkerKey(state: Pick<AppState, 'chatId' | 'chats' | 'chatAgentById' | 'workerSelectionKey'>): string {
  const chatId = toText(state.chatId);
  if (chatId) {
    const chat = findChatById(state.chats, chatId);



    const agentKey = toText(chat?.agentKey || chat?.firstAgentKey || state.chatAgentById.get(chatId));
    if (agentKey) return `agent:${agentKey}`;
  }
  return toText(state.workerSelectionKey);
}

function createFallbackWorkerRow(
  workerKey: string,
  agents: Agent[],

): WorkerRow | null {
  if (!workerKey) return null;



  if (workerKey.startsWith('agent:')) {
    const agentKey = workerKey.slice('agent:'.length);
    const agent = findAgentByKey(agents, agentKey);
    return {
      key: workerKey,
      type: 'agent',
      sourceId: agentKey,
      deviceName: agent?.deviceName,
      deviceId: agent?.deviceId,
      displayName: agentDisplayName(toDisplayName(agent?.name, agentKey), agent),
      role: toText(agent?.role) || '--',
      teamAgentLabels: [],
      latestChatId: '',
      latestRunId: '',
      latestUpdatedAt: 0,
      latestChatName: '',
      latestRunContent: '',
      hasHistory: false,
      latestRunSortValue: -1,
      searchText: '',
    };
  }

  return null;
}

export interface CurrentWorkerSummary {
  key: string;
  type: 'agent';
  sourceId: string;
  displayName: string;
  role: string;
  raw: Record<string, unknown> | null;
  row: WorkerRow;
  relatedChats: WorkerConversationRow[];
}

// Entries follow what the Platform resolved for the Agent, never its mode.
export function workerShowsTerminal(
  worker: CurrentWorkerSummary | null | undefined,
): boolean {
  if (worker?.type !== "agent") return false;
  const interaction = worker.raw?.interactionConfig as
    | { showTerminal?: boolean }
    | undefined;
  return interaction?.showTerminal === true;
}

export function supportsActiveRunContextCompact(
  worker: CurrentWorkerSummary | null | undefined,
): boolean {
  if (!worker || false) return true;
  const mode = toText(worker.raw?.mode).toUpperCase().replace(/-/g, "_");
  if (mode === "PROXY" || mode === "CHANNEL" || mode === "ACP_PROXY") {
    return false;
  }
  const definition = worker.raw?.definition as Record<string, unknown> | undefined;
  const runtimeConfig = (definition?.runtimeConfig || worker.raw?.runtimeConfig) as
    | Record<string, unknown>
    | undefined;
  return !toText(runtimeConfig?.acpBridgeId);
}

export function resolveCurrentWorkerSummary(
  state: Pick<
    AppState,
    | 'chatId'
    | 'chats'
    | 'chatAgentById'
    | 'workerSelectionKey'
    | 'workerIndexByKey'
    | 'workerRows'
    | 'workerRelatedChats'
    | 'agents'
    | 'currentAgent'
  >,
): CurrentWorkerSummary | null {
  const workerKey = resolveWorkerKey(state);
  if (!workerKey) return null;

  const row =
    state.workerIndexByKey.get(workerKey)
    || state.workerRows.find((candidate) => candidate.key === workerKey)
    || createFallbackWorkerRow(workerKey, state.currentAgent ? [...state.agents, state.currentAgent] : state.agents);
  if (!row) return null;

  const raw =
    (state.currentAgent?.key === row.sourceId ? state.currentAgent as Record<string, unknown> : null);
  const relatedChats =
    workerKey === toText(state.workerSelectionKey)
      ? state.workerRelatedChats
      : buildWorkerConversationRows({
          chats: state.chats,
          worker: row,
        });

  return {
    key: row.key,
    type: row.type,
    sourceId: row.sourceId,
    displayName: toText(raw?.name) ? agentDisplayName(toText(raw?.name), row) : row.displayName,
    role: toText(raw?.role || row.role) || '--',
    raw,
    row,
    relatedChats,
  };
}

export function buildWorkerSwitchRows(
  rows: WorkerRow[],
  scope: 'all' | 'agent',
  searchText: string,
): WorkerRow[] {
  const normalizedSearch = toText(searchText).toLowerCase();
  return rows.filter((row) => {
    if (scope !== 'all' && row.type !== scope) return false;
    if (!normalizedSearch) return true;
    return toText(row.searchText).includes(normalizedSearch);
  });
}
