import React, { useEffect, useState } from "react";
import { Alert, Input, Modal, Tabs } from "antd";
import { getMemoryConclusions, reviseMemory, getMemoryEntries, getMemoryReviews, resolveMemoryReview } from "@/shared/data";
import type { MemoryEntry, MemoryReview, MemorySource, ReviewDecision } from "@/shared/data";
import { useI18n } from "@/shared/i18n";
import { UiButton } from "@/shared/ui/UiButton";
import styles from "./MemoryConsole.module.css";

const choices: ReviewDecision[] = ["keep-local", "adopt-a", "adopt-b", "drop-a", "drop-b"];

function Source({ source, label }: { source: MemorySource; label?: string }) {
    const { t } = useI18n();
    return <div className={styles.source}>
        <strong>{label} {source.agentKey}</strong> {source.occurredAt?.slice(0, 10)}
        <p>{source.missing ? t("memoryFiles.missingSource") : source.text}</p>
        {source.quote && <blockquote>{source.quote}</blockquote>}
    </div>;
}

export function MemorySources({ agentKey, onClose, onChanged }: { agentKey: string; onClose: () => void; onChanged: () => void }) {
    const { t } = useI18n();
    const [editing, setEditing] = useState<{ key: string; text: string }>();
    const [items, setItems] = useState<MemorySource[]>([]);
    const [entries, setEntries] = useState<MemoryEntry[]>([]);
    const [reviews, setReviews] = useState<MemoryReview[]>([]);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [busy, setBusy] = useState(true);
    const [version, setVersion] = useState(0);
    useEffect(() => {
        let active = true;
        setBusy(true);
        const load = agentKey ? getMemoryConclusions(agentKey).then(res => {
            if (active) setItems(res.data.items || []);
        }) : Promise.all([getMemoryEntries(), getMemoryReviews()]).then(([e, r]) => {
            if (!active) return;
            setEntries(e.data.entries || []);
            setReviews(r.data.items || []);
        });
        load.catch(err => { if (active) setError(err.message); })
          .finally(() => { if (active) setBusy(false); });
        return () => { active = false; };
    }, [version, agentKey]);
    const revise = async (item: MemorySource, action: "correct" | "forget") => {
        if (busy) return;
        let text: string | undefined;
        if (action === "correct") {
            text = editing?.text.trim();
            if (!text || text === item.text) return;
        } else if (!window.confirm(item.text + "\n\n" + t("memoryFiles.forgetConfirm"))) return;
        setBusy(true);
        setError("");
        setNotice("");
        try {
            await reviseMemory(item, action, text);
            setEditing(undefined);
            setNotice(t("memoryFiles.revised"));
            onChanged();
        } catch (err) {
            setError(err instanceof Error ? err.message : t("memoryFiles.error"));
        } finally {
            setVersion(n => n + 1);
        }
    };
    const decide = async (id: string, decision: ReviewDecision) => {
        if (busy || !window.confirm(t("memoryFiles.decision." + decision) + " " + t("memoryFiles.resolveConfirm"))) return;
        setBusy(true);
        setError("");
        setNotice("");
        try {
            const result = await resolveMemoryReview(id, decision);
            setNotice(t("memoryFiles.resolved"));
            if (result.data.agentErrors?.length) setError(result.data.agentErrors.map(e => e.agentKey + " · " + e.code).join(", "));
            onChanged();
        } catch (err) {
            setError(err instanceof Error ? err.message : t("memoryFiles.error"));
        } finally {
            setVersion(n => n + 1);
        }
    };
    return <Modal open onCancel={onClose} title={t(agentKey ? "memoryFiles.conclusions" : "memoryFiles.sources")} footer={null} width={640} className={styles.maintenanceModal}>
        {error && <Alert type="error" message={error} />}
        {notice && <Alert type="info" message={notice} />}
        {busy && <p role="status">{t("memoryFiles.loading")}</p>}
        {agentKey ? <>
            <p>{t("memoryFiles.scopeHint")}</p>
            {!items.length && !busy && <p>{t("memoryFiles.noEntries")}</p>}
            {items.map(item => <section className={styles.entry} key={item.key}>
                <strong>{item.kind === "project"
                    ? t("agentConsole.context.memoryProject") + " · " + (item.projectId || t("memoryFiles.localProject"))
                    : t("memoryFiles.agent")}</strong>
                <Source source={item} />
                {item.skillCandidate && <Alert type="info" message={t("memoryFiles.skillSuggestion", { count: item.verified || 0 })} />}
                {!!item.counterexamples && <p>{t("memoryFiles.counterexamples", { count: item.counterexamples })}</p>}
                {editing?.key === item.key ? <>
                    <label>{t("memoryFiles.newValue")}
                        <Input aria-label={t("memoryFiles.newValue")} value={editing.text} onChange={e => setEditing({ key:item.key, text:e.target.value })} />
                    </label>
                    <UiButton size="sm" disabled={busy || !editing.text.trim() || item.text === editing.text.trim()} onClick={() => void revise(item, "correct")}>{t("memoryFiles.save")}</UiButton>
                    <UiButton size="sm" variant="ghost" onClick={() => setEditing(undefined)}>{t("followup.back")}</UiButton>
                </> : <UiButton size="sm" disabled={busy} onClick={() => setEditing({ key:item.key, text:item.text || "" })}>{t("memoryFiles.correct")}</UiButton>}
                <UiButton size="sm" variant="secondary" disabled={busy} onClick={() => void revise(item, "forget")}>{t("memoryFiles.forget")}</UiButton>
            </section>)}
        </> : <Tabs items={[
            { key: "sources", label: t("memoryFiles.evidence"), children: <>
                {!entries.length && !busy && <p>{t("memoryFiles.noEntries")}</p>}
                {entries.map(e => <details className={styles.entry} key={e.id}>
                    <summary>{e.text} · {t("memoryFiles.state." + e.state)}</summary>
                    {e.sources.map((source, i) => <Source key={i} source={source} />)}
                </details>)}
            </> },
            { key: "reviews", label: t("memoryFiles.reviews", { count: reviews.filter(r => r.state === "open").length }), children: <>
                {!reviews.length && !busy && <p>{t("memoryFiles.noReviews")}</p>}
                {reviews.map(r => <section key={r.id} className={styles.entry}>
                    <strong>{t("memoryFiles.state." + r.state)}</strong>
                    <Source label="A" source={r.a} /><Source label="B" source={r.b} />
                    {r.decision && <p>{t("memoryFiles.decision." + r.decision)}</p>}
                    {r.state === "open" && choices.map(choice => <UiButton size="sm" key={choice} variant="secondary" disabled={busy} onClick={() => void decide(r.id, choice)}>{t("memoryFiles.decision." + choice)}</UiButton>)}
                </section>)}
            </> },
        ]} />}
    </Modal>;
}
