import React, { useEffect, useState } from "react";
import { Alert, Input, Modal, Select } from "antd";
import { createRequestId, getMemoryFollowups, changeMemoryFollowup } from "@/shared/data";
import type { MemoryFollowup } from "@/shared/data";
import { useI18n } from "@/shared/i18n";
import { UiButton } from "@/shared/ui/UiButton";
import styles from "./MemoryConsole.module.css";

export function Followups({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const [owners, setOwners] = useState<string[]>([]);
  const [items, setItems] = useState<MemoryFollowup[]>([]);
  const [agent, setAgent] = useState("");
  const [task, setTask] = useState("");
  const [condition, setCondition] = useState("");
  const [automation, setAutomation] = useState("");
  const [date, setDate] = useState("");
  const [proof, setProof] = useState("");
  const [editing, setEditing] = useState<{ id: string; action: "confirm" | "complete" | "reschedule" }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [reload, setReload] = useState(0);
  const [id, setId] = useState(() => createRequestId("req"));
  useEffect(() => {
    let active = true;
    getMemoryFollowups().then(({data}) => {
      if (!active) return;
      const keys = data.owners.map(o => o.agentKey);
      setOwners(keys);
      setAgent(key => keys.includes(key) ? key : keys[0] || "");
      setItems(data.items.slice().reverse());
    }).catch(err => { if (active) setError(err.message); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [reload]);
  const apply = async (change: Parameters<typeof changeMemoryFollowup>[0]) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await changeMemoryFollowup(change);
      if (change.action === "create") {
        setId(createRequestId("req"));
        setTask(""); setCondition(""); setAutomation("");
      }
      setProof(""); setDate(""); setEditing(undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("memoryFiles.error"));
    } finally { setReload(n => n + 1); }
  };
  const time = <label>{t("followup.after")}<Input type="datetime-local" value={date}
    aria-label={t("followup.after")} onChange={e => setDate(e.target.value)} /></label>;
  return <Modal open title={t("followup.title")} onCancel={onClose} footer={null} width={580}>
    <p>{t("followup.hint")}</p>
    {error && <Alert type="error" message={error} />}
    {busy && <p role="status">{t("memoryFiles.loading")}</p>}
    {!busy && !owners.length && <p>{t("followup.noOwner")}</p>}
    {owners.length > 0 && !editing && <div className={styles.tracker}>
      <Select aria-label={t("followup.bot")} value={agent} onChange={setAgent}
        options={owners.map(value => ({value, label: value}))} />
      <Input aria-label={t("followup.task")} placeholder={t("followup.task")} value={task} onChange={e => setTask(e.target.value)} />
      <Input aria-label={t("followup.condition")} placeholder={t("followup.condition")} value={condition} onChange={e => setCondition(e.target.value)} />
      {time}
      <Input aria-label={t("followup.automation")} placeholder={t("followup.automation")} value={automation} onChange={e => setAutomation(e.target.value)} />
      <UiButton disabled={busy || !agent || !task.trim()} onClick={() => void apply({
        action:"create", agentKey:agent, id, task:task.trim(), revision:0, condition:condition.trim(),
        automationId:automation.trim(), notBefore: date ? Date.parse(date) : undefined,
      })}>{t("followup.create")}</UiButton>
    </div>}
    {items.map(item => {
      const target = { agentKey:item.agentKey, id:item.id, revision:item.revision };
      const waiting = item.condition && !item.proof;
      const active = item.status === "pending" || item.status === "offered";
      return <section className={styles.entry} key={item.id}>
        <strong>{item.task}</strong>
        <p>{item.agentKey} · {t("followup." + item.status)} {item.notBefore && new Date(item.notBefore).toLocaleString()} {item.automationId}</p>
        {item.condition && <p>{item.condition} · {item.proof || t("followup.waiting")}</p>}
        {item.completion && <p>{item.completion}</p>}
        {active && !editing && <>
          {([waiting ? "confirm" : "complete", "reschedule"] as const).map(action =>
            <UiButton key={action} size="sm" variant="secondary" disabled={busy}
              onClick={() => { setEditing({ id:item.id, action }); setProof(""); setDate(""); }}>{t("followup." + action)}</UiButton>)}
          <UiButton size="sm" variant="ghost" disabled={busy} onClick={() => {
            if (window.confirm(t("followup.cancelConfirm"))) void apply({ ...target, action:"cancel" });
          }}>{t("followup.cancel")}</UiButton>
        </>}
        {editing?.id === item.id && <div className={styles.tracker}>
          {editing.action === "reschedule" ? time : <Input value={proof}
            placeholder={t("followup.proof")} aria-label={t("followup.proof")} onChange={e => setProof(e.target.value)} />}
          <UiButton disabled={busy || (editing.action !== "reschedule" && !proof.trim())} onClick={() => void apply({
            ...target, action:editing.action, evidence:proof.trim(), notBefore:date ? Date.parse(date) : undefined,
          })}>{t("memoryFiles.save")}</UiButton>
          <UiButton variant="ghost" onClick={() => { setEditing(undefined); setDate(""); }}>{t("followup.back")}</UiButton>
        </div>}
      </section>;
    })}
  </Modal>;
}
