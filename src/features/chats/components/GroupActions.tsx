import { useEffect, useState } from "react";
import { Button, Popconfirm, Popover, Typography } from "antd";
import { groupChats, type GroupAgentOption } from "@/shared/data/api/requests/groupChats";
import { useI18n } from "@/shared/i18n";
import { useAppMessage } from "@/shared/ui/useAppMessage";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import type { ActiveGroup } from "../hooks/useGroupChat";
import { refreshGroups } from "./GroupChats";
import styles from "./GroupChats.module.css";

export function GroupActions({ group, mobile }: { group: ActiveGroup; mobile?: boolean }) {
  const { room, user, canMention, onExit, members } = group;
  const id = room.chatId;
  const owner = user === room.ownerId;
  const { t } = useI18n();
  const toast = useAppMessage();
  const [invite, setInvite] = useState("");
  const [inviting, setInviting] = useState(false);
  useEffect(() => setInvite(""), [members.length]);
  const [options, setOptions] = useState<GroupAgentOption[]>();
  const [adding, setAdding] = useState(false);
  const agents = new Set(members.map(member => member.agentKey));
  async function showOptions() {
    if (options) {
      setOptions(undefined);
      return;
    }
    setAdding(true);
    try {
      setOptions((await groupChats.agentOptions(id)).data);
    } catch {
      toast.error(t("groupChats.failure"));
    } finally {
      setAdding(false);
    }
  }
  async function addAgent(option: GroupAgentOption) {
    setAdding(true);
    try {
      await groupChats.addAgent(id, option);
      setOptions(undefined);
      refreshGroups();
    } catch {
      toast.warning(t("groupChats.agentUnavailable"));
    } finally {
      setAdding(false);
    }
  }
  if (!user) return null;
  const memberList = (
    <div className={styles.members}>
      {members.map((m) => (
        <div className={styles.actions} key={m.id}>
          <Typography.Text ellipsis>
            {m.agentKey && <strong className={styles.agent}>{t("groupChats.agent")} </strong>}
            {m.id === user ? t("groupChats.you") : m.name}
          </Typography.Text>
          {m.id !== room.ownerId && (owner || m.id === user || m.providerId === user) && (
            <Popconfirm
              title={t(owner || m.agentKey ? "groupChats.confirm" : "groupChats.confirmLeave")}
              onConfirm={async () => {
                try {
                  await groupChats.remove(id, m.id);
                  setInvite("");
                  if (m.id === user) onExit();
                  else refreshGroups();
                } catch {
                  toast.error(t("groupChats.failure"));
                }
              }}
            >
              <Button size="small" type="text" danger>
                {t(owner || m.agentKey ? "groupChats.remove" : "groupChats.leave")}
              </Button>
            </Popconfirm>
          )}
        </div>
      ))}
      {canMention && (
        <Button size="small" loading={adding} onClick={showOptions}>
          {t(options ? "groupChats.cancelAddAgent" : "groupChats.addAgent")}
        </Button>
      )}
      {options && (
        <>
          <small>{t(options.length ? "groupChats.addInfo" : "groupChats.noOptions")}</small>
          {options.map((option) => (
            <button
              className={styles.row}
              key={JSON.stringify([option.deviceId, option.key])}
              disabled={adding || agents.has(option.key)}
              type="button"
              onClick={() => void addAgent(option)}
            >
              <Typography.Text ellipsis>{option.name}</Typography.Text>
              <small>{option.deviceName || option.deviceId || t("groupChats.cloudBot")}</small>
            </button>
          ))}
        </>
      )}
    </div>
  );
  return (
    <div className={styles.actions}>
      <Popover trigger="click" placement="bottomRight" content={memberList}>
        <button className={styles.memberButton} type="button" aria-label={t("groupChats.members") + " · " + members.length}>
          <MaterialIcon name="agent_group" /> {!mobile && t("groupChats.members") + " · "}{members.length}
        </button>
      </Popover>
      {owner && (
        <Popover open={Boolean(invite)} onOpenChange={open => { if (!open) setInvite(""); }}
          trigger="click" placement="bottomRight" content={
            <div className={styles.code}>
              <Typography.Text copyable={{ text: invite, tooltips: [t("groupChats.copy"), null] }} code>
                {invite}
              </Typography.Text>
              <small>{t("groupChats.note")}</small>
            </div>
          }>
          <Button size="small" aria-label={t(invite ? "groupChats.hideInvite" : "groupChats.invite")} loading={inviting} onClick={async () => {
            if (invite) { setInvite(""); return; }
            setInviting(true);
            try {
              setInvite((await groupChats.invite(id)).data.invite);
            } catch {
              toast.error(t("groupChats.failure"));
            } finally {
              setInviting(false);
            }
          }}>
            {mobile ? <MaterialIcon name="add" /> : t(invite ? "groupChats.hideInvite" : "groupChats.invite")}
          </Button>
        </Popover>
      )}
    </div>
  );
}
