import { useEffect, useId, useState } from "react";
import { Input } from "antd";
import { compactSettings, type CompactLevel, type CompactSettingsResponse } from "@/shared/data";
import { UiButton } from "@/shared/ui/UiButton";
import { useI18n } from "@/shared/i18n";
import { MaterialIcon, type MaterialIconName } from "@/shared/ui/MaterialIcon";
import styles from "./CompactChooser.module.css";

const OPTIONS: ReadonlyArray<{
  level: CompactLevel;
  badge: string;
  icon: MaterialIconName;
  key: "tools" | "summary";
  label: string;
}> = [
  { level: "l1_tools", badge: "L1", icon: "build", key: "tools", label: "topNav.usage.compactTools" },
  { level: "summary", badge: "L2", icon: "subject", key: "summary", label: "topNav.usage.compactSummary" },
];

export function CompactChooserContent({ chatId, onSelect }: {
  chatId: string;
  onSelect: (level: CompactLevel, focus: string) => void;
}) {
  const { t } = useI18n();
  const descriptionId = useId();
  const [focus, setFocus] = useState("");
  const [settings, setSettings] = useState<CompactSettingsResponse>();
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState<"loading" | "ready" | "saving" | "saved" | "error">("loading");
  useEffect(() => {
    let current = true;
    compactSettings({ chatId, action: "get" }).then(({ data }) => {
      if (!current) return;
      setDraft(data.threshold);
      setSettings(data);
      setStatus("ready");
    }).catch(() => { if (current) setStatus("error"); });
    return () => { current = false; };
  }, [chatId]);

  const value = draft.trim().toLowerCase();
  const count = value.endsWith("k") ? Number(value.slice(0, -1)) * 1000 : Number(value);
  const valid = /^[1-9]\d?%$/.test(value)
    || (/^[1-9]\d*k?$/.test(value) && count < (settings?.modelWindow ?? 0));
  const changed = value !== settings?.threshold;
  const summaryTarget = settings && (settings.threshold.endsWith("%")
    ? Math.round(100 * settings.summaryTargetTokens / settings.contextWindow) + "%"
    : settings.summaryTargetTokens.toLocaleString() + " tokens");
  const saving = status === "saving";
  const save = async (reset: boolean) => {
    if (!settings || saving || (!reset && (!valid || !changed))) return;
    const modelKey = settings.modelKey;
    setStatus("saving");
    try {
      const { data } = await compactSettings(reset
        ? { chatId, modelKey, action: "reset" }
        : { chatId, modelKey, action: "set", threshold: value });
      setDraft(data.threshold);
      setSettings(data);
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  };

  return (
    <div className={styles.content}>
      <p className={styles.intro}>{t("contextCompact.chooser.subtitle")}</p>
      <label className={styles.field} htmlFor={descriptionId}>{t("contextCompact.chooser.focus")}</label>
      <Input
        id={descriptionId}
        value={focus}
        allowClear
        placeholder={t("contextCompact.chooser.focusExample")}
        onChange={event => setFocus(event.target.value)}
      />
      <div className={styles.options}>
        {OPTIONS.map(({ level, badge, icon, key, label }) => (
          <button
            key={level}
            type="button"
            className={styles.option}
            aria-label={t(label)}
            aria-describedby={`${descriptionId}-${level}`}
            disabled={saving}
            onClick={() => onSelect(level, focus.trim())}
          >
            <span className={styles.icon} aria-hidden="true">
              <MaterialIcon name={icon} />
            </span>
            <span className={styles.copy}>
              <span className={styles.titleRow}>
                <span className={styles.optionTitle}>{t(`contextCompact.chooser.${key}.title`)}</span>
                <span className={styles.badge} aria-hidden="true">{badge}</span>
              </span>
              <span className={styles.description} id={`${descriptionId}-${level}`}>
                {key === "tools" && settings
                  ? t("contextCompact.chooser.tools.rounds", { count: settings.keepRecentRounds })
                  : t(`contextCompact.chooser.${key}.description`)}
              </span>
            </span>
            <MaterialIcon name="chevron_right" className={styles.arrow} />
          </button>
        ))}
      </div>
      <section className={styles.automatic} aria-live="polite">
        <label className={styles.field} htmlFor={`${descriptionId}-threshold`}>{t("contextCompact.auto.title")}</label>
        {settings ? (
          <>
            <div className={styles.scope}>{t("contextCompact.auto.scope", { model: settings.modelKey })}</div>
            <form className={styles.controls} onSubmit={event => { event.preventDefault(); void save(false); }}>
              <Input
                id={`${descriptionId}-threshold`}
                aria-describedby={`${descriptionId}-hint`}
                aria-invalid={!valid}
                status={valid ? undefined : "error"}
                value={draft}
                disabled={saving}
                placeholder={settings.defaultThreshold}
                onChange={event => { setDraft(event.target.value); setStatus("ready"); }}
              />
              <UiButton type="submit" size="sm" variant="primary" color="accent" disabled={!valid || !changed} loading={saving}>
                {t("contextCompact.auto.save")}
              </UiButton>
              <UiButton size="sm" variant="ghost" disabled={saving || (!settings.overridden && !changed)}
                onClick={() => {
                  if (settings.overridden) void save(true);
                  else { setDraft(settings.threshold); setStatus("ready"); }
                }}>
                {t("contextCompact.auto.reset", { value: settings.defaultThreshold })}
              </UiButton>
            </form>
            <div className={styles.hint} id={`${descriptionId}-hint`}>
              {!valid ? t("contextCompact.auto.invalid", { max: settings.modelWindow.toLocaleString() })
                : status === "error" ? t("contextCompact.auto.error")
                : <>
                  {status === "saved" && <strong>{t("contextCompact.auto.saved")} </strong>}
                  {t("contextCompact.auto.effective", {
                    count: settings.triggerTokens.toLocaleString(), total: settings.contextWindow.toLocaleString(),
                    target: summaryTarget,
                  })}
                  {count >= settings.contextWindow && t("contextCompact.auto.limited")}
                </>}
            </div>
          </>
        ) : <div className={styles.hint}>{t(status === "error" ? "contextCompact.auto.error" : "contextCompact.auto.loading")}</div>}
      </section>
    </div>
  );
}
