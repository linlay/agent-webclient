import { useCallback, useEffect, useRef, useState } from "react";
import { ConnectorAuthBrowser } from "./ConnectorAuthBrowser";
import { ApiError, connectConnector, getConnectorConnection, prepareConnector } from "@/shared/data";
import type { ConnectorPreparation, ConnectorSummary } from "@/shared/data";
import { useI18n } from "@/shared/i18n";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { UiButton } from "@/shared/ui/UiButton";
import { UiTag } from "@/shared/ui/UiTag";
import { useAppMessage } from "@/shared/ui/useAppMessage";
import { useConnectorAuth, type ConnectorAuthRuntime } from "../hooks/useConnectorAuth";
import { connectorAuthDeadline, isConnectorAuthActive, readConnectorAuthSession, safeConnectorAuthorizationUrl, supportsConnectorAuthCheck, supportsConnectorLogin } from "../lib/connectorAuth";
import { readConnectorConnection } from "../lib/connectorChat";
import { connectorTokenSchema } from "../lib/connectorCredentials";
import type { ConnectorAuthViewStatus } from "../lib/connectorAuth";
import styles from "./ConnectorsConsole.module.css";
import { ConnectorCredentialsDialog } from "./ConnectorCredentialsDialog";

interface Props {
  item: ConnectorSummary;
  disabled?: boolean;
  onConfigure: () => void;
  onCredentialsChange?: () => void;
  onStatusChange?: (id: string, status: ConnectorAuthViewStatus) => void;
  auth?: ConnectorAuthRuntime;
}

export function ConnectorAuthPanel(props: Props) {
  const identity = `${props.item.id}/${props.item.authMode}`;
  return props.auth ? <ConnectorAuthPanelContent key={identity} {...props} auth={props.auth} /> : <StandaloneConnectorAuthPanel key={identity} {...props} />;
}

function StandaloneConnectorAuthPanel(props: Props) {
  const { item, onCredentialsChange, onStatusChange } = props;
  const auth = useConnectorAuth({ id: item.id, mode: item.authMode, readOnly: item.builtin === true || item.readOnly === true, onCredentialsChange, onStatusChange });
  return <><ConnectorAuthPanelContent {...props} auth={auth} /><ConnectorAuthBrowser auth={auth} /></>;
}

