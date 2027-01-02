import React from "react";
import type { TimelineAttachment } from "@/features/timeline/lib/timelineState";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import type { MaterialIconName } from "@/shared/ui/MaterialIcon";
import { useI18n } from "@/shared/i18n";
import type { OpenTargetIntent } from "@/features/surfaces/lib/openTarget";
import { readSpaceDocumentPreviewBridge } from "@/features/transport/lib/desktopBridge";
import { isSpaceDocumentPreviewId } from "@/shared/contracts/references";
import attachmentStyles from "./AttachmentCard.module.css";
import styles from "./ReferenceCard.module.css";

interface ReferenceCardProps {
  reference: TimelineAttachment;
  variant: "composer" | "timeline";
  spaceOrdinal?: number;
  /** Host-rendered authenticated skill avatar; absent in read-only exports. */
  skillIcon?: React.ReactNode;
  onRemove?: () => void;
  openTarget?: (target: OpenTargetIntent) => void;
}

function referenceIcon(type: string): MaterialIconName {
  if (type === "space_document") return "description";
  return type === "chat" ? "question_answer" : type === "kbase" ? "book_2" : "open_in_new";
}

function withModuleClasses(...classNames: string[]): string {
  return [
    ...classNames,
    ...classNames.flatMap((className) => [attachmentStyles[className], styles[className]]).filter(Boolean),
  ].filter(Boolean).join(" ");
}

export const ReferenceCard: React.FC<ReferenceCardProps> = ({
  reference,
  variant,
  spaceOrdinal,
  skillIcon,
  onRemove,
  openTarget,
}) => {
  const { t } = useI18n();
  const type = reference.type || "url";
  const spaceLocation = type === "space_document" && typeof reference.meta?.location === "string"
    ? reference.meta.location : "";
  const ordinal = type === "space_document" && spaceOrdinal ? `#${spaceOrdinal} ` : "";
  const subtitle =
    type === "space_document"
      ? [ordinal + t("composer.spaceDocument.title"), reference.meta?.editable === false ? t("composer.spaceDocument.readOnly") : "", spaceLocation].filter(Boolean).join(" · ")
    : type === "chat"
      ? t("composer.reference.kind.chat")
      : type === "skill" ? t("agents.interaction.skills") : type === "kbase" ? t("kbase.title") : t("composer.reference.kind.url");
  const skillId = type === "skill" ? String(reference.id || "").trim() : "";
  const spaceId = type === "space_document" && isSpaceDocumentPreviewId(reference.id) &&
    openTarget && readSpaceDocumentPreviewBridge() ? reference.id : "";
  const interactive = Boolean(openTarget && (skillId || spaceId));
  const actionLabel = !interactive ? undefined : spaceId
    ? t("composer.spaceDocument.open", {name: ordinal + reference.name})
    : `${t("composer.reference.skillDetail")} ${reference.name}`;
  const semanticClasses = [
    "attachment-card",
    `attachment-card-${variant}`,
    "is-file",
    "context-reference-card",
    "is-" + type,
    ...(interactive ? ["is-interactive"] : []),
  ];
  const classes = withModuleClasses(...semanticClasses);

  const handleOpen = () => {
    if (!interactive || !openTarget) return;
    if (spaceId) {
      openTarget({version: 1, kind: "space-document", referenceId: spaceId, title: reference.name});
      return;
    }
    openTarget({
      version: 1,
      kind: "skill",
      id: skillId,
      label: reference.name,
    });
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!interactive || event.target !== event.currentTarget || event.repeat) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      handleOpen();
    }
  };

  return (
    <div
      className={classes}
      data-reference-type={type}
      title={spaceLocation || (type === "chat" ? t("composer.reference.chatPointer") : interactive && skillId ? t("composer.reference.skillDetail") : actionLabel)}
      role={interactive ? "button" : undefined}
      tabIndex={interactive ? 0 : undefined}
      aria-label={actionLabel}
      onClick={interactive ? handleOpen : undefined}
      onKeyDown={interactive ? handleKeyDown : undefined}
    >
      <div className={withModuleClasses("attachment-card-file-shell")}>
        <span className={withModuleClasses("context-reference-card-icon")} aria-hidden="true">
          {type === "skill" ? (
            skillIcon ?? <MaterialIcon name="bolt" style={{ fontSize: 20 }} />
          ) : (
            <MaterialIcon name={referenceIcon(type)} style={{ fontSize: 20 }} />
          )}
        </span>
        <span className={withModuleClasses("attachment-card-file-copy")}>
          <span className={withModuleClasses("attachment-card-title")} title={reference.name}>
            <span className={withModuleClasses("attachment-card-name")}>{reference.name}</span>
          </span>
          <span className={withModuleClasses("attachment-card-subtitle")} title={subtitle}>{subtitle}</span>
        </span>
      </div>
      {onRemove ? (
        <button
          type="button"
          className={withModuleClasses("attachment-card-remove")}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onRemove();
          }}
          aria-label={t("attachments.remove", {
            name: ordinal + reference.name,
          })}
          title={t("attachments.removeTitle")}
        >
          <MaterialIcon name="close" />
        </button>
      ) : null}
    </div>
  );
};
