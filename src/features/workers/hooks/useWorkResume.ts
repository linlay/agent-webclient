import { useEffect, useRef } from "react";
import { useAppState } from "@/app/state/AppContext";
import { useGroupWorkspace } from "@/features/chats/components/GroupChatContext";
import { supportsPrimaryChat } from "@/features/chats/lib/primaryChatIntent";
import { resolveStorageIdentity } from "@/shared/data/auth/storageIdentity";
import { getClientStorage } from "@/shared/utils/clientStorage";

const key = "agent-webclient:work-resume:v1";

type ResumeTarget = { identity: string } & (
  | { kind: "bot"; agentKey: string }
  | { kind: "group"; user: string; roomId: string }
);

// Only a navigation hint is kept in this tab. Resolve it against the current
// directory after reload. Never treat a saved ID as permission to open a chat.
function readTarget(): ResumeTarget | null {
  try {
    const saved = getClientStorage("session").getItem(key);
    return saved ? JSON.parse(saved) : null;
  } catch { return null; }
}

export function useWorkResume(targetChatId?: string) {
  const state = useAppState();
  const groups = useGroupWorkspace();
  const pending = useRef<ResumeTarget | null | undefined>(undefined);
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    if (pending.current === undefined) {
      pending.current = targetChatId || query.has("chatId") || query.has("agentKey") ? null : readTarget();
      try { getClientStorage("session").removeItem(key); } catch { /* Storage is optional. */ }
    }
    // Deliberate navigation always wins over a late directory response.
    const cancel = () => { pending.current = null; };
    const events = ["agent:load-chat", "agent:start-new-conversation", "agent:select-worker"];
    events.forEach(event => window.addEventListener(event, cancel));
    return () => events.forEach(event => window.removeEventListener(event, cancel));
  }, [targetChatId]);

  useEffect(() => {
    const target = pending.current;
    if (!target) return;
    if (targetChatId || state.chatId || groups?.current) {
      pending.current = null;
      return;
    }
    if (target.identity !== resolveStorageIdentity(state.accessToken)) return;
    if (target.kind === "group") {
      if (!groups?.user) return;
      if (groups.user !== target.user) {
        pending.current = null;
        return;
      }
      if (!groups.rooms.some(room => room.chatId === target.roomId)) return;
      pending.current = null;
      groups.select(target.roomId);
    } else if (target.kind === "bot" && state.primaryNavigation && state.agents.length) {
      pending.current = null;
      const agent = state.agents.find(a => a.key === target.agentKey && supportsPrimaryChat(a.mode));
      const chatId = agent?.primaryChat?.chatId;
      if (chatId) window.dispatchEvent(new CustomEvent("agent:load-chat", { detail: { chatId } }));
    }
  }, [state.chatId, state.agents, state.primaryNavigation, state.accessToken, state.wsStatus, groups, targetChatId]);

  const { agents, accessToken, chatId } = state;
  useEffect(() => {
    const save = () => {
      const identity = resolveStorageIdentity(accessToken);
      const bot = agents.find(a => supportsPrimaryChat(a.mode) && chatId && a.primaryChat?.chatId === chatId);
      const target: ResumeTarget | null = groups?.current && groups.user
        ? { identity, kind: "group", user: groups.user, roomId: groups.current.chatId }
        : !groups?.current && bot ? { identity, kind: "bot", agentKey: bot.key } : null;
      try {
        if (target) getClientStorage("session").setItem(key, JSON.stringify(target));
        else getClientStorage("session").removeItem(key);
      } catch { /* Storage is optional. */ }
    };
    window.addEventListener("pagehide", save);
    return () => window.removeEventListener("pagehide", save);
  }, [groups?.current, groups?.user, agents, accessToken, chatId]);
}
