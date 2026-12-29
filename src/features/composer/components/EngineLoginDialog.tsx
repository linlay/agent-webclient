import React, { useEffect, useRef, useState } from "react";
import { Button, Modal } from "antd";
import { TerminalPane } from "@/features/terminal/components/TerminalPane";
import { resolveTerminalTheme } from "@/features/terminal/lib/terminalTheme";
import { useI18n } from "@/shared/i18n";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { copyWebText } from "@/shared/utils/webClipboard";
import styles from "./EngineSessionControls.module.css";

const terminalAvailable = { supported: true } as const;
const ignoreSessionChange = () => {};

function deviceLogin(text: string) {
  // Only promote a complete device prompt. Leave other login flows to the CLI.
  if (!/Waiting for authorization to complete(?:…|\.\.\.)$/i.test(text)) return null;
  const links = [...text.matchAll(/^Opening browser for .*device login: *(https:\/\/\S+)$/gim)];
  const codes = [...text.matchAll(/\benter code: *([A-Z0-9-]{6,16})$/gim)];
  if (links.length !== 1 || codes.length !== 1) return null;
  const address = links[0][1];
  const code = codes[0][1];
  if (address.includes("\\")) return null;
  try {
    const url = new URL(address);
    if (url.username || url.password || url.hash || url.search !== "?user_code=" + code) return null;
    return { url: url.href, host: url.host, code };
  } catch {
    return null;
  }
}

function DeviceCode({ code }: { code: string }) {
  const { t } = useI18n();
  const [feedback, setFeedback] = useState<"copied" | "failed" | null>(null);
  useEffect(() => {
    if (feedback !== "copied") return;
    const timer = window.setTimeout(() => setFeedback(null), 1800);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  async function copy() {
    try {
      await copyWebText(code);
      setFeedback("copied");
    } catch {
      setFeedback("failed");
    }
  }

  return (
    <>
      <div className={styles.deviceCode}>
        <code>{code}</code>
        <Button type="text" onClick={copy}>
          <MaterialIcon name={feedback === "copied" ? "check" : "content_copy"} />
          <span aria-live="polite">{feedback === "copied" ? t("acp.deviceCodeCopied") : t("acp.copyDeviceCode")}</span>
        </Button>
      </div>
      {feedback === "failed" && <div role="alert">{t("acp.deviceCodeCopyFailed")}</div>}
    </>
  );
}

interface EngineLoginDialogProps {
  operationId: string;
  engineId: string;
  themeMode: string;
  busy: boolean;
  onCancel: () => void;
}

export function EngineLoginDialog({ operationId, engineId, themeMode, busy, onCancel }: EngineLoginDialogProps) {
  const { t } = useI18n();
  const [device, setDevice] = useState<ReturnType<typeof deviceLogin>>();
  const heading = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const showTerminal = device === null || expanded;

  // Some CLIs wait for input without printing a prompt.
  useEffect(() => {
    if (device !== undefined) return;
    const timer = window.setTimeout(() => setDevice(null), 1000);
    return () => window.clearTimeout(timer);
  }, [device]);

  useEffect(() => {
    if (device?.url) heading.current?.focus();
  }, [device?.url]);

  return (
    <Modal
      open centered width={448}
      className={styles.login}
      maskClosable={false}
      closable={!busy}
      onCancel={onCancel}
      footer={
        <div className={styles.actions}>
          {device && (
            <Button type="text" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              <MaterialIcon name={expanded ? "keyboard_arrow_up" : "keyboard_arrow_right"} />
              {t("acp.terminalDetails")}
            </Button>
          )}
          <Button disabled={busy} onClick={onCancel}>{t("acp.cancelLogin")}</Button>
          {device && (
            <Button type="primary" href={device.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
              {t("acp.openAuthorization")}<MaterialIcon name="open_in_new" />
            </Button>
          )}
        </div>
      }
      title={
        <div className={styles.heading} ref={heading} tabIndex={-1}>
          <span className={styles.badge}><MaterialIcon name={device ? "verified_user" : "terminal"} /></span>
          <span>{device ? t("acp.authorizeInBrowser") : t("acp.login")}</span>
        </div>
      }
    >
      <div className={styles.loginBody}>
        {device ? (
          <>
            <p className={styles.instructions}>
              {t("acp.deviceLoginHint", { host: device.host })}
            </p>
            <DeviceCode key={device.code} code={device.code} />
          </>
        ) : device === null && <p className={styles.instructions}>{t("acp.terminalLoginHint")}</p>}
        {device !== null && (
          <div role="status" className={styles.waiting}>
            <MaterialIcon name="progress_activity" className={styles.spinner} />
            {device ? t("acp.waitingForAuthorization") : t("acp.startingLogin")}
          </div>
        )}
        <div aria-hidden={!showTerminal} className={styles.terminalFrame} style={{ background: resolveTerminalTheme(themeMode).background }}>
          <div className={styles.terminalViewport}>
            <TerminalPane
              tabId={operationId}
              agentKey={engineId}
              terminalKey={"auth-" + operationId}
              availability={terminalAvailable}
              isActive={showTerminal}
              themeMode={themeMode}
              onSessionChange={ignoreSessionChange}
              onScreenText={(text) => {
                if (text || device) setDevice(deviceLogin(text));
              }}
            />
          </div>
        </div>
      </div>
    </Modal>
  );
}
