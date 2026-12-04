import { referenceIds } from "@/shared/contracts/references";
import React from "react";
import type { SubmissionDraft } from "../lib/composerState";
import { useI18n } from "@/shared/i18n";
import styles from "./FailedSubmissions.module.css";
export function FailedSubmissions({ agentKey, chatId, drafts, restore, discard }: {
  agentKey: string; chatId: string; drafts: SubmissionDraft[];
  restore: (requestId: string) => void; discard: (requestId: string) => void;
}) {
  const { t } = useI18n();
  return <>{drafts.filter(draft => draft.schemaVersion === 2).map(draft => <div role="status" key={draft.requestId} className={styles.card}>
    <span className={styles.icon} aria-hidden="true">
      <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
        <path d="M3 3l6 6M9 3l-6 6" />
      </svg>
    </span>
    <div className={styles.body}>
      <div className={styles.title}>{t("composer.failedSubmission.title")} {draft.message.slice(0, 120)}</div>
      <div className={styles.description}>{t("composer.failedSubmission.details", { references: draft.references.length, skills: referenceIds(draft.references, "skill").length })}</div>
    </div>
    <div className={styles.actions}>
      <button type="button" className={`${styles.action} ${styles.restore}`}
        disabled={(!!draft.agentKey && draft.agentKey !== agentKey) || (!!draft.chatId && draft.chatId !== chatId)}
        title={t("composer.failedSubmission.restoreHint")}
        onClick={() => restore(draft.requestId)}>{t("composer.failedSubmission.restore")}</button>
      <button type="button" className={styles.action} onClick={() => discard(draft.requestId)}>{t("composer.failedSubmission.discard")}</button>
    </div>
  </div>)}</>;
}
