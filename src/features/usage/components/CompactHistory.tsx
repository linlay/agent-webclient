import React from "react";
import { Modal } from "antd";
import type { AgentEvent, AIContextCompactEvent } from "@/shared/contracts/agentEvents";
import { useI18n } from "@/shared/i18n";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { formatCompactStats } from "@/shared/utils/contextCompactStats";
import { collectCompactHistory } from "../lib/compactHistory";
import styles from "./CompactHistory.module.css";

function CompactHistoryRow({ event }: { event: AIContextCompactEvent }) {
  const { t, locale } = useI18n();
  const completed = event.type === "compact.complete";
  const failed = event.type === "compact.failed";
  const status = failed ? t("contextCompact.records.failed")
    : completed ? t("contextCompact.records.completed") : t("contextCompact.records.started");
  const level = event.level === "reset" ? t("work.resetDone")
    : event.level === "l1_tools" ? t("topNav.usage.compactTools")
    : event.level === "summary" ? t("topNav.usage.compactSummary") : "";
  const labels = [
    event.trigger === "manual" ? t("contextCompact.records.manual")
      : event.trigger === "auto" ? t("contextCompact.records.auto") : "",
    event.scope === "history" ? t("contextCompact.records.historyScope") : "",
  ].filter(Boolean);
  const before = event.estimatedTokens;
  const stats = completed ? formatCompactStats(event, t) : [];
  if (typeof before === "number" && Number.isFinite(before) && before >= 0) {
    stats.unshift(t("contextCompact.records.before", { tokens: before.toLocaleString(locale) }));
  }
  const summaryTokens = event.compactionUsage?.totalTokens;
  if (completed && typeof summaryTokens === "number" && Number.isFinite(summaryTokens) && summaryTokens >= 0) {
    stats.push(t("contextCompact.records.summaryUsage", { tokens: summaryTokens.toLocaleString(locale) }));
  }
  const reason = failed && (event.error?.message || event.detail || event.error?.code);
  const time = event.timestamp ? new Date(event.timestamp) : null;

  return (
    <li>
      <div className={styles.head}>
        <div className={styles.labels}>
          <strong data-failed={failed}>{status}</strong>
          {level && <span>{level}</span>}
          {labels.length > 0 && <span>{labels.join(" · ")}</span>}
        </div>
        {time && <time dateTime={time.toISOString()}>
          {time.toLocaleString(locale, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
        </time>}
      </div>
      {stats.length > 0 && <div className={styles.stats}>
        {stats.map(stat => <span key={stat}>{stat}</span>)}
      </div>}
      {reason && <div>{reason}</div>}
    </li>
  );
}

// 用量抽屉关闭时会卸载内容，弹窗与入口分别挂载。
export function useCompactHistory({
  chatId, events, triggerVisible = true, onOpen, afterClose,
}: {
  chatId: string;
  events: readonly AgentEvent[];
  triggerVisible?: boolean;
  onOpen?: () => void;
  afterClose?: () => void;
}) {
  const { t } = useI18n();
  const [openChatId, setOpenChatId] = React.useState<string | null>(null);
  const visible = triggerVisible || openChatId === chatId;
  const stages = React.useMemo(
    () => visible ? collectCompactHistory(events, chatId) : [],
    [visible, events, chatId],
  );
  const open = openChatId === chatId && stages.length > 0;
  React.useEffect(() => {
    if (openChatId !== null && !open) setOpenChatId(null);
  }, [openChatId, open]);
  const title = t("contextCompact.records.title");

  return {
    trigger: stages.length > 0 && (
      <button
        type="button"
        className={styles.trigger}
        aria-haspopup="dialog"
        onClick={() => {
          setOpenChatId(chatId);
          onOpen?.();
        }}
      >
        <MaterialIcon name="history" aria-hidden="true" />
        {title}
        <span className={styles.count}>{stages.length}</span>
        <MaterialIcon name="chevron_right" aria-hidden="true" />
      </button>
    ),
    dialog: (
      <Modal
        key={`compact-history-${chatId}`}
        title={title}
        open={open}
        onCancel={() => setOpenChatId(null)}
        afterClose={afterClose}
        centered
        width={560}
        footer={null}
        destroyOnHidden
      >
        {open && (
          <ol className={styles.list} tabIndex={0} aria-label={title}>
            {stages.map(({ key, event }) => <CompactHistoryRow key={key} event={event} />)}
          </ol>
        )}
      </Modal>
    ),
  };
}