function ConnectorAuthPanelContent({ item, disabled, onConfigure, onCredentialsChange, auth }: Props & { auth: ConnectorAuthRuntime }) {
  const { t, locale } = useI18n();
  const message = useAppMessage();
  const readOnly = item.builtin === true || item.readOnly === true;
  const credentialSchema = connectorTokenSchema(item);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [confirmCredentialReset, setConfirmCredentialReset] = useState(false);
  const [credentialsOpen, setCredentialsOpen] = useState(false);
  const [confirmingConnection, setConfirmingConnection] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [connectionError, setConnectionError] = useState(false);
  const [preparation, setPreparation] = useState<ConnectorPreparation["status"] | "unknown">("unknown");
  const [startingPreparation, setStartingPreparation] = useState(false);
  const [preparationRequestError, setPreparationRequestError] = useState(false);
  const preparationRequest = useRef<AbortController | null>(null);
  useEffect(() => () => {
    preparationRequest.current?.abort();
    preparationRequest.current = null;
  }, []);
  const tracksPreparation = item.hasCli && !item.builtin;
  const connectionScope = useRef<AbortController | null>(null);
  const connectionCheck = useRef<AbortController | null>(null);
  const credentialResetScope = useRef<AbortController | null>(null);
  useEffect(() => () => { connectionScope.current?.abort(); connectionScope.current = null; connectionCheck.current?.abort(); connectionCheck.current = null; credentialResetScope.current?.abort(); credentialResetScope.current = null; }, [item.id]);
  const checkable = supportsConnectorAuthCheck(item.authMode);
  const interactive = supportsConnectorLogin(item.authMode) && auth.status !== "delegated";
  const active = isConnectorAuthActive(auth.session);
  const busy = !!auth.operation || startingPreparation || disabled;
  const status = auth.operation === "start" ? "preparing" : auth.status;
  const url = status === "pending" && !busy ? safeConnectorAuthorizationUrl(auth.session?.authorizationUrl) : null;
  const deadline = connectorAuthDeadline(auth.session);
  const confirmable = status === "delegated" || item.authMode === "oneid" && status === "authorized";
  const refreshConnection = useCallback(async () => {
    if ((!confirmable && !tracksPreparation) || preparationRequest.current) return;
    connectionCheck.current?.abort();
    const controller = new AbortController(); connectionCheck.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 20_000);
    try {
      const response = await getConnectorConnection(item.id, controller.signal);
      if (connectionCheck.current !== controller || controller.signal.aborted) return;
      const connection = readConnectorConnection(response.data, item.id);
      if (confirmable) setConfigured(connection.configured);
      if (tracksPreparation) setPreparation(connection.preparation?.status ?? "pending");
    } catch {
      if (connectionCheck.current === controller) {
        if (confirmable) setConfigured(null);
        if (tracksPreparation) setPreparation("unknown");
      }
    } finally { window.clearTimeout(timeout); if (connectionCheck.current === controller) connectionCheck.current = null; }
  }, [item.id, confirmable, tracksPreparation]);
  useEffect(() => {
    if (!auth.checking) void refreshConnection();
    const onVisible = () => { if (document.visibilityState === "visible") void refreshConnection(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { document.removeEventListener("visibilitychange", onVisible); connectionCheck.current?.abort(); connectionCheck.current = null; };
  }, [refreshConnection, item, auth.session, auth.checking]);
  useEffect(() => {
    if (preparation !== "preparing" || auth.checking) return;
    const interval = window.setInterval(() => {
      if (!connectionCheck.current && document.visibilityState === "visible") void refreshConnection();
    }, 2_000);
    return () => window.clearInterval(interval);
  }, [auth.checking, preparation, refreshConnection]);
  const startPreparation = async () => {
    if (busy || preparationRequest.current) return;
    const controller = new AbortController();
    preparationRequest.current = controller;
    connectionCheck.current?.abort();
    connectionCheck.current = null;
    setStartingPreparation(true);
    setPreparationRequestError(false);
    const timeout = window.setTimeout(() => controller.abort(), 20_000);
    try {
      await prepareConnector(item.id, controller.signal);
    } catch {
      if (preparationRequest.current === controller) setPreparationRequestError(true);
    } finally {
      window.clearTimeout(timeout);
      if (preparationRequest.current === controller) {
        preparationRequest.current = null;
        setStartingPreparation(false);
        void refreshConnection();
      }
    }
  };
  const errorText = auth.error instanceof ApiError && [401, 403, 404, 405].includes(auth.error.status || 0)
    ? t(`connectors.auth.error.${auth.error.status}`)
    : auth.error?.message.startsWith("connectors.auth.error.") || auth.error?.message.startsWith("connectors.chat.") ? t(auth.error.message) : auth.error?.message;
  const resetCredentials = async () => {
    if (busy || readOnly || !credentialSchema || credentialResetScope.current) return;
    const controller = new AbortController(); credentialResetScope.current = controller;
    try {
      const cleared = await auth.logout();
      if (!cleared || controller.signal.aborted || credentialResetScope.current !== controller) return;
      setConfirmCredentialReset(false);
      setCredentialsOpen(true);
    } finally { if (credentialResetScope.current === controller) credentialResetScope.current = null; }
  };

  return <section className={styles.group} aria-label={t("connectors.auth.title")}>
    <div className={styles.toolbar}>
      <h3>{t("connectors.auth.title")}</h3>
      <UiTag role="status" tone={status === "authorized" ? "accent" : ["failed", "expired"].includes(status) || auth.error ? "danger" : "muted"}>{t(status === "unknown" ? auth.error ? "connectors.auth.checkFailed" : "connectors.auth.checking" : `connectors.auth.status.${status}`)}</UiTag>
    </div>
    <p>{t(item.authMode === "token" ? "connectors.auth.token" : status === "unknown" ? auth.error ? "connectors.auth.checkFailedHint" : "connectors.auth.checkingHint" : item.authMode === "oneid" ? "connectors.auth.oneid" : `connectors.auth.description.${status}`)}</p>
    {tracksPreparation && <div className={styles.stack}>
      <div className={styles.authActions}>
        <span role="status" className={styles.hint}>{t(`connectors.preparation.${preparation}`)}</span>
        {!readOnly && ["pending", "failed", "canceled"].includes(preparation) && (
          <UiButton size="sm" variant="secondary" disabled={busy} loading={startingPreparation} onClick={() => void startPreparation()}>
            {t(preparation === "pending" ? "connectors.preparation.start" : "connectors.preparation.retry")}
          </UiButton>
        )}
      </div>
      {preparationRequestError && preparation !== "ready" && preparation !== "preparing" && <p role="alert" className={styles.error}>{t("connectors.preparation.requestError")}</p>}
    </div>}
    {item.hasNative && <p className={styles.hint}>{t(item.id === "builtin.computer-control"
      ? "connectors.native.computerHint" : "connectors.native.hint")}</p>}
    {(auth.session?.pendingVerification || status === "pending_verification") && <p className={styles.notice} role="status">{t("connectors.credentials.pending")}</p>}
    {checkable && <>
      {interactive && <p className={styles.hint}>{t("connectors.auth.shared")}</p>}
      {item.authMode === "mcp" && <p className={styles.notice}>{t("connectors.auth.localCallback")}</p>}
      {item.hasMcp && <p className={styles.hint}>{t("connectors.auth.mcpAvailability")}</p>}
      {item.authMode !== "token" && auth.session?.message && ["failed", "setup_required", "canceled", "expired"].includes(status) && <p className={styles.hint}>{auth.session.message}</p>}
      {errorText && <div className={styles.error} role="alert">{item.authMode === "token" ? t(auth.error?.message === "connectors.credentials.clearFailed" ? "connectors.credentials.clearFailed" : "connectors.credentials.checkFailed") : <>{t("connectors.auth.error.prefix")} {errorText}</>}</div>}
      {status === "pending" && auth.session?.authorizationUrl && !safeConnectorAuthorizationUrl(auth.session.authorizationUrl) && <p className={styles.error} role="alert">{t("connectors.auth.error.url")}</p>}
      {active && deadline !== null && status !== "expired" && <p className={styles.hint}>{t("connectors.auth.expires", { time: new Date(deadline).toLocaleString(locale) })}</p>}
      {status === "pending" && !busy && auth.session?.userCode && <p className={styles.notice} role="status">{t("connectors.auth.userCode", { code: auth.session.userCode })}</p>}
      {status === "pending" && !busy && !auth.session?.authorizationUrl && <p className={styles.hint}>{t("connectors.auth.cliOpensBrowser")}</p>}
      {url && <div className={styles.stack}>
        <div className={styles.authActions}>
          {auth.session?.authBrowser === "embedded" ? <UiButton size="sm" variant="primary" onClick={auth.openBrowser}>{t("connectors.auth.open")}</UiButton> : <a className="ui-btn ui-btn-primary ui-btn-sm" href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"><MaterialIcon name="open_in_new" />{t("connectors.auth.open")}</a>}
        </div>
        <p className={styles.hint}>{t(auth.session?.authBrowser === "embedded" ? "connectors.auth.embedHint" : "connectors.auth.openHint")}</p>
      </div>}
      {interactive && !readOnly && <div className={styles.authActions}>
        {interactive && !readOnly && !active && ["unauthorized", "setup_required", "failed", "canceled", "expired"].includes(status) && <UiButton size="sm" variant="primary" disabled={busy} loading={auth.operation === "start"} onClick={() => void auth.start()}>{t(["failed", "canceled", "expired"].includes(status) ? "connectors.auth.retry" : "connectors.auth.login")}</UiButton>}
        {interactive && !readOnly && active && status === "expired" && <UiButton size="sm" variant="primary" disabled={busy} onClick={() => void auth.start()}>{t("connectors.auth.retry")}</UiButton>}
        {auth.operation === "start" && <UiButton size="sm" loading disabled>{t("connectors.auth.starting")}</UiButton>}
        {auth.preparingDependency && <UiButton size="sm" disabled={disabled || auth.operation === "cancel"} onClick={() => void auth.cancel()}>{t("connectors.auth.cancelPreparation")}</UiButton>}
        {interactive && !readOnly && active && <UiButton size="sm" disabled={busy} loading={auth.operation === "cancel"} onClick={() => void auth.cancel()}>{t("connectors.auth.cancel")}</UiButton>}
        {interactive && !readOnly && status === "authorized" && !confirmLogout && <UiButton size="sm" disabled={busy} onClick={() => setConfirmLogout(true)}>{t("connectors.auth.logout")}</UiButton>}
      </div>}
      {confirmable && configured !== true && <div className={styles.authActions}>
        <UiButton size="sm" loading={confirmingConnection} disabled={busy || confirmingConnection} onClick={() => {
          if (connectionScope.current) return;
          connectionCheck.current?.abort(); connectionCheck.current = null;
          const controller = new AbortController(); connectionScope.current = controller; setConfirmingConnection(true); setConnectionError(false);
          const timeout = window.setTimeout(() => controller.abort(), 20_000);
          void connectConnector(item.id, controller.signal).then(response => {
            if (connectionScope.current !== controller || controller.signal.aborted) return;
            const confirmed = readConnectorAuthSession(response.data, item.id);
            if (!["authorized", "delegated"].includes(confirmed.status)) throw new Error("Connection was not confirmed");
            message.success(t("connectors.auth.confirmConnectionSuccess"));
            onCredentialsChange?.(); void auth.refresh(); void refreshConnection();
          }).catch(() => { if (connectionScope.current === controller) setConnectionError(true); }).finally(() => {
            window.clearTimeout(timeout);
            if (connectionScope.current === controller) { connectionScope.current = null; setConfirmingConnection(false); }
          });
        }}>{t("connectors.auth.confirmConnection")}</UiButton>
      </div>}
      {connectionError && <p className={styles.error} role="alert">{t("connectors.chat.configurationRequired")}</p>}
      {interactive && confirmLogout && status === "authorized" && <div className={styles.notice}>
        <p>{t("connectors.auth.logoutConfirm")}</p>
        <div className={styles.actions}>
          <UiButton size="sm" variant="secondary" color="danger" disabled={busy} loading={auth.operation === "logout"} onClick={() => { setConfirmLogout(false); void auth.logout(); }}>{t("connectors.auth.logoutConfirmAction")}</UiButton>
          <UiButton size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmLogout(false)}>{t("connectors.auth.keepLogin")}</UiButton>
        </div>
      </div>}
    </>}
    {item.authMode === "token" && !readOnly && !credentialSchema && <p className={styles.error} role="alert">{t("connectors.credentials.schemaInvalid")}</p>}
    {item.authMode === "token" && !readOnly && (confirmCredentialReset && credentialSchema ? <div className={styles.notice}>
      <p>{t("connectors.credentials.clearConfirm")}</p>
      <div className={styles.actions}>
        <UiButton size="sm" variant="secondary" color="danger" disabled={busy} loading={auth.operation === "logout"} onClick={() => void resetCredentials()}>{t("connectors.credentials.clearAndContinue")}</UiButton>
        <UiButton size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmCredentialReset(false)}>{t("connectors.import.cancel")}</UiButton>
      </div>
    </div> : <div><UiButton size="sm" disabled={busy || auth.checking || !credentialSchema} onClick={() => setConfirmCredentialReset(true)}>{t("connectors.credentials.rebind")}</UiButton></div>)}
    {credentialsOpen && <ConnectorCredentialsDialog key={`${item.id}/${item.version}`} item={item} onClose={() => setCredentialsOpen(false)} onSaved={() => { onCredentialsChange?.(); void auth.refresh(); }} />}
  </section>;
}
