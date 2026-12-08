import React from "react";
import { Dropdown, type MenuProps } from "antd";
import type { ViewerTarget } from "@/features/viewers/lib/viewerTarget";
import { useStandaloneViewerActions } from "@/features/viewers/hooks/useStandaloneViewerActions";
import { useI18n } from "@/shared/i18n";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { isAppMode } from "@/shared/utils/routing";

function resolveViewerResourceProfile(target: ViewerTarget): "artifact" | "reference" | null {
  if (target.type !== "resource") return null;
  if (target.source?.kind === "artifact" || target.source?.kind === "reference") {
    return target.source.kind;
  }
  for (const candidate of [target.url, target.downloadUrl]) {
    const raw = String(candidate || "").trim().split(/[?#]/u, 1)[0];
    if (!raw) continue;
    let pathname = raw;
    if (/^https?:\/\//iu.test(raw)) {
      try {
        pathname = new URL(raw).pathname;
      } catch {
        continue;
      }
      if (/^\/api\/(?:team\/)?chats\/[^/]+\/(?:resources\/)?artifacts(?:\/|$)/iu.test(pathname)) {
        return "artifact";
      }
      if (/^\/api\/(?:team\/)?chats\/[^/]+\/(?:resources\/)?references(?:\/|$)/iu.test(pathname)) {
        return "reference";
      }
      continue;
    }
    const normalized = pathname.replace(/^@chat\//iu, "");
    if (/^(?:\/?api\/(?:team\/)?chats\/[^/]+\/(?:resources\/)?)?\/?artifacts(?:\/|$)/iu.test(normalized)) {
      return "artifact";
    }
    if (/^(?:\/?api\/(?:team\/)?chats\/[^/]+\/(?:resources\/)?)?\/?references(?:\/|$)/iu.test(normalized)) {
      return "reference";
    }
  }
  return null;
}

function resolveViewerDownloadLabelKey(target: ViewerTarget) {
  if (target.contentKind === "image") return "contentViewer.action.downloadImage" as const;
  const profile = resolveViewerResourceProfile(target);
  if (profile === "artifact") return "contentViewer.action.downloadArtifact" as const;
  if (profile === "reference") return "contentViewer.action.downloadReference" as const;
  return "contentViewer.action.saveCopy" as const;
}

export const ViewerTabContextMenu: React.FC<{
  target: ViewerTarget;
  chatId: string;
  teamChat?: boolean;
  children: React.ReactElement;
  onDownload: () => void;
  onRefresh: () => void;
  onFullscreen: () => void;
  onClose: () => void;
  editModeAvailable?: boolean;
  editModeActive?: boolean;
  onToggleEditMode?: () => void;
  onOpenChange?: (open: boolean) => void;
  isPinned?: boolean;
  onTogglePin?: () => void;
  canCloseOthers?: boolean;
  onCloseOthers?: () => void;
  onCopyTitle?: () => void;
  onCopyPath?: () => void;
}> = ({
  target,
  chatId,
  teamChat,
  children,
  onDownload,
  onRefresh,
  onFullscreen,
  onClose,
  editModeAvailable = false,
  editModeActive = false,
  onToggleEditMode,
  onOpenChange,
  isPinned = false,
  onTogglePin,
  canCloseOthers = false,
  onCloseOthers,
  onCopyTitle,
  onCopyPath,
}) => {
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
  const standalone = !isAppMode();
  const localActions = useStandaloneViewerActions(target, chatId, teamChat, open && standalone);
  const changeOpen = (nextOpen: boolean) => {
    setOpen(nextOpen);
    onOpenChange?.(nextOpen);
  };
  const items: MenuProps["items"] = [
    ...(editModeAvailable ? [{
      key: "toggle-edit-mode",
      label: t(editModeActive ? "contentViewer.editMode.exit" : "contentViewer.editMode.enter"),
      icon: <MaterialIcon name={editModeActive ? "lock" : "edit"} className="tw:opacity-[0.5]" />,
      onClick: onToggleEditMode,
    }] : []),
    {
      key: "fullscreen",
      label: t("rightSidebar.web.contextMenu.fullscreen"),
      icon: <MaterialIcon name="crop_free" className="tw:opacity-[0.5]" />,
      onClick: onFullscreen,
    },
    {
      key: "refresh",
      label: t("contentViewer.action.reloadPreview"),
      icon: <MaterialIcon name="refresh" className="tw:opacity-[0.5]" />,
      onClick: onRefresh,
    },
    ...(onCopyPath ? [{
      key: "copy-path",
      label: t("rightSidebar.tabs.copyPath"),
      icon: <MaterialIcon name="content_copy" className="tw:opacity-[0.5]" />,
      onClick: onCopyPath,
    }] : []),
    { type: "divider" as const, key: "external-divider" },
    {
      key: "download",
      label: t(resolveViewerDownloadLabelKey(target)),
      icon: <MaterialIcon name="download" className="tw:opacity-[0.5]" />,
      onClick: onDownload,
    },
    ...(standalone ? [
      {
        key: "open-default",
        label: t("contentViewer.localAction.openDefault"),
        icon: <MaterialIcon name="open_in_new" className="tw:opacity-[0.5]" />,
        title: localActions.hint,
        disabled: localActions.disabled,
        onClick: () => void localActions.run("open-default"),
      },
      {
        key: "reveal",
        label: localActions.revealLabel,
        icon: <MaterialIcon name="folder_open" className="tw:opacity-[0.5]" />,
        title: localActions.hint,
        disabled: localActions.disabled,
        onClick: () => void localActions.run("reveal"),
      },
    ] : []),
    ...(onCopyTitle ? [{
      key: "copy-title",
      label: t("rightSidebar.tabs.copyTitle"),
      icon: <MaterialIcon name="content_copy" className="tw:opacity-[0.5]" />,
      onClick: onCopyTitle,
    }] : []),
    { type: "divider" as const, key: "close-divider" },
    ...(onTogglePin ? [{
      key: "toggle-pin",
      label: t(isPinned ? "rightSidebar.tabs.unpin" : "rightSidebar.tabs.pin"),
      icon: <MaterialIcon name={isPinned ? "keep_fill" : "push_pin"} className="tw:opacity-[0.5]" />,
      onClick: onTogglePin,
    }] : []),
    ...(!isPinned ? [{
      key: "close",
      label: t("rightSidebar.web.contextMenu.close"),
      icon: <MaterialIcon name="close" className="tw:opacity-[0.5]" />,
      onClick: onClose,
    }] : []),
    ...(onCloseOthers ? [{
      key: "close-others",
      label: t("rightSidebar.tabs.closeOthers"),
      icon: <MaterialIcon name="close" className="tw:opacity-[0.5]" />,
      disabled: !canCloseOthers,
      onClick: onCloseOthers,
    }] : []),
  ];

  return (
    <Dropdown
      open={open}
      trigger={["contextMenu"]}
      overlayStyle={{ minWidth: standalone ? 200 : 100 }}
      menu={{ items, onClick: () => changeOpen(false) }}
      onOpenChange={changeOpen}
    >
      {children}
    </Dropdown>
  );
};
