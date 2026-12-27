import React from "react";
import { useDesktopContextMenuTarget } from "@/shared/data/desktop/desktopContextMenu";
import { useDesktopArtifactDrag } from "@/features/artifacts/hooks/useDesktopArtifactDrag";
import { useAppMessage } from "@/shared/ui/useAppMessage";
import { useI18n } from "@/shared/i18n";
export function OverviewArtifactRow({ chatId, artifactId, source, children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  chatId: string; artifactId: string; source: string;
}) {
  const { t } = useI18n(), message = useAppMessage();
  const drag = useDesktopArtifactDrag(chatId, artifactId, source, true, status => { void message.info(t(`attachments.exportDrag.${status}`)); });
  const id = React.useId();
  const target = useDesktopContextMenuTarget<HTMLDivElement>(drag.identity ? {
    targetId: `overview-artifact:${id}`, kind: "chat-resource", artifact: drag.identity,
    handlers: { "preview-resource": () => open.current?.click() },
  } : null);
  const open = React.useRef<HTMLButtonElement>(null);
  const row = <button ref={open} {...props} {...drag.props} title={drag.available ? t(`attachments.exportDrag.${drag.status}`) : props.title}>{children}</button>;
  if (!drag.identity) return row;
  return <div ref={target} className="tw:group tw:relative">
    {row}
    <button type="button" data-artifact-menu aria-label={t("contentViewer.action.more")} aria-haspopup="menu"
      className="tw:absolute tw:top-1/2 tw:right-1 tw:-translate-y-1/2 tw:cursor-pointer tw:rounded tw:border-0 tw:bg-[var(--bg-hover)] tw:px-2 tw:py-1 tw:text-inherit tw:opacity-0 tw:group-hover:opacity-100 tw:focus-visible:opacity-100">•••</button>
  </div>;
}
