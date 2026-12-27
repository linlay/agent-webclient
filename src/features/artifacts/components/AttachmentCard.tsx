import React from "react";
import { useDesktopArtifactDrag } from "@/features/artifacts/hooks/useDesktopArtifactDrag";
import { useAppState } from "@/app/state/AppContext";
import { buildResourceViewerTarget } from "@/features/viewers/lib/viewerTarget";
import { downloadArtifactResource } from "@/features/artifacts/lib/artifactResourceRuntime";
import {
  type AttachmentLike,
  getAttachmentDownloadUrl,
  getAttachmentKind,
  getAttachmentSizeBytes,
  getAttachmentUrl,
} from "@/features/artifacts/lib/attachmentUtils";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { FileIcon } from "@/shared/components/file-icon";
import { useI18n } from "@/shared/i18n";
import { useAuthenticatedResourceUrl } from "@/shared/ui/useAuthenticatedResourceUrl";
import { useDesktopContextMenuTarget } from "@/shared/data/desktop/desktopContextMenu";
import { useOpenTarget } from "@/features/surfaces/hooks/useOpenTarget";
import { useAppMessage } from "@/shared/ui/useAppMessage";
import styles from "./AttachmentCard.module.css";

interface AttachmentCardData extends AttachmentLike {
  name: string;
}

interface AttachmentCardProps {
  attachment: AttachmentCardData;
  artifactId?: string;
  variant: "composer" | "timeline";
  status?: "uploading" | "ready" | "error";
  displayMode?: "auto" | "file" | "preview";
  thumbnailMode?: "auto" | "icon" | "inline";
  subtitle?: string;
  trailingNode?: React.ReactNode;
  onRemove?: () => void;
  removeLabel?: string;
  style?: React.CSSProperties;
  /** 点击激活行为：toggle 为切换侧边栏开关，alwaysOpen 始终打开预览 */
  activateMode?: "toggle" | "alwaysOpen";
  surfaceContext?: {
    chatId: string;
    agentKey?: string;
    teamChat?: boolean;
  };
}

function withModuleClasses(...classNames: string[]): string {
  return [
    ...classNames,
    ...classNames.map((className) => styles[className]).filter(Boolean),
  ].filter(Boolean).join(" ");
}

