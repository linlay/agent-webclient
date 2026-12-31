import React from "react";
import type { Agent } from "@/features/agents/lib/agentState";
import type { InteractionConfig } from "@/shared/contracts/interaction";
import { useI18n } from "@/shared/i18n";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import type { useSharedConversation } from "./useSharedConversation";

const choiceClass = "tw:flex tw:w-full tw:items-start tw:gap-3 tw:rounded-xl tw:border tw:border-border tw:p-4 tw:text-left tw:transition-colors tw:enabled:cursor-pointer tw:enabled:hover:border-[var(--accent)] tw:enabled:hover:bg-[color-mix(in_srgb,var(--accent)_5%,transparent)] tw:focus-visible:outline-[var(--accent)] tw:disabled:opacity-60";

export function SharedConversationChoice({ agent, planning, share }: {
  agent?: Agent;
  planning: boolean;
  share: ReturnType<typeof useSharedConversation>;
}) {
  const { t } = useI18n();
  const config = agent?.interactionConfig as InteractionConfig | undefined;
  // A local snapshot cannot be resolved on a different device.
  const supported = agent && !agent.key.startsWith("~") && config?.attachment?.chatRecords === true &&
    !(planning && agent.chatRecordsDisabledInPlanning);
  return (
    <main className="tw:grid tw:min-h-screen tw:place-items-center tw:bg-[var(--shell-page-bg)] tw:p-6 tw:text-ink-1">
      <section aria-labelledby="share-heading" className="tw:grid tw:w-full tw:max-w-md tw:gap-3">
        <h1 id="share-heading" className="tw:text-center tw:text-xl tw:font-semibold">{t("sharedConversation.choose")}</h1>
        <p className="tw:mb-2 tw:text-center tw:text-sm tw:text-ink-muted">{t("sharedConversation.textOnly")}</p>
        {(["continue", "reference"] as const).map(mode => {
          const disabled = mode === "reference" && !supported;
          return <button key={mode} type="button" className={choiceClass} disabled={!!share.loading || disabled}
            onClick={() => void share.choose(mode)}>
            <MaterialIcon name={mode === "continue" ? "message" : "history"} aria-hidden="true" />
            <span className="tw:grid tw:gap-1">
              <strong className="tw:text-sm tw:font-semibold">{t(`sharedConversation.${mode}`)}</strong>
              <span className="tw:text-sm tw:leading-5 tw:text-ink-muted">
                {t(disabled ? "sharedConversation.unsupported" : `sharedConversation.${mode}Hint`)}
              </span>
            </span>
          </button>;
        })}
        {share.error && <p role="alert" className="tw:text-center tw:text-sm tw:text-[var(--ink-danger)]">{t(`sharedConversation.${share.error}`)}</p>}
        {share.loading && <p role="status" className="tw:text-center tw:text-sm">{t("sharedConversation.loading")}</p>}
        <button type="button" className="tw:cursor-pointer tw:py-2 tw:text-sm tw:text-ink-muted tw:hover:underline"
          onClick={share.skip}>{t("sharedConversation.skip")}</button>
      </section>
    </main>
  );
}
