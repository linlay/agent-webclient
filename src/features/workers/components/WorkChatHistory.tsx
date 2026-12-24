import { useCallback, useEffect, useState } from "react";
import { Modal, Select, Spin } from "antd";
import { useGroupRefresh } from "@/features/chats/components/GroupChats";
import type { Chat } from "@/features/chats/lib/chatState";
import { getChats } from "@/shared/data";
import { groupChats, type GroupInternalHistory } from "@/shared/data/api/requests/groupChats";
import { useI18n } from "@/shared/i18n";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { UiButton } from "@/shared/ui/UiButton";
import { agentDisplayName } from "@/shared/utils/agentDisplayName";
import type { WorkEntry } from "../lib/workNavigation";
import styles from "./WorkChatHistory.module.css";

interface WorkChatHistoryProps {
  entry: WorkEntry;
  onSelectChat: (id: string) => void;
  onClose: () => void;
}

export function WorkChatHistory({ entry, onSelectChat, onClose }: WorkChatHistoryProps) {
  const { t } = useI18n();
  const [attempt, retry] = useState(0);
  const name = entry.kind === "group" ? entry.room.title : agentDisplayName(entry.agent.name, entry.agent);
  const failure = <div role="alert" className={styles.notice}>
    {t("work.historyFailed")}
    <UiButton variant="ghost" onClick={() => retry(n => n + 1)}>{t("work.retry")}</UiButton>
  </div>;
  return <Modal open centered width={560} footer={null} onCancel={onClose}
    title={t(entry.kind === "group" ? "work.viewInternal" : "work.viewWorkers") + " · " + name}>
    <div className={styles.content}>
      {entry.kind === "bot"
        ? <WorkerList key={attempt} agentKey={entry.agent.key} primaryId={entry.chat?.chatId} onSelect={onSelectChat} failure={failure} />
        : <InternalTurns key={attempt} roomId={entry.room.chatId} failure={failure} />}
    </div>
  </Modal>;
}

function WorkerList({ agentKey, primaryId, onSelect, failure }: {
  agentKey: string; primaryId?: string; onSelect: (id: string) => void; failure: React.ReactElement;
}) {
  const { t, locale } = useI18n();
  const [items, setItems] = useState<Chat[] | null>();
  useEffect(() => {
    let disposed = false;
    void getChats({ agentKey, primary: false }).then(result => {
      if (disposed) return;
      if (result.code || !Array.isArray(result.data)) return setItems(null);
      setItems(result.data.filter((chat: Chat) => chat.chatId && chat.agentKey === agentKey && !chat.primary));
    }).catch(() => { if (!disposed) setItems(null); });
    return () => { disposed = true; };
  }, [agentKey]);
  if (items === null) return failure;
  if (!items) return <Spin className={styles.notice} />;
  const workers = items.filter(item => item.chatId !== primaryId);
  return <div className={styles.scroll}>
    {!workers.length && <div className={styles.notice}>{t("work.noWorkers")}</div>}
    {workers.map(chat => <button key={chat.chatId} type="button" className={styles.worker} onClick={() => onSelect(chat.chatId)}>
      <MaterialIcon name="message" />
      <span className={styles.summary}>
        <strong>{chat.chatName || chat.lastRunContent || t("work.worker")}</strong>
        {chat.chatName && chat.lastRunContent && <span>{chat.lastRunContent}</span>}
      </span>
      {!!chat.updatedAt && <time>{new Date(chat.updatedAt).toLocaleString(locale)}</time>}
    </button>)}
  </div>;
}

function InternalTurns({ roomId, failure }: { roomId: string; failure: React.ReactElement }) {
  const { t, locale } = useI18n();
  const [memberId, setMemberId] = useState<string>();
  const [data, setData] = useState<GroupInternalHistory | null>();
  const load = useCallback(async (active: () => boolean) => {
    try {
      const result = await groupChats.internal(roomId, memberId);
      if (!active()) return;
      const history = result.data;
      if (result.code || !Array.isArray(history?.members) || !Array.isArray(history?.turns)
        || (memberId && memberId !== history.memberId)) return setData(null);
      setData(history);
    } catch {
      if (active()) setData(null);
    }
  }, [roomId, memberId]);
  useGroupRefresh(load);
  if (data === null) return failure;
  if (!data) return <Spin className={styles.notice} />;
  if (!data.members.length) return <div className={styles.notice}>{t("work.noLocalAgents")}</div>;
  const agent = data.members.find(item => item.memberId === data.memberId);
  if (!agent) return failure;
  return <>
    <div className={styles.scope}>{t("work.internalScope")}</div>
    {data.members.length > 1 && <Select className={styles.selector} aria-label={t("work.chooseAgent")} value={data.memberId}
      options={data.members.map(m => ({ value: m.memberId, label: m.name + " · " + m.key }))}
      onChange={id => { setData(undefined); setMemberId(id); }} />}
    <div className={styles.scroll} key={data.memberId}>
      {!data.turns.length && <div className={styles.notice}>{agent.name} · {t("work.noTurns")}</div>}
      {data.turns.slice().reverse().map((turn, index) => <article key={index} className={styles.turn}>
        <header><strong>{t("work.question")}</strong>{!!turn.at && <time>{new Date(turn.at).toLocaleString(locale)}</time>}</header>
        <p>{turn.question}</p>
        {!!turn.tools?.length && <div className={styles.tools}><MaterialIcon name="build" />{turn.tools.join(" · ")}</div>}
        <strong>{agent.name}</strong>
        <p>{turn.answer}</p>
      </article>)}
    </div>
  </>;
}
