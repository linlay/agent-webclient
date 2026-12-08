import React from "react";
import { App as AntdApp, Dropdown, Modal, type MenuProps } from "antd";
import type { BTWSessionState } from "@/features/btw/lib/btwTypes";
import {
  canResetBtwBranch,
  getLatestBtwAnswer,
} from "@/features/btw/lib/btwSession";
import { useI18n } from "@/shared/i18n";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { useAppMessage } from "@/shared/ui/useAppMessage";
import { copyText } from "@/shared/utils/copy";

type AntdAppModalHook = {
  useApp?: () => { modal?: { confirm: typeof Modal.confirm } };
};

export const BtwTabContextMenu: React.FC<{
  chatId: string;
  session: BTWSessionState | null;
  children: React.ReactElement;
  onOpenStandalone: () => void;
  onNewBranch: () => boolean;
  onClose: () => void;
  isPinned?: boolean;
  onTogglePin?: () => void;
  canCloseOthers?: boolean;
  onCloseOthers?: () => void;
  onCopyTitle?: () => void;
}> = ({
  chatId,
  session,
  children,
  onOpenStandalone,
  onNewBranch,
  onClose,
  isPinned = false,
  onTogglePin,
  canCloseOthers = false,
  onCloseOthers,
  onCopyTitle,
}) => {
  const { t } = useI18n();
  const message = useAppMessage();
  const appModal = (AntdApp as unknown as AntdAppModalHook)?.useApp?.()?.modal;
  const [open, setOpen] = React.useState(false);

  const running = session?.status === "running";
  const latestAnswer = React.useMemo(
    () => getLatestBtwAnswer(session),
    [session],
  );
  const canReset = canResetBtwBranch(session);

  const handleNewBranch = () => {
    const confirm = appModal?.confirm ?? Modal?.confirm;
    const execute = () => {
      if (onNewBranch()) {
        void message.success(t("btw.new.created"));
      }
    };
    if (typeof confirm !== "function") {
      execute();
      return;
    }
    confirm({
      title: t("btw.new.confirmTitle"),
      content: t("btw.new.confirmDescription"),
      okText: t("btw.new.confirm"),
      cancelText: t("btw.new.cancel"),
      onOk: execute,
    });
  };

  const items: MenuProps["items"] = [
    {
      key: "copyLatestAnswer",
      label: t("btw.copyLatestAnswer"),
      icon: <MaterialIcon name="content_copy" className="tw:opacity-[0.5]" />,
      disabled: !latestAnswer,
      onClick: () => void copyText(latestAnswer),
    },
    {
      key: "openStandalone",
      label: t("btw.openStandalone"),
      icon: <MaterialIcon name="open_in_new" className="tw:opacity-[0.5]" />,
      disabled: !chatId || !session,
      onClick: onOpenStandalone,
    },
    {
      key: "newBranch",
      label: t("btw.new.action"),
      icon: <MaterialIcon name="add" className="tw:opacity-[0.5]" />,
      disabled: running || !canReset,
      onClick: handleNewBranch,
    },
    ...(onCopyTitle ? [{
      key: "copyTitle",
      label: t("rightSidebar.tabs.copyTitle"),
      icon: <MaterialIcon name="content_copy" className="tw:opacity-[0.5]" />,
      onClick: onCopyTitle,
    }] : []),
    { type: "divider", key: "close-divider" },
    ...(onTogglePin ? [{
      key: "togglePin",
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
      key: "closeOthers",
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
      overlayStyle={{ minWidth: 140 }}
      menu={{ items, onClick: () => setOpen(false) }}
      onOpenChange={setOpen}
    >
      {children}
    </Dropdown>
  );
};
