import { createElement, useCallback, useEffect, useRef } from "react";
import { App as AntdApp } from "antd";
import type { CompactLevel } from "@/shared/data";
import { useI18n } from "@/shared/i18n";
import { CompactChooserContent } from "@/features/composer/components/CompactChooserContent";
import styles from "@/features/composer/components/CompactChooser.module.css";

export function useCompactChooser(
  onSelect: (level: CompactLevel, focus?: string) => void | Promise<void>,
  chatId: string,
) {
  const { modal } = AntdApp.useApp();
  const { t } = useI18n();

  const close = useRef<(() => void) | null>(null);
  const submit = useRef(onSelect);
  submit.current = onSelect;
  useEffect(() => () => close.current?.(), [chatId]);

  return useCallback(() => {
    if (!chatId || close.current) return;
    let settled = false;
    const dialog = modal.confirm({
      title: t("contextCompact.chooser.title"),
      className: styles.dialog,
      width: 464,
      centered: true,
      icon: null,
      closable: true,
      autoFocusButton: null,
      footer: null,
      onCancel: () => { settled = true; close.current = null; },
      content: createElement(CompactChooserContent, {
        chatId,
        onSelect: (level: CompactLevel, focus: string) => {
          if (settled) return;
          close.current?.();
          if (focus) void submit.current(level, focus);
          else void submit.current(level);
        },
      }),
    });
    close.current = () => {
      settled = true;
      close.current = null;
      dialog.destroy();
    };
  }, [chatId, modal, t]);
}
