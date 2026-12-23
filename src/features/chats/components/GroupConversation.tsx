import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Popconfirm, Popover, Spin, Typography } from "antd";
import { isGatewayBackendMode } from "@/shared/config/backendMode";
import { getGatewaySession } from "@/shared/data/auth/gatewaySession";
import { groupChats, type GroupAgentOption, type GroupRoom, type GroupHistory, type GroupPost } from "@/shared/data/api/requests/groupChats";
import { useI18n } from "@/shared/i18n";
import { useAppMessage } from "@/shared/ui/useAppMessage";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { useGroupWorkspace, type GroupComposerProps } from "./GroupChatContext";
import { refreshGroups, useGroupRefresh } from "./GroupChats";
import styles from "./GroupChats.module.css";

interface RoomProps {
  room: GroupRoom;
  renderComposer: (props: GroupComposerProps) => ReactNode;
}

export function GroupConversation({ room, renderComposer }: RoomProps) {
  const { user, close, drafts } = useGroupWorkspace()!;
  const onExit = useCallback(() => {
    drafts.delete(room.chatId);
    close();
    refreshGroups();
  }, [close, drafts, room.chatId]);
  const id = room.chatId;
  const { t } = useI18n();
  const toast = useAppMessage();
  const [posts, setPosts] = useState<GroupPost[]>([]);
  const [rawMembers, setMembers] = useState<GroupHistory["members"]>([]);
  // Unnamed Gateway accounts carry their UUID as their display name.
  function memberName(id: string, name: string) {
    return name && name !== id ? name : t("groupChats.member") + " " + id.slice(0, 5).toUpperCase();
  }
  const members = rawMembers.map(m => m.agentKey ? m : { ...m, name: memberName(m.id, m.name) });
  function sender(post: GroupPost) {
    if (post.agentKey) return post.senderName;
    return post.senderId === user ? t("groupChats.you") : memberName(post.senderId, post.senderName);
  }
  const [invite, setInvite] = useState("");
  const [inviting, setInviting] = useState(false);
  useEffect(() => setInvite(""), [members.length]);
  const [older, setOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const canMention = !isGatewayBackendMode() || getGatewaySession()?.features?.groupMentions === true;
  const [options, setOptions] = useState<GroupAgentOption[]>();
  const [adding, setAdding] = useState(false);
  const agents = members.flatMap((m) =>
    m.agentKey ? [{ memberId: m.id, name: m.name, key: m.agentKey }] : [],
  );
  async function showOptions() {
    if (options) {
      setOptions(undefined);
      return;
    }
    setAdding(true);
    try {
      setOptions((await groupChats.agentOptions(id)).data);
    } catch {
      toast.error(t("groupChats.failure"));
    } finally {
      setAdding(false);
    }
  }
  async function addAgent(option: GroupAgentOption) {
    setAdding(true);
    try {
      await groupChats.addAgent(id, option);
      setOptions(undefined);
      refreshGroups();
    } catch {
      toast.warning(t("groupChats.agentUnavailable"));
    } finally {
      setAdding(false);
    }
  }
  useEffect(() => {
    const onFailure = (event: Event) => {
      if ((event as CustomEvent).detail?.groupId === id) toast.warning(t("groupChats.replyFailure"));
    };
    window.addEventListener("agent:group-reply-failed", onFailure);
    return () => window.removeEventListener("agent:group-reply-failed", onFailure);
  }, [id, toast, t]);
  const cursor = useRef(0);
  const read = useRef(0);
  const log = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const previousHeight = useRef(0);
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
  useGroupRefresh(load, Boolean(user));
  useLayoutEffect(() => {
    const el = log.current;
    if (!el) return;
    if (previousHeight.current) {
      el.scrollTop += el.scrollHeight - previousHeight.current;
      previousHeight.current = 0;
    } else if (atEnd.current) el.scrollTop = el.scrollHeight;
    void markRead();
  }, [posts, markRead]);

  async function earlier() {
    if (loadingOlder || !posts.length) return;
    setLoadingOlder(true);
    try {
      const { data } = await groupChats.history(id, { before: posts[0].id });
      previousHeight.current = log.current?.scrollHeight || 0;
      atEnd.current = false;
      setPosts((prev) => [...data.messages, ...prev]);
      setOlder(data.more);
    } catch {
      toast.error(t("groupChats.failure"));
    } finally {
      setLoadingOlder(false);
    }
  }

  const owner = user === room.ownerId;
  const questions = new Map(posts.filter((post) => post.mention && post.runId).map((post) => [post.runId, post]));
  const memberList = (
    <div className={styles.members}>
      {members.map((m) => (
        <div className={styles.actions} key={m.id}>
          <Typography.Text ellipsis>
            {m.agentKey && <strong className={styles.agent}>{t("groupChats.agent")} </strong>}
            {m.id === user ? t("groupChats.you") : m.name}
          </Typography.Text>
          {m.id !== room.ownerId && (owner || m.id === user || m.providerId === user) && (
            <Popconfirm
              title={t(owner || m.agentKey ? "groupChats.confirm" : "groupChats.confirmLeave")}
              onConfirm={async () => {
                try {
                  await groupChats.remove(id, m.id);
                  setInvite("");
                  if (m.id === user) onExit();
                  else refreshGroups();
                } catch {
                  toast.error(t("groupChats.failure"));
                }
              }}
            >
              <Button size="small" type="text" danger>
                {t(owner || m.agentKey ? "groupChats.remove" : "groupChats.leave")}
              </Button>
            </Popconfirm>
          )}
        </div>
      ))}
      {canMention && (
        <Button size="small" loading={adding} onClick={showOptions}>
          {t(options ? "groupChats.cancelAddAgent" : "groupChats.addAgent")}
        </Button>
      )}
      {options && (
        <>
          <small>{t(options.length ? "groupChats.addInfo" : "groupChats.noOptions")}</small>
          {options.map((option) => (
            <button
              className={styles.row}
              key={JSON.stringify([option.deviceId, option.key])}
              disabled={adding || agents.some((agent) => agent.key === option.key)}
              type="button"
              onClick={() => void addAgent(option)}
            >
              <Typography.Text ellipsis>{option.name}</Typography.Text>
              <small>{option.deviceName || option.deviceId || t("groupChats.cloudBot")}</small>
            </button>
          ))}
        </>
      )}
    </div>
  );
  return (
    <>
      <header className={styles.header}>
        <button className={styles.icon} type="button" title={t("groupChats.back")} aria-label={t("groupChats.back")} onClick={close}>
          <MaterialIcon name="chevron_left" />
        </button>
        <h2 className={styles.name} title={room.title}>{room.title}</h2>
        {user && <Popover trigger="click" placement="bottomRight" content={memberList}>
          <button className={styles.memberButton} type="button">
            <MaterialIcon name="agent_group" /> {t("groupChats.members")} · {members.length}
          </button>
        </Popover>}
        {user && owner && (
          <Button size="small" loading={inviting} onClick={async () => {
            if (invite) { setInvite(""); return; }
            setInviting(true);
            try {
              setInvite((await groupChats.invite(id)).data.invite);
            } catch {
              toast.error(t("groupChats.failure"));
            } finally {
              setInviting(false);
            }
          }}>
            {t(invite ? "groupChats.hideInvite" : "groupChats.invite")}
          </Button>
        )}
      </header>
      {!user ? <div role="status" className={styles.empty}>{t("groupChats.linkHelp")}</div> : <>
      {invite && (
        <div className={styles.code}>
          <Typography.Text copyable={{ text: invite, tooltips: [t("groupChats.copy"), null] }} code>
            {invite}
          </Typography.Text>
          <small>{t("groupChats.note")}</small>
        </div>
      )}
      <main
        className={`conversation-stage ${styles.log}`}
        role="log" aria-label={room.title}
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
        {posts.map(post => {
          const mine = post.senderId === user;
          const question = post.agentKey && post.runId ? questions.get(post.runId) : undefined;
          return (
            <article key={post.id} className={styles.post} data-mine={mine || undefined}>
              <span className={styles.avatar} aria-hidden="true" data-agent={Boolean(post.agentKey)}>
                {post.agentKey ? <MaterialIcon name="smart_toy" /> : post.senderName === post.senderId ? <MaterialIcon name="person" /> : Array.from(post.senderName)[0]?.toUpperCase()}
              </span>
              <div className={styles.content}>
                <div className={styles.byline}>
                  <span className={styles.name}>{sender(post)}</span>
                  {post.agentKey && <span className={styles.agentBadge}>{t("groupChats.agent")}</span>}
                  <time title={new Date(post.updatedAt).toLocaleString()}>
                    {new Date(post.updatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </time>
                </div>
                <div className={styles.bubble}>
                  {question && <div className={styles.quote}>
                    {t("groupChats.answer")} {sender(question)} · {question.message}
                  </div>}
                  {post.mention && <strong className={styles.agent}>@{post.mention.name} </strong>}
                  {post.message}
                </div>
              </div>
            </article>
          );
        })}
      </main>
      {failed && <Button onClick={refreshGroups}>{t("groupChats.failure")}</Button>}
      {renderComposer({ roomId: id, user, members, canMention, drafts, onSent: () => {
        atEnd.current = true;
        refreshGroups();
      } })}
      </>}
    </>
  );
}
