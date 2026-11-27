import React, { useEffect, useState } from "react";
import { Button, Modal, Result, Spin } from "antd";
import { handleFinalUnauthorized } from "@/shared/data/auth/authCoordinator";
import {
  type GatewayBotState,
  type GatewayBotAction,
  GatewaySessionError,
  requestGatewayBot,
} from "@/shared/data/auth/gatewaySession";
import { useI18n } from "@/shared/i18n";

const statusTitle = {
  ready: "auth.bot.ready",
  unassigned: "auth.bot.unassigned",
  pending_claim: "auth.bot.pendingClaim",
  preparing: "auth.bot.preparing",
  failed: "auth.bot.failed",
  stopping: "auth.bot.stopping",
  stopped: "auth.bot.stopped",
  deleting: "auth.bot.deleting",
  deleted: "auth.bot.deleted",
  unavailable: "auth.bot.unavailable",
} as const;

export const GatewayBotBoundary: React.FC<{ csrfToken: string; children: React.ReactNode }> = ({
  csrfToken, children,
}) => {
  const { t } = useI18n();
  const [bot, setBot] = useState<GatewayBotState | null>(null);
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState({ action: "open" as GatewayBotAction });

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const check = async (action: GatewayBotAction) => {
      let delay = 10_000;
      try {
        if (action === "status" && document.visibilityState === "hidden") return;
        const state = await requestGatewayBot(action, csrfToken, controller.signal);
        if (controller.signal.aborted) return;
        setBot(state);
        setFailed(false);
        if (state.status === "ready") setOpened(true);
        if (state.status === "preparing" || state.status === "stopping" || state.status === "deleting") {
          delay = 2_000;
        }
      } catch (error: unknown) {
        if (controller.signal.aborted) return;
        if (error instanceof GatewaySessionError && error.status === 401) {
          handleFinalUnauthorized("json");
          return;
        }
        setFailed(true);
      } finally {
        if (!controller.signal.aborted) {
          setBusy(false);
          timer = setTimeout(() => void check("status"), delay);
        }
      }
    };
    void check(attempt.action);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [attempt, csrfToken]);

  const start = (action: GatewayBotAction) => {
    setBusy(true);
    setFailed(false);
    setAttempt({ action });
  };

  const action = bot?.status === "deleted" ? "reopen" : bot?.status === "unassigned" ? "open" : "status";
  const retry = failed && !bot ? attempt.action : action;
  const detail = failed ? "auth.bot.unavailable"
    : bot?.code === "no_bot_slot" ? "auth.bot.noSlot"
    : bot?.code === "provisioning_unavailable" ? "auth.bot.unavailable"
    : bot?.status === "deleted" ? "auth.bot.reopenHint"
    : undefined;
  const title = bot ? t(statusTitle[bot.status]) : t(failed ? "auth.bot.unavailable" : "auth.bot.preparing");
  const status = (
    <Result
      status={bot?.status === "failed" || failed ? "warning" : "info"}
      title={<span role="status">{!bot && !failed && <Spin size="small" />} {title}</span>}
      subTitle={detail && t(detail)}
      extra={(!busy || bot) && (
        <Button disabled={busy} onClick={() => start(retry)}>
          {t(retry === "reopen" ? "auth.bot.reopen" : retry === "open" ? "auth.bot.open" : "auth.action.retry")}
        </Button>
      )}
    />
  );
  if (!opened) return status;
  return (
    <>
      {children}
      {bot?.status !== "ready" && (
        <Modal open closable={false} keyboard={false} maskClosable={false} footer={null}>{status}</Modal>
      )}
    </>
  );
};
