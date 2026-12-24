import type { ConnectorAuthMode } from "@/shared/data";
import { useI18n } from "@/shared/i18n";
import { UiButton } from "@/shared/ui/UiButton";
import { UiTag } from "@/shared/ui/UiTag";
import type { useConnectorCheck } from "../hooks/useConnectorCheck";
import styles from "./ConnectorsConsole.module.css";

export function ConnectorCheckResults({ state, authMode, dirty, onOverview }: {
  state: NonNullable<ReturnType<typeof useConnectorCheck>["state"]>;
  authMode: ConnectorAuthMode;
  dirty: boolean;
  onOverview?: () => void;
}) {
  const { t } = useI18n();
  const results = state.status === "complete" ? state.results : [];
  const status = state.status !== "complete" ? state.status
    : results.some(result => result.status === "failed") ? "failed"
    : results.every(result => result.status === "untested") ? "untested"
    : results.some(result => result.status === "untested") ? "partial"
    : results.every(result => result.status === "local") ? "local" : "passed";
  const needsOverview = results.some(result => [
    "prepare", "cliSignIn", "tokenUnconfirmed", "credentialsRequired", "credentialsRejected",
    "discoveryPassed", "configurationRequired", "disconnected", "authorizationRequired", "oauthScope", "cliLoginRequired",
  ].includes(result.reason));
  return <section className={styles.group} aria-label={t("connectors.check.results")}>
    <div className={styles.toolbar}>
      <h3>{t("connectors.check.results")}</h3>
      <UiTag role="status" tone={status === "failed" ? "danger" : status === "passed" ? "accent" : "muted"}>{t(`connectors.check.status.${status}`)}</UiTag>
    </div>
    {dirty && <p className={styles.hint}>{t("connectors.check.savedConfig")}</p>}
    {state.status === "failed" && <p>{t(state.timedOut ? "connectors.check.timeout" : "connectors.check.reason.requestFailed")}</p>}
    {results.length > 0 && <ul className={styles.checkResults}>
      {results.map(result => {
        const { target } = result;
        const label = target.component
          ? `MCP ${target.component} (${t(`connectors.check.transport.${target.transport}`)})`
          : t(`connectors.check.target.${target.kind}`);
        return <li key={label}>
          <strong>{label}</strong>{" "}
          <UiTag tone={result.status === "failed" ? "danger" : result.status === "passed" ? "accent" : "muted"}>{t(`connectors.check.status.${result.status}`)}</UiTag>
          <p>{[
            result.stage && t(`connectors.check.stage.${result.stage}`),
            result.httpStatus && `HTTP ${result.httpStatus}`,
            t(`connectors.check.reason.${result.reason}`, {
              auth: t(`connectors.check.auth.${authMode}`), count: result.count,
            }),
          ].filter(Boolean).join(" · ")}</p>
        </li>;
      })}
    </ul>}
    {needsOverview && onOverview && <div className={styles.actions}>
      <UiButton size="sm" onClick={onOverview}>{t("connectors.check.openOverview")}</UiButton>
    </div>}
  </section>;
}
