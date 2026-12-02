import type { AgentSummary } from "@/features/agents/lib/agentState";
import { getChats } from "@/shared/data";
import type { Chat } from "@/features/chats/lib/chatState";

export async function readGeneralChatPreview(limit: number, agentKeys: string[] | undefined, reuseDirectory: boolean, directory: readonly AgentSummary[]): Promise<Chat[]> {
  if (agentKeys?.length === 0) return [];
  const filters = { hasWorkspace: false, pinned: false, ...(agentKeys && { agentKeys }) };
  const read = async (size: number) => {
    const options = { ...filters, limit: size };
    const response = reuseDirectory ? await getChats(options, { reuseAgentDirectory: true }) : await getChats(options);
    return Array.isArray(response.data) ? response.data as Chat[] : [];
  };
  const first = await read(limit);
  if (!agentKeys) return first;

  // Older peers ignore agentKeys. Only widen a full page when excluded owners displaced visible chats.
  const allowed = new Set(agentKeys);
  const visible = (rows: Chat[]) => rows.filter(chat => allowed.has(chat.agentKey || chat.firstAgentKey || ""));
  const page = visible(first);
  if (first.length < limit || page.length === limit) return page;
  const largerLimit = limit * 4;
  const larger = await read(largerLimit);
  const matches = visible(larger);
  if (larger.length < largerLimit || matches.length >= limit) return matches.slice(0, limit);

  // Bound legacy response size even when a BOT owns most of the history.
  const remaining = new Set(agentKeys);
  const byId = new Map<string, Chat>();
  if (reuseDirectory) {
    for (const agent of directory) {
      const sample = agent.chats ?? [];
      if (!remaining.has(agent.key) || agent.deviceId || agent.key.startsWith("~") || agent.stats?.totalCount !== sample.length) continue;
      remaining.delete(agent.key);
      for (const chat of sample) {
        if (chat.chatId && !chat.pinned) byId.set(chat.chatId, { ...chat, agentKey: chat.agentKey || agent.key });
      }
    }
  }
  const lists = await Promise.all(Array.from(remaining, agentKey => getChats({ agentKey, pinned: false, limit })));
  for (const chat of [...matches, ...lists.flatMap(list => Array.isArray(list.data) ? list.data as Chat[] : [])]) {
    byId.set(chat.chatId, chat);
  }
  return [...byId.values()].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || a.chatId.localeCompare(b.chatId)).slice(0, limit);
}
