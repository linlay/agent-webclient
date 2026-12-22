import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Badge, Button, Input, Modal, Popconfirm, Popover, Spin, Typography } from "antd";
import { getGatewaySession } from "@/shared/data/auth/gatewaySession";
import { createRequestId } from "@/shared/data/api/http";
import {
  groupChats,
  type GroupRoom,
  type GroupHistory,
  type GroupPost,
} from "@/shared/data/api/requests/groupChats";
import { useReconnectSignal } from "@/features/transport/hooks/useRefreshSignals";
import { useI18n } from "@/shared/i18n";
import { useAppMessage } from "@/shared/ui/useAppMessage";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import styles from "./GroupChats.module.css";

const changed = "agent:group-changed";

// Keep a single refresh in flight. A push during a fetch requests one more
// pass. Focus and periodic reads cover missed notifications after reconnect.
function useGroupRefresh(load: (active: () => boolean) => Promise<void>) {
  useEffect(() => {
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
  }, [load]);
}

function refreshGroups() {
  window.dispatchEvent(new CustomEvent(changed));
}

export function GroupChats() {
  const session = getGatewaySession();
  if (!session?.features?.groupChats || !session.user) return null;
  return <GroupLauncher key={session.user.subject} user={session.user.subject} />;
}

function GroupLauncher({ user }: { user: string }) {
  const { t } = useI18n();
  const toast = useAppMessage();
  const [open, setOpen] = useState(false);
  const [rooms, setRooms] = useState<GroupRoom[]>([]);
  const [current, setCurrent] = useState("");
  const [form, setForm] = useState<"create" | "join" | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async (active: () => boolean) => {
    try {
      const { data } = await groupChats.list();
      if (!active()) return;
      setRooms(data);
      setFailed(false);
    } catch {
      if (active()) setFailed(true);
    }
  }, []);
  useGroupRefresh(load);
  useReconnectSignal(refreshGroups);
  const room = rooms.find((r) => r.chatId === current);
  const submit = async () => {
    if (!form || !value.trim() || busy) return;
    setBusy(true);
    try {
      const { data } = await groupChats[form](value.trim());
      setForm(null);
      setValue("");
      setCurrent(data.chatId);
      refreshGroups();
    } catch (error) {
      toast.error(
        t(
          form === "join" && (error as { status?: number }).status === 404
            ? "groupChats.invalid"
            : "groupChats.failure",
        ),
      );
    } finally {
      setBusy(false);
    }
  };
  const closeRoom = useCallback(() => {
    setCurrent("");
    refreshGroups();
  }, []);
  return (
    <>
      <button
        type="button"
        className={styles.launch}
        onClick={() => {
          setOpen(true);
          refreshGroups();
        }}
      >
        <MaterialIcon name="question_answer" />
        {t("groupChats.title")}
        {rooms.some((r) => r.unread) && <Badge dot title={t("groupChats.unread")} />}
      </button>
      <Modal
        open={open}
        footer={null}
        width={700}
        styles={{ content: { maxHeight: "calc(100dvh - 32px)" } }}
        centered
        destroyOnHidden
        onCancel={() => {
          setOpen(false);
          setForm(null);
          setValue("");
        }}
        title={
          room ? (
            <div className={styles.top}>
              <Button type="text" aria-label={t("groupChats.back")} onClick={closeRoom}>
                ←
              </Button>
              <Typography.Text ellipsis>{room.title}</Typography.Text>
            </div>
          ) : (
            t("groupChats.title")
          )
        }
      >
        {open &&
          (room ? (
            <Room key={room.chatId} room={room} user={user} onExit={closeRoom} />
          ) : (
            <div className={styles.list}>
              <div className={styles.actions}>
                <Button
                  type="primary"
                  onClick={() => {
                    setForm("create");
                    setValue("");
                  }}
                >
                  {t("groupChats.create")}
                </Button>
                <Button
                  onClick={() => {
                    setForm("join");
                    setValue("");
                  }}
                >
                  {t("groupChats.join")}
                </Button>
              </div>
              {form && (
                <>
                  <div className={styles.actions}>
                    <Input
                      key={form}
                      autoFocus
                      maxLength={80}
                      value={value}
                      onChange={(e) => setValue(e.target.value)}
                      placeholder={t(form === "create" ? "groupChats.name" : "groupChats.code")}
                      onPressEnter={(e) => {
                        if (!e.nativeEvent.isComposing) void submit();
                      }}
                    />
                    <Button type="primary" loading={busy} disabled={!value.trim()} onClick={submit}>
                      {t(form === "create" ? "groupChats.create" : "groupChats.join")}
                    </Button>
                  </div>
                  {form === "join" && <small>{t("groupChats.joinNote")}</small>}
                </>
              )}
              {failed ? (
                <Button onClick={refreshGroups}>{t("groupChats.failure")}</Button>
              ) : (
                rooms.length === 0 && !form && <p className={styles.empty}>{t("groupChats.empty")}</p>
              )}
              {rooms.map((item) => (
                <button
                  type="button"
                  key={item.chatId}
                  className={styles.row}
                  onClick={() => {
                    setCurrent(item.chatId);
                    setForm(null);
                    setValue("");
                  }}
                >
                  <MaterialIcon name="question_answer" />
                  <Typography.Text ellipsis>{item.title}</Typography.Text>
                  {item.unread && <Badge dot title={t("groupChats.unread")} />}
                </button>
              ))}
            </div>
          ))}
      </Modal>
    </>
  );
}

