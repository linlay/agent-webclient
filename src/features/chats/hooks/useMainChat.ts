import { useAppState } from "@/app/state/AppContext";
import { supportsPrimaryChat } from "../lib/primaryChatIntent";
import { useGroupChat, type ActiveGroup } from "./useGroupChat";

// Work is a presentation mode, not a third transport or a new Chat owner.
export type WorkChat =
  | { kind: "bot"; agentKey: string; group?: undefined }
  | { kind: "group"; group: ActiveGroup };

export type MainChat =
  | { mode: "chat"; group?: undefined }
  | ({ mode: "work" } & WorkChat);

export function useMainChat(workerAgentKey?: string): MainChat {
  const state = useAppState();
  const group = useGroupChat();
  if (group) return { mode: "work", kind: "group", group };

  // The directory can identify a BOT before its first send or while detail
  // is loading. Only use a detail that belongs to the selected Agent.
  const key = (!state.chatId && state.pendingNewChatAgentKey) || workerAgentKey;
  const agent = state.currentAgent?.key === key ? state.currentAgent : state.agents.find(item => item.key === key);
  if (agent && supportsPrimaryChat(agent.mode)) return { mode: "work", kind: "bot", agentKey: agent.key };
  return { mode: "chat" };
}
