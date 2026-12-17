import { useId } from "react";
import { Switch } from "antd";
import { useI18n } from "@/shared/i18n";
import styles from "./ConnectorsConsole.module.css";

interface Props {
  checked: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}

export function ConnectorModelProofSwitch({ checked, disabled, onChange }: Props) {
  const { t } = useI18n();
  const id = useId();
  return (
    <div className={styles.proofSetting}>
      <div>
        <label htmlFor={id}>{t("connectors.field.requestModelProof")}</label>
        <div id={id + "-hint"} className={styles.hint}>{t("connectors.hint.requestModelProof")}</div>
      </div>
      <Switch id={id} aria-describedby={id + "-hint"} checked={checked} disabled={disabled} onChange={onChange} />
    </div>
  );
}