function Room({ room, user, onExit }: { room: GroupRoom; user: string; onExit: () => void }) {
  const id = room.chatId;
  const { t } = useI18n();
  const toast = useAppMessage();
  const [posts, setPosts] = useState<GroupPost[]>([]);
  const [members, setMembers] = useState<GroupHistory["members"]>([]);
  const [invite, setInvite] = useState("");
  const [inviting, setInviting] = useState(false);
  useEffect(() => setInvite(""), [members.length]);
  const [older, setOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [retry, setRetry] = useState<{ requestId: string; text: string } | null>(null);
  const cursor = useRef(0);
  const read = useRef(0);
  const log = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const reading = useRef(false);
  const markRead = useCallback(async () => {
    if (!log.current || !atEnd.current || document.hidden || !document.hasFocus() || reading.current) return;
    const end = cursor.current;
    if (end <= read.current) return;
    reading.current = true;
    try {
      await groupChats.read(id, end);
      read.current = end;
    } catch {
      /* Try again on the next refresh. */
    } finally {
      reading.current = false;
    }
  }, [id]);
  const load = useCallback(
    async (active: () => boolean) => {
      try {
        for (;;) {
          const after = cursor.current;
          const { data } = await groupChats.history(id, after ? { after } : undefined);
          if (!active()) return;
          setMembers(data.members);
          if (!after) setOlder(data.more);
          const last = data.messages.at(-1);
          if (last) {
            cursor.current = last.id;
            setPosts((prev) => [...prev, ...data.messages]);
          }
          if (!after || !data.more || !last) break;
        }
        setFailed(false);
        setLoaded(true);
        if (active() && atEnd.current) void markRead();
      } catch (err) {
        if (!active()) return;
        if ((err as { status?: number }).status === 404) {
          toast.warning(t("groupChats.removed"));
          onExit();
          return;
        }
        setFailed(true);
      }
    },
    [id, markRead, onExit, t, toast],
  );
  useGroupRefresh(load);
  useLayoutEffect(() => {
    const el = log.current;
    if (!el) return;
    if (atEnd.current) el.scrollTop = el.scrollHeight;
    void markRead();
  }, [posts, markRead]);

  async function earlier() {
    if (loadingOlder || !posts.length) return;
    setLoadingOlder(true);
    try {
      const { data } = await groupChats.history(id, { before: posts[0].id });
      atEnd.current = false;
      setPosts((prev) => [...data.messages, ...prev]);
      setOlder(data.more);
    } catch {
      toast.error(t("groupChats.failure"));
    } finally {
      setLoadingOlder(false);
    }
  }

  async function send() {
    const text = draft.trim();
    if (!text || sending) return;
    if (new TextEncoder().encode(text).length > 16384) {
      toast.error(t("groupChats.limit"));
      return;
    }
    const requestId = retry?.text === text ? retry.requestId : createRequestId("group");
    setSending(true);
    try {
      await groupChats.send(id, requestId, text);
      setRetry(null);
      setDraft("");
      atEnd.current = true;
      refreshGroups();
    } catch {
      setRetry({ requestId, text });
    } finally {
      setSending(false);
    }
  }

  const owner = user === room.ownerId;
  const memberList = (
    <div className={styles.members}>
      {members.map((m) => (
        <div className={styles.actions} key={m.id}>
          <Typography.Text ellipsis>{m.name}</Typography.Text>
          {m.id !== room.ownerId && (owner || m.id === user) && (
            <Popconfirm
              title={t(owner ? "groupChats.confirm" : "groupChats.confirmLeave")}
              onConfirm={async () => {
                try {
                  await groupChats.remove(id, m.id);
                  setInvite("");
                  if (!owner) onExit();
                  else refreshGroups();
                } catch {
                  toast.error(t("groupChats.failure"));
                }
              }}
            >
              <Button size="small" type="text" danger>
                {t(owner ? "groupChats.remove" : "groupChats.leave")}
              </Button>
            </Popconfirm>
          )}
        </div>
      ))}
    </div>
  );
  return (
    <div className={styles.room}>
      <div className={styles.actions}>
        <Popover trigger="click" content={memberList}>
          <Button size="small">
            {t("groupChats.members")} · {members.length}
          </Button>
        </Popover>
        {owner && (
          <Button
            size="small"
            loading={inviting}
            onClick={async () => {
              setInviting(true);
              setInvite("");
              try {
                setInvite((await groupChats.invite(id)).data.invite);
              } catch {
                toast.error(t("groupChats.failure"));
              } finally {
                setInviting(false);
              }
            }}
          >
            {t("groupChats.invite")}
          </Button>
        )}
      </div>
      {invite && (
        <div className={styles.code}>
          <Typography.Text copyable={{ text: invite, tooltips: [t("groupChats.copy"), null] }} code>
            {invite}
          </Typography.Text>
          <small>{t("groupChats.note")}</small>
        </div>
      )}
      <div
        className={styles.log}
        role="log"
        ref={log}
        onScroll={(e) => {
          const el = e.currentTarget;
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 32;
          if (atEnd.current) void markRead();
        }}
      >
        {older && (
          <Button type="link" loading={loadingOlder} onClick={earlier}>
            {t("groupChats.loadingOlder")}
          </Button>
        )}
        {!loaded && !failed && <Spin />}
        {loaded && !posts.length && <p className={styles.empty}>{t("groupChats.noPosts")}</p>}
        {posts.map((post) => (
          <div key={post.id} className={post.senderId === user ? styles.mine : styles.post}>
            <small>
              {post.senderName} · {new Date(post.updatedAt).toLocaleString()}
            </small>
            <div>{post.message}</div>
          </div>
        ))}
      </div>
      {failed && <Button onClick={refreshGroups}>{t("groupChats.failure")}</Button>}
      {retry && <small role="alert">{t("groupChats.sendFailure")}</small>}
      <div className={styles.actions}>
        <Input.TextArea
          autoSize={{ minRows: 1, maxRows: 5 }}
          placeholder={t("groupChats.input")}
          readOnly={sending}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onPressEnter={(e) => {
            if (!e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <Button type="primary" loading={sending} disabled={!draft.trim()} onClick={send}>
          {t(retry && retry.text === draft.trim() ? "groupChats.retry" : "groupChats.send")}
        </Button>
      </div>
    </div>
  );
}
