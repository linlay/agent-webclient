import React from "react";
import { App as AntdApp, Button, Dropdown, Tooltip, type MenuProps } from "antd";
import type { useEngineSession } from "@/features/composer/hooks/useEngineSession";
import type { ConfigChoice } from "@/shared/data/api/dto/agentEngine";
import { useI18n } from "@/shared/i18n";

import { ComposerSettingsMenu } from "./ComposerSettingsMenu";
import { EngineLoginDialog } from "./EngineLoginDialog";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { needsModelChoice, sessionOptions, type SessionSelect } from "../lib/engineSession";

import styles from "./EngineSessionControls.module.css";

interface EngineSessionControlsProps {
  session: ReturnType<typeof useEngineSession>;
  engineId: string;
  running: boolean;
  themeMode: string;
  compact?: boolean;
  disabled?: boolean;
}

export function EngineSessionControls(props: EngineSessionControlsProps) {
  const { session, running, compact = false, disabled = false } = props;
  const { t } = useI18n();
  const locked =
    disabled || session.busy || running || Boolean(session.error) || session.auth?.state === "authenticating";
  return (
    <div aria-label={t("acp.session")} className="query-settings-controls tw:inline-flex tw:min-w-0 tw:items-center">
      {(session.previewLoading && !session.prepared && !running) ||
      (session.busy && !(running && session.prepared)) ||
      session.error ||
      (session.auth && session.auth.state !== "authenticated") ? (
        <EngineSessionNotice {...props} />
      ) : (
        <EngineSettings session={session} locked={locked} compact={compact} />
      )}
    </div>
  );
}

export function EngineSessionNotice({ session, engineId, running, themeMode, disabled }: EngineSessionControlsProps) {
  const { t } = useI18n();
  const errors: Record<string, string> = {
    auth_required: t("acp.authRequired"),
    account_read_timeout: t("acp.accountReadTimeoutHint"),
    interaction_required: t("acp.interactionRequired"),
    desktop_required: t("acp.desktopRequired"),
    invalid_config_selection: t("acp.configInvalid"),
    session_configuration_stale: t("acp.configStale"),
    session_restore_failed: t("acp.restoreFailed"),
    engine_busy: t("acp.busy"),
    dependency_missing: t("acp.dependencyMissing"),
  };
  const locked = disabled || session.busy || running || session.auth?.state === "authenticating";
  const operationId = session.auth?.authOperationId;
  const loadingConfig = session.previewLoading && !session.prepared && !running && !session.error;

  if (!loadingConfig && !session.error && !session.busy && (!session.auth || session.auth.state === "authenticated"))
    return null;

  const authenticating = session.auth?.state === "authenticating";
  const pending = session.busy || authenticating || loadingConfig;
  const needsAuth = session.error === "auth_required" || (!session.error && session.auth?.state === "required");
  const retryRefresh = needsAuth || session.refreshFailed;
  const detail = authenticating
    ? t("acp.authenticating")
    : session.busy
      ? t("acp.preparing")
      : needsAuth
        ? t("acp.authRequired")
        : loadingConfig
          ? t("acp.loadingConfig")
          : errors[session.error] || t("acp.unavailable");
  const label = authenticating
    ? t("acp.waitingForLogin")
    : session.busy
      ? t("acp.connecting")
      : needsAuth
        ? t("acp.signInRequired")
        : loadingConfig
          ? t("acp.loadingConfig")
          : session.error === "account_read_timeout"
            ? t("acp.accountReadTimeout")
            : t("acp.connectionFailed");

  return (
    <section aria-label={t("acp.session")} className={styles.notice}>
      <Tooltip title={detail}>
        <span
          key={pending ? "pending" : "error"}
          role={pending ? "status" : "alert"}
          aria-label={detail}
          className={`${styles.status} ${pending ? styles.pending : ""}`}
        >
          <MaterialIcon
            name={pending ? "progress_activity" : "info"}
            className={pending ? styles.spinner : styles.icon}
          />
          <span className={styles.label}>{label}</span>
        </span>
      </Tooltip>
      {session.error && !locked && (
        <Button
          type="text"
          size="small"
          disabled={!engineId}
          onClick={() => void (retryRefresh ? session.refreshAuth() : session.prepare())}
        >
          {retryRefresh ? t("acp.refreshLocalConfig") : t("acp.retry")}
        </Button>
      )}
      {session.auth && session.auth.state !== "authenticated" && !authenticating && (
        <Dropdown
          trigger={["click"]}
          disabled={locked}
          menu={{
            items: session.auth.methods.map((method) => ({
              key: method.id,
              label: method.name,
              disabled: !method.available,
              title: method.available ? method.name : t("acp.methodUnavailable"),
            })),
            onClick: ({ key }) => {
              if (!locked) void session.startAuth(key);
            },
          }}
        >
          <Button type="text" size="small" disabled={locked || !session.auth.methods.length}>
            {t("acp.login")}
          </Button>
        </Dropdown>
      )}
      {operationId && (
        <Button type="text" size="small" disabled={session.busy} onClick={() => void session.cancelAuth()}>
          {t("acp.cancel")}
        </Button>
      )}
      {session.terminal && operationId && (
        <EngineLoginDialog
          key={operationId}
          operationId={operationId}
          engineId={engineId}
          themeMode={themeMode}
          busy={session.busy}
          onCancel={() => void session.cancelAuth()}
        />
      )}
    </section>
  );
}

