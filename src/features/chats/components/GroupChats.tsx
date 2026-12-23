import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Badge, Button, Input, Popover } from "antd";
import { isGatewayBackendMode } from "@/shared/config/backendMode";
import { getGatewaySession } from "@/shared/data/auth/gatewaySession";
import { groupChats, type GroupRoom } from "@/shared/data/api/requests/groupChats";
import { usePushSignal, useReconnectSignal } from "@/features/transport/hooks/useRefreshSignals";
import { useI18n } from "@/shared/i18n";
import { useAppMessage } from "@/shared/ui/useAppMessage";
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
export function GroupChatProvider({ children, targetChatId }: { children: ReactNode; targetChatId?: string }) {
  const gateway = isGatewayBackendMode();
  const session = gateway ? getGatewaySession() : undefined;
  const [local, refreshIdentity] = usePlatformIdentity(!gateway);
  const user = gateway ? (session?.features?.groupChats ? session.user?.subject ?? null : null) : local;
  const [rooms, setRooms] = useState<GroupRoom[]>([]);
  const [failed, setFailed] = useState(false);
  const [selected, select] = useState("");
  const [account, setAccount] = useState(user);
  const [drafts, setDrafts] = useState(() => new Map<string, GroupDraft>());
  // Do not remount the personal chat tree when a Link signs in or changes identity.
  if (user && user !== account) {
    setAccount(user);
    setRooms([]);
    select("");
    setDrafts(new Map());
    setFailed(false);
  }
  const close = useCallback(() => select(""), []);
  useEffect(() => close(), [close, targetChatId]);
  const load = useCallback(async (active: () => boolean) => {
    try {
      const { data } = await groupChats.list();
      if (!active()) return;
      setRooms(data);
      setFailed(false);
    } catch {
      if (active()) setFailed(true);
    }
  }, [user]);
  useGroupRefresh(load, Boolean(user));
  useReconnectSignal(refreshGroups, Boolean(user));
  useEffect(() => {
    const events = ["agent:load-chat", "agent:start-new-conversation", "agent:select-worker"];
    events.forEach(name => window.addEventListener(name, close));
    return () => events.forEach(name => window.removeEventListener(name, close));
  }, [close]);

  return (
    <GroupChatContext.Provider value={{ user, refreshIdentity, rooms, failed, current: rooms.find(r => r.chatId === selected), select, close, drafts }}>
      {children}
    </GroupChatContext.Provider>
  );
}

export function GroupChats({ onNavigate }: { onNavigate?: () => void }) {
  const groups = useGroupWorkspace();
  const { t } = useI18n();
  const toast = useAppMessage();
  const [expanded, setExpanded] = useState(true);
  const [showHelp, setShowHelp] = useState(false);
  const [form, setForm] = useState<"create" | "join" | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  if (!groups || groups.user === null) return null;
  const { rooms, user, current, select, failed } = groups;
  if (!user) return (
    <div>
      <button type="button" className={styles.launch} aria-expanded={showHelp}
        onClick={() => { setShowHelp(!showHelp); if (!showHelp) groups.refreshIdentity(); }}>
        <MaterialIcon name="question_answer" />{t("groupChats.title")}
        <small className={styles.offline}>{t("groupChats.offline")}</small>
      </button>
      {showHelp && <div role="status" className={styles.linkHelp}>{t("groupChats.linkHelp")}</div>}
    </div>
  );
  function open(id: string) {
    setExpanded(true);
    select(id);
    onNavigate?.();
  }
  const submit = async () => {
    if (!form || !value.trim() || busy) return;
    setBusy(true);
    try {
      const { data } = await groupChats[form](value.trim());
      setForm(null);
      setValue("");
      open(data.chatId);
      refreshGroups();
    } catch (error) {
      toast.error(t(form === "join" && (error as { status?: number }).status === 404
        ? "groupChats.invalid" : "groupChats.failure"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className={styles.navigation} aria-label={t("groupChats.title")}>
      <div className={styles.heading}>
        <button type="button" className={styles.sectionTitle} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <MaterialIcon name={expanded ? "expand_more" : "chevron_right"} />
          {t("groupChats.title")}
          {!expanded && rooms.some(r => r.unread) && <Badge dot title={t("groupChats.unread")} />}
        </button>
        {(["join", "create"] as const).map(action => (
          <Popover key={action} trigger="click" placement="bottomLeft" open={form === action}
            onOpenChange={visible => {
              if (busy || (!visible && form !== action)) return;
              setValue(""); setForm(visible ? action : null);
            }}
            content={form === action && (
              <form className={styles.form} onSubmit={e => { e.preventDefault(); void submit(); }}>
                <strong>{t(action === "create" ? "groupChats.create" : "groupChats.join")}</strong>
                <Input autoFocus disabled={busy} value={value} onChange={e => setValue(e.target.value)}
                  placeholder={t(action === "create" ? "groupChats.name" : "groupChats.code")} />
                {action === "join" && <small>{t("groupChats.joinNote")}</small>}
                <Button type="primary" htmlType="submit" loading={busy} disabled={!value.trim()}>
                  {t(action === "create" ? "groupChats.create" : "groupChats.join")}
                </Button>
              </form>
            )}>
            <button className={styles.icon} type="button" title={t(action === "create" ? "groupChats.create" : "groupChats.join")}
              aria-label={t(action === "create" ? "groupChats.create" : "groupChats.join")}>
              <MaterialIcon name={action === "create" ? "add" : "person_search"} />
            </button>
          </Popover>
        ))}
      </div>
      {expanded && <>
        {failed && <button className={styles.row} onClick={refreshGroups}>{t("groupChats.failure")}</button>}
        {!failed && rooms.length === 0 && <div className={styles.hint}>{t("groupChats.empty")}</div>}
        {rooms.map(room => (
          <button key={room.chatId} type="button" className={styles.row}
            aria-current={room.chatId === current?.chatId ? "page" : undefined} onClick={() => open(room.chatId)}>
            <MaterialIcon name="question_answer" />
            <span className={styles.name}>{room.title}</span>
            {room.unread && <Badge dot title={t("groupChats.unread")} />}
          </button>
        ))}
      </>}
    </section>
  );
}
