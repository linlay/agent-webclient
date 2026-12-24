import type { GroupPost } from "@/shared/data/api/requests/groupChats";
import { useI18n } from "@/shared/i18n";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { groupMemberName } from "../hooks/useGroupChat";
import styles from "./GroupChats.module.css";

export function GroupMessage({ post, user, question }: { post: GroupPost; user: string; question?: GroupPost }) {
  const { t } = useI18n();
  function sender(item: GroupPost) {
    if (item.agentKey) return item.senderName;
    return item.senderId === user ? t("groupChats.you") : groupMemberName(item.senderId, item.senderName, t("groupChats.member"));
  }
  const mine = post.senderId === user;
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
}