export const AttachmentCard: React.FC<AttachmentCardProps> = ({
  attachment,
  artifactId,
  variant,
  status,
  displayMode = "auto",
  thumbnailMode = "auto",
  subtitle = "",
  trailingNode,
  onRemove,
  removeLabel,
  style,
  activateMode = "alwaysOpen",
  surfaceContext,
}) => {
  const { t } = useI18n();
  const message = useAppMessage();
  const openTarget = useOpenTarget();
  const appState = useAppState();
  const chatId = String(surfaceContext?.chatId ?? appState.chatId ?? "").trim();
  const currentChat = appState.chats?.find((chat) => chat.chatId === chatId);
  const teamChat = surfaceContext?.teamChat ?? Boolean(
    String("").trim(),
  );
  const attachmentKind = getAttachmentKind(attachment);
  // Keep a local thumbnail, but open the durable uploaded resource once ready.
  const sourceUrl = attachment.url?.trim() || getAttachmentUrl(attachment);
  const authenticatedSource = useAuthenticatedResourceUrl(
    attachmentKind === "image" ? attachment.previewUrl || sourceUrl : "",
    chatId,
    { teamChat },
  );
  const downloadUrl = getAttachmentDownloadUrl(attachment);
  const resourceTarget = React.useMemo(
    () => buildResourceViewerTarget({
      name: attachment.name,
      url: sourceUrl,
      downloadUrl,
      sizeBytes: getAttachmentSizeBytes(attachment),
      resourceType: attachment.type,
      mimeType: attachment.mimeType,
      contentKind: attachmentKind === "image" ? "image" : undefined,
    }),
    [attachment, attachmentKind, downloadUrl, sourceUrl],
  );
  const [imageFailed, setImageFailed] = React.useState(false);
  const [downloading, setDownloading] = React.useState(false);
  const contextTargetId = React.useId();

  React.useEffect(() => {
    setImageFailed(false);
  }, [sourceUrl]);

  React.useEffect(() => {
    if (authenticatedSource.error) {
      setImageFailed(true);
    }
  }, [authenticatedSource.error]);

  const wantsPreview =
    displayMode === "preview" ||
    (displayMode === "auto" && attachmentKind === "image");
  const hasImagePreview = wantsPreview && Boolean(authenticatedSource.url) && !imageFailed;
  const hasInlineThumbnail =
    !hasImagePreview &&
    thumbnailMode === "inline" &&
    attachmentKind === "image" &&
    Boolean(authenticatedSource.url) &&
    !imageFailed;
  const canActivate =
    status !== "uploading" &&
    status !== "error" &&
    !downloading;
  const nativeDrag = useDesktopArtifactDrag(chatId, artifactId, sourceUrl, canActivate, status => {
    void message.info(t(`attachments.exportDrag.${status}`));
  });
  const semanticClasses = [
    "attachment-card",
    `attachment-card-${variant}`,
    hasImagePreview ? "is-image" : "is-file",
    canActivate ? "is-interactive" : "",
    status ? `is-${status}` : "",
  ]
    .filter(Boolean) as string[];
  const classes = withModuleClasses(...semanticClasses);

  const triggerDownload = React.useCallback(() => {
    if (!downloadUrl || downloading) {
      return;
    }

    setDownloading(true);
    void downloadArtifactResource(downloadUrl, attachment.name, chatId, undefined, teamChat)
      .catch((error: unknown) => {
        console.error("Attachment download failed", error);
      })
      .finally(() => {
        setDownloading(false);
      });
  }, [attachment.name, chatId, downloadUrl, downloading, teamChat]);

  const handleActivate = React.useCallback(() => {
    if (!canActivate) {
      return;
    }
    if (!resourceTarget) {
      void message.error(t("attachments.error.resourceUnavailable"));
      return;
    }
    if (artifactId) {
      openTarget({
        version: 1,
        kind: "artifact",
        artifactId,
        chatId,
        agentKey: surfaceContext?.agentKey,
        resourceTarget,
        toggle: activateMode === "toggle",
      });
    } else if (attachment.id) {
      openTarget({
        version: 1,
        kind: "reference",
        referenceId: attachment.id,
        chatId,
        agentKey: surfaceContext?.agentKey,
        resourceTarget,
        toggle: activateMode === "toggle",
      });
    } else {
      openTarget({
        version: 1,
        kind: "resource",
        chatId,
        agentKey: surfaceContext?.agentKey,
        file: resourceTarget.url,
        resourceTarget,
        toggle: activateMode === "toggle",
      });
    }
  }, [activateMode, artifactId, attachment.id, canActivate, chatId, message, openTarget, resourceTarget, surfaceContext?.agentKey, t]);

  const contextTarget = React.useMemo(() => ({
    targetId: `attachment:${contextTargetId}`,
    kind: "chat-resource" as const,
    name: attachment.name,
    artifact: artifactId ? nativeDrag.identity : undefined,
    mediaType: attachmentKind === "image" ? "image" as const : "file" as const,
    handlers: {
      ...(canActivate && resourceTarget ? { "preview-resource": handleActivate } : {}),
      ...(downloadUrl ? { "download-resource": triggerDownload } : {}),
    },
  }), [artifactId, nativeDrag.identity, attachment.name, attachmentKind, canActivate, contextTargetId, downloadUrl, handleActivate, resourceTarget, triggerDownload]);
  const contextTargetRef = useDesktopContextMenuTarget<HTMLDivElement>(contextTarget);

  const handleKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (!canActivate || event.target !== event.currentTarget) {
        return;
      }

      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        handleActivate();
      }
    },
    [canActivate, handleActivate],
  );

  return (
    <div
      ref={contextTargetRef}
      {...nativeDrag.props}
      className={classes}
      data-attachment-kind={attachmentKind}
      title={nativeDrag.available ? t(`attachments.exportDrag.${nativeDrag.status}`) : canActivate ? t("attachments.action.view") : undefined}
      aria-label={canActivate ? `${t("attachments.action.view")} ${attachment.name}` : undefined}
      role={canActivate ? "button" : undefined}
      tabIndex={canActivate ? 0 : undefined}
      onClick={canActivate ? handleActivate : undefined}
      onKeyDown={canActivate ? handleKeyDown : undefined}
      style={style}
    >
      {hasImagePreview ? (
        <div className={withModuleClasses("attachment-card-image-shell")}>
          <img
            className={withModuleClasses("attachment-card-image")}
            src={authenticatedSource.url}
            alt={attachment.name}
            draggable={nativeDrag.available ? false : undefined}
            loading="lazy"
            onError={() => setImageFailed(true)}
          />
          {subtitle ? (
            <span className={withModuleClasses("attachment-card-image-badge")}>{subtitle}</span>
          ) : null}
        </div>
      ) : (
        <div className={withModuleClasses("attachment-card-file-shell")}>
          {hasInlineThumbnail ? (
            <span className={withModuleClasses("attachment-card-file-icon", "is-thumbnail")}>
              <img
                className={withModuleClasses("attachment-card-file-thumb")}
                src={authenticatedSource.url}
                alt={attachment.name}
                draggable={nativeDrag.available ? false : undefined}
                loading="lazy"
                onError={() => setImageFailed(true)}
              />
            </span>
          ) : (
            <FileIcon filename={attachment.name} size={20} />
          )}
          <span className={withModuleClasses("attachment-card-file-copy")}>
            <span className={withModuleClasses("attachment-card-title")} title={attachment.name}>
              <span className={withModuleClasses("attachment-card-name")}>{attachment.name.lastIndexOf(".") > 0 ? attachment.name.slice(0, attachment.name.lastIndexOf(".")) : attachment.name}</span>
              {attachment.name.lastIndexOf(".") > 0 ? <span className={withModuleClasses("attachment-card-extension")}>{attachment.name.slice(attachment.name.lastIndexOf("."))}</span> : null}
            </span>
            {subtitle ? (
              <span className={withModuleClasses("attachment-card-subtitle")} title={subtitle}>
                {subtitle}
              </span>
            ) : null}
          </span>
          {trailingNode ? (
            <span className={withModuleClasses("attachment-card-trailing")}>{trailingNode}</span>
          ) : null}
        </div>
      )}
      {onRemove ? (
        <button
          type="button"
          className={withModuleClasses("attachment-card-remove")}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onRemove();
          }}
          aria-label={removeLabel || t("attachments.remove", { name: attachment.name })}
          title={t("attachments.removeTitle")}
        >
          <MaterialIcon name="close" />
        </button>
      ) : null}
    </div>
  );
};
