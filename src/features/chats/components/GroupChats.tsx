import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { isGatewayBackendMode } from "@/shared/config/backendMode";
import { getGatewaySession } from "@/shared/data/auth/gatewaySession";
import { groupChats, type GroupRoom } from "@/shared/data/api/requests/groupChats";
import { usePushSignal, useReconnectSignal } from "@/features/transport/hooks/useRefreshSignals";
import { useI18n } from "@/shared/i18n";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { GroupChatContext, useGroupWorkspace, type GroupDraft } from "./GroupChatContext";
import styles from "./GroupChats.module.css";

const changed = "agent:group-changed";

// Keep a single refresh in flight. A push during a fetch requests one more
// pass. Focus and periodic reads cover missed notifications after reconnect.
export function useGroupRefresh(load: (active: () => boolean) => Promise<void>, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    let disposed = false,
      running = false,
      pending = false;
    const refresh = async () => {
      if (disposed || document.hidden) return;
      if (running) {
        pending = true;
        return;
      }
      running = true;
      try {
        do {
          pending = false;
          await load(() => !disposed);
        } while (!disposed && pending);
      } finally {
        running = false;
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, 30000);
    for (const event of [changed, "online", "focus"]) window.addEventListener(event, refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      for (const event of [changed, "online", "focus"]) window.removeEventListener(event, refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load, enabled]);
}

export function refreshGroups() {
  window.dispatchEvent(new CustomEvent(changed));
}

// A Platform's local login can have a different subject from its Link.
// Use only the account confirmed by the active Link for the group UI.
function usePlatformIdentity(enabled: boolean) {
  const [user, setUser] = useState<string | null>(null);
  const version = useRef(0);
  const refresh = useCallback(async () => {
    const current = ++version.current;
    try {
      const { data } = await groupChats.session();
      if (current !== version.current) return;
      setUser(data.userId || "");
    } catch (error) {
      // Older Platforms do not advertise group support.
      if (current === version.current) setUser((error as { status?: number })?.status === 404 ? null : "");
    }
  }, []);
  useEffect(() => {
    if (!enabled) return;
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      version.current++;
      window.removeEventListener("focus", refresh);
    };
  }, [enabled, refresh]);
  usePushSignal("group.session", refresh, enabled);
  useReconnectSignal(refresh, enabled);
  return [user, refresh] as const;
}

// The selection belongs to the shell, so collapsing the sidebar never unmounts a group.
export function GroupChatProvider({ children, targetChatId, targetRoom }: {
  children: ReactNode;
  targetChatId?: string;
  targetRoom?: { userId: string; roomId: string };
}) {
  const gateway = isGatewayBackendMode();
  const session = gateway ? getGatewaySession() : undefined;
  const [local, refreshIdentity] = usePlatformIdentity(!gateway);
  const user = gateway ? (session?.features?.groupChats ? session.user?.subject ?? null : null) : local;
  const [rooms, setRooms] = useState<GroupRoom[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [selected, select] = useState("");
  const [account, setAccount] = useState(user);
  const [drafts, setDrafts] = useState(() => new Map<string, GroupDraft>());
  // Do not remount the personal chat tree when a Link signs in or changes identity.
  if (user && user !== account) {
    setAccount(user);
    setRooms([]);
    setLoaded(false);
    select("");
    setDrafts(new Map());
    setFailed(false);
  }
  const close = useCallback((id?: string) => select(current => id && id !== current ? current : ""), []);
  useEffect(() => { if (targetChatId) close(); }, [close, targetChatId]);
  const load = useCallback(async (active: () => boolean) => {
    try {
      const { data } = await groupChats.list();
      if (!active()) return;
      const visible = new Set(data.map(room => room.chatId));
      for (const id of drafts.keys()) if (!visible.has(id)) drafts.delete(id);
      setRooms(data);
      setLoaded(true);
      setFailed(false);
    } catch {
      if (active()) setFailed(true);
    }
  }, [user, drafts]);
  useGroupRefresh(load, Boolean(user));
  useReconnectSignal(refreshGroups, Boolean(user));
  useEffect(() => {
    const events = ["agent:load-chat", "agent:start-new-conversation", "agent:select-worker"];
    const leaveGroup = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (event.type === "agent:load-chat" &&
        (detail?.backgroundRefresh || (detail?.forceReload && detail.focusComposerOnComplete === false))) return;
      close();
    };
    events.forEach(name => window.addEventListener(name, leaveGroup));
    return () => events.forEach(name => window.removeEventListener(name, leaveGroup));
  }, [close]);

  // A Desktop route is only a selection hint. Membership comes from this Link account.
  const current = targetRoom
    ? user && user === targetRoom.userId ? rooms.find(r => r.chatId === targetRoom.roomId) : undefined
    : rooms.find(r => r.chatId === selected);
  return (
    <GroupChatContext.Provider value={{ user, refreshIdentity, rooms, failed, loaded, current, select, close, drafts }}>
      {children}
    </GroupChatContext.Provider>
  );
}

export function GroupConnectionNotice() {
  const groups = useGroupWorkspace();
  const { t } = useI18n();
  const [showHelp, setShowHelp] = useState(false);
  if (!groups || groups.user === null) return null;
  if (!groups.user) return <>
    <button type="button" className={styles.launch} aria-expanded={showHelp}
      onClick={() => { setShowHelp(!showHelp); if (!showHelp) groups.refreshIdentity(); }}>
      <MaterialIcon name="question_answer" />{t("groupChats.title")}
      <small className={styles.offline}>{t("groupChats.offline")}</small>
    </button>
    {showHelp && <div role="status" className={styles.linkHelp}>{t("groupChats.linkHelp")}</div>}
  </>;
  if (groups.failed) return <button className={styles.row} onClick={refreshGroups}>{t("groupChats.failure")}</button>;
  return null;
}
