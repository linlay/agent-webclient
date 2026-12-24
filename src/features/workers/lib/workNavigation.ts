import type { GroupRoom } from "@/shared/data/api/requests/groupChats";
import type { Agent } from "@/features/agents/lib/agentState";
import type { Chat } from "@/features/chats/lib/chatState";
import { selectPrimaryNavigation } from "./primaryNavigation";

export type WorkEntry = { id: string; updatedAt: number } & (
  | { kind: "bot"; agent: Agent; chat?: Chat }
  | { kind: "group"; room: GroupRoom }
);

// A public conversation ID must never be looked up in the personal chat index.
// Pinning follows the Bot identity even if the primary is not created yet.
export function workEntries(agents: Agent[], chats: Chat[], user?: string | null, rooms: GroupRoom[] = []): WorkEntry[] {
  const entries: WorkEntry[] = selectPrimaryNavigation(agents, chats).map(({ agent, chat }) => ({
    kind: "bot", id: "bot:" + agent.key, agent, chat, updatedAt: chat?.updatedAt ?? 0,
  }));
  if (user) {
    for (const room of rooms) {
      entries.push({ kind: "group", id: "group:" + JSON.stringify([user, room.chatId]), room, updatedAt: room.updatedAt ?? 0 });
    }
  }
  return entries.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function workTime(time: number, locale: string) {
  if (!time || !Number.isFinite(time)) return "";
  const date = new Date(time);
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hour12: false })
    : date.toLocaleDateString(locale, { month: "numeric", day: "numeric" });
}