function selectedLabel(option: SessionSelect): string {
  return option.choices.find((choice) => choice.value === option.currentValue)?.name || option.currentValue;
}

function EngineSettings({
  session,
  locked,
  compact,
}: {
  session: ReturnType<typeof useEngineSession>;
  locked: boolean;
  compact: boolean;
}) {
  const { t } = useI18n();
  const { modal } = AntdApp.useApp();
  const confirmation = React.useRef<{ destroy: () => void }>();
  React.useEffect(() => () => {
    confirmation.current?.destroy();
    confirmation.current = undefined;
  }, [session.prepared, locked]);
  const options = sessionOptions(session.prepared);
  const modes = options.filter((option) => option.category === "mode");
  const models = options.filter((option) => option.category === "model" || option.category === "thought_level");
  const chooseModel = models.some(needsModelChoice);
  const unavailable = models.find(option => option.category === "model" && option.unavailableModel)?.unavailableModel;
  function select(id: string, choice: ConfigChoice) {
    if (locked || confirmation.current) return;
    if (!choice.requiresConfirmation) {
      void session.configure(id, choice.value);
      return;
    }
    const dialog = modal.confirm({
      title: t("acp.confirmPermissionTitle", { name: choice.name }),
      content: t("acp.confirmPermissionHint"),
      centered: true,
      okText: t("acp.confirmPermission"),
      okButtonProps: { danger: true },
      cancelText: t("acp.cancel"),
      autoFocusButton: "cancel",
      onOk: () => {
        if (confirmation.current !== dialog) return;
        confirmation.current = undefined;
        void session.configure(id, choice.value, true);
      },
      onCancel: () => { confirmation.current = undefined; },
    });
    confirmation.current = dialog;
  }
  const menu = (items: SessionSelect[]): MenuProps => ({
    items: items.map((option) => ({
      key: option.id,
      type: "group",
      label: option.name,
      children: option.choices.map((choice) => ({
        key: JSON.stringify([option.id, choice.value]),
        label: choice.group ? `${choice.group} / ${choice.name}` : choice.name,
        extra: choice.value === option.currentValue ? <MaterialIcon name="check" /> : null,
        onClick: () => select(option.id, choice),
      })),
    })),
  });
  const withRefresh = (items: SessionSelect[]): MenuProps => ({
    items: [
      ...(menu(items).items || []),
      ...(items.length ? [{ type: "divider" as const }] : []),
      unavailable ? {
        key: "unavailable-model",
        disabled: true,
        label: <span className={styles.modelHint}>
          {unavailable.minVersion
            ? t("acp.modelRequiresUpdate", { model: unavailable.value, version: unavailable.minVersion })
            : t("acp.modelNotListed", { model: unavailable.value })}
          {unavailable.cliVersion && " " + t("acp.currentCliVersion", { version: unavailable.cliVersion })}
        </span>,
      } : null,
      {
        key: "refresh-local-config",
        label: t("acp.refreshLocalConfig"),
        onClick: () => {
          if (!locked) void session.refreshAuth();
        },
      },
    ],
  });
  return (
    <>
      {modes.map((option) => (
        <ComposerSettingsMenu
          key={option.id}
          icon="tune"
          showIcon
          compact={compact}
          disabled={locked}
          label={<span>{selectedLabel(option)}</span>}
          title={`${option.name}: ${selectedLabel(option)}`}
          menu={menu([option])}
        />
      ))}
      {models.length > 0 && (
        <ComposerSettingsMenu
          icon="brain"
          compact={compact}
          disabled={locked}
          label={<span>{chooseModel ? t("acp.chooseModel") : models.map(selectedLabel).join(" · ")}</span>}
          title={chooseModel ? t("acp.chooseModel") : models.map((option) => `${option.name}: ${selectedLabel(option)}`).join(" · ")}
          menu={withRefresh(models)}
        />
      )}
      {models.length === 0 && (
        <ComposerSettingsMenu
          icon="settings"
          compact={compact}
          disabled={locked}
          label={<span>{t("acp.moreSettings")}</span>}
          title={t("acp.moreSettings")}
          menu={withRefresh([])}
        />
      )}
    </>
  );
}
