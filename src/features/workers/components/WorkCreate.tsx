import { useEffect, useRef, useState } from "react";
import { Dropdown, Input, Modal, Select, type MenuProps } from "antd";
import { useGroupWorkspace } from "@/features/chats/components/GroupChatContext";
import { refreshGroups } from "@/features/chats/components/GroupChats";
import { isGatewayBackendMode } from "@/shared/config/backendMode";
import { createManagedBot, loadBotCreationModels } from "@/features/agents/lib/agentOperations";
import type { AgentCreationDefaultsResponse } from "@/shared/data/api/dto/agents";
import { groupChats } from "@/shared/data/api/requests/groupChats";
import { useI18n } from "@/shared/i18n";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { UiButton } from "@/shared/ui/UiButton";
import { useAppMessage } from "@/shared/ui/useAppMessage";
import styles from "./SidebarAgentNavigation.module.css";

type Action = "bot" | "create" | "join";
const labels = { bot: "work.createBot", create: "groupChats.create", join: "groupChats.join" };

export function WorkCreate({ onBotCreated, onNavigate }: {
  onBotCreated?: (agentKey: string) => Promise<void>;
  onNavigate: () => void;
}) {
  const groups = useGroupWorkspace();
  const { t } = useI18n();
  const toast = useAppMessage();
  const [action, setAction] = useState<Action>();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [models, setModels] = useState<AgentCreationDefaultsResponse["models"]>([]);
  const [model, setModel] = useState("");
  const [error, setError] = useState("");
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  useEffect(() => {
    if (action !== "bot") return;
    let stale = false;
    loadBotCreationModels().then(data => {
      if (stale) return;
      if (!data) {
        setError(t("work.botUnavailable"));
        return;
      }
      setModels(data.models);
      setModel(data.selected);
    }).catch(() => { if (!stale) setError(t("work.botUnavailable")); });
    return () => { stale = true; };
  }, [action, t]);

  const items: MenuProps["items"] = [];
  if (onBotCreated && !isGatewayBackendMode()) {
    items.push({ key: "bot", label: t(labels.bot), icon: <MaterialIcon name="smart_toy" /> });
  }
  if (groups?.user != null) {
    items.push({ key: "create", label: t(labels.create), icon: <MaterialIcon name="agent_group" />, disabled: !groups.user },
      { key: "join", label: t(labels.join), icon: <MaterialIcon name="person_search" />, disabled: !groups.user });
  }
  if (!items.length) return null;
  const field = t(action === "bot" ? "agentConsole.field.name" : action === "join" ? "groupChats.code" : "groupChats.name");
  const disabled = !value.trim() || (action === "bot" && !model);
  async function submit() {
    if (!action || busy || disabled) return;
    setBusy(true);
    setError("");
    try {
      if (action === "bot") {
        const key = await createManagedBot(value, model);
        if (!active.current) return;
        // A list refresh failure must not offer a second create for the same bot.
        setAction(undefined);
        try {
          await onBotCreated?.(key);
        } catch {
          toast.warning(t("work.botCreated"));
          window.dispatchEvent(new CustomEvent("agent:refresh-worker-data"));
          return;
        }
      } else {
        if (!groups?.user) return;
        const { data } = await groupChats[action](value.trim());
        if (!active.current) return;
        groups.select(data.chatId);
        refreshGroups();
        setAction(undefined);
      }
      onNavigate();
    } catch (err) {
      setError(action === "bot" ? t("work.botFailed") :
        t(action === "join" && (err as { status?: number }).status === 404 ? "groupChats.invalid" : "groupChats.failure"));
    } finally {
      setBusy(false);
    }
  }
  return <>
    <Dropdown trigger={["click"]} menu={{ items, onClick: ({ key }) => {
      setValue("");
      setError("");
      setModel("");
      setModels([]);
      setAction(key as Action);
    } }}>
      <UiButton size="sm" variant="ghost" iconOnly className={styles.iconButton}
        aria-label={t("work.add")} title={t("work.add")}><MaterialIcon name="add" /></UiButton>
    </Dropdown>
    {action && <Modal open width={400} title={t(labels[action])} okText={t(labels[action])}
      okButtonProps={{ disabled }} cancelText={t("chatActions.cancel")} confirmLoading={busy}
      onCancel={() => { if (!busy) setAction(undefined); }} onOk={() => void submit()}>
      <div className="tw:flex tw:flex-col tw:gap-3">
        <Input autoFocus disabled={busy} value={value} placeholder={field} aria-label={field}
          onChange={event => setValue(event.target.value)} onPressEnter={event => { if (!event.nativeEvent.isComposing) void submit(); }} />
        {action === "bot" && <>
          <Select aria-label={t("agentConsole.section.model")} disabled={busy || !models.length} loading={!models.length && !error}
            options={models.map(item => ({ label: item.name || item.key, value: item.key }))} value={model || undefined} onChange={setModel} />
          <small>{t("work.botDefaults")}</small>
        </>}
        {action === "join" && <small>{t("groupChats.joinNote")}</small>}
        {action === "create" && <small>{t("work.inviteLater")}</small>}
        {error && <span role="alert" className="tw:text-danger">{error}</span>}
      </div>
    </Modal>}
  </>;
}
