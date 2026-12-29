import React, { useMemo, useState } from "react";
import { Badge, Popover } from "antd";
import { useAppContext } from "@/app/state/AppContext";
import { useActiveGroup } from "@/features/chats/components/GroupChatContext";
import { useChatPinActions } from "@/features/chats/hooks/useChatPinActions";
import { buildPinnedChatMove, selectPinnedChats } from "@/features/chats/lib/chatPinning";
import { supportsPrimaryChat } from "@/features/chats/lib/primaryChatIntent";
import { isWorkerAttentionChat } from "@/features/chats/lib/chatRunState";
import { agentDisplayName } from "@/shared/utils/agentDisplayName";
import { effectiveAgentIcon } from "@/shared/icons/agentAppearance";
import { useI18n } from "@/shared/i18n";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { UiButton } from "@/shared/ui/UiButton";
import { useAppMessage } from "@/shared/ui/useAppMessage";
import libraryPresentation from "@/shared/ui/Presentation.module.css";
import { isProjectAgent } from "../lib/sidebarNavigation";
import { toWorkerConversationRow } from "../lib/workerConversationFormatter";
import { SidebarSortableList } from "./SidebarSortableList";
import { WorkerChatPreviewItem } from "./WorkerChatPreviewItem";
import navigationStyles from "./SidebarAgentNavigation.module.css";
import styles from "./PinnedChatSection.module.css";

interface PinnedChatSectionProps {
  collapsed: boolean;
  onSelectChat: (chatId: string) => void;
  getChatLoading: (chatId: string) => boolean;
  work?: {
    count: number;
    needsAttention: boolean;
    render: (close: () => void) => React.ReactNode;
  };
}

/** Work pins keep their own identities and sort order. Only Chat IDs enter /api/chats/order. */
export function PinnedChatSection({ collapsed, onSelectChat, getChatLoading, work }: PinnedChatSectionProps) {
  const { state } = useAppContext();
  const inGroup = Boolean(useActiveGroup());
  const { t } = useI18n();
  const message = useAppMessage();
  const pinActions = useChatPinActions();
  const [expanded, setExpanded] = useState(true);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const close = () => setPopoverOpen(false);
  const rows = useMemo(() => {
    const agents = new Map(state.agents.map(agent => [agent.key, agent]));
    return selectPinnedChats(state.chats, state.chatPinnedOrder).flatMap(chat => {
      const agentKey = chat.agentKey || chat.firstAgentKey || "";
      const agent = agents.get(agentKey);
      if (supportsPrimaryChat(agent?.mode)) return [];
      return [{
        chat: toWorkerConversationRow(chat),
        ownerLabel: agentDisplayName(agent?.name || chat.firstAgentName || agentKey, agent),
        ownerType: agent ? ("agent" as const) : undefined,
        ownerIcon: agent?.icon || (agent?.mode ? effectiveAgentIcon(undefined, agent.mode) : undefined),
        project: Boolean(agent && isProjectAgent(agent)),
      }];
    });
  }, [state.chats, state.chatPinnedOrder, state.agents]);
  const count = rows.length + (work?.count ?? 0);
  if (count === 0) return null;

  const moveChat = (ids: string[], active: string, target: string, after: boolean) => {
    if (pinActions.pending) return;
    const request = buildPinnedChatMove(ids, active, target, after);
    if (request) void pinActions.update(request).catch(() => message.error(t("chatActions.pin.failed")));
  };
  const content = (
    <div className="pinned-chat-list">
      {work && work.count > 0 && work.render(close)}
      {Boolean(work?.count) && rows.length > 0 && <div className={styles.divider} role="separator" />}
      <SidebarSortableList items={rows} getId={row => row.chat.chatId} onMove={moveChat}
        renderItem={({ chat, ownerLabel, ownerType, ownerIcon, project }, drag) => (
          <WorkerChatPreviewItem
            chat={chat}
            ownerLabel={ownerLabel}
            ownerType={ownerType}
            ownerIcon={ownerIcon}
            pinnedLayout
            project={project}
            dragProps={drag}
            isActive={!inGroup && state.chatId === chat.chatId}
            loading={getChatLoading(chat.chatId)}
            onClick={() => {
              close();
              onSelectChat(chat.chatId);
            }}
          />
        )}
      />
    </div>
  );
  const needsAttention = work?.needsAttention || rows.some(({ chat }) =>
    isWorkerAttentionChat(chat) || getChatLoading(chat.chatId),
  );
  const title = <>{t("leftSidebar.pinned")} <span className="pinned-chat-count">({count})</span></>;
  if (collapsed) return (
    <div className="pinned-chat-rail">
      <Popover
        trigger={["hover", "click"]}
        open={popoverOpen}
        onOpenChange={setPopoverOpen}
        placement="rightTop"
        arrow={false}
        title={<div className="tw:px-2 tw:pt-2">{title}</div>}
        content={<div className={styles.popoverList}>{content}</div>}
        styles={{ body: { width: "var(--left-sidebar-width)", padding: 0 } }}
      >
        <UiButton size="sm" variant="ghost" className="ui-icon-hover-24" iconOnly
          aria-label={t("leftSidebar.pinned")} aria-expanded={popoverOpen}>
          <Badge dot={needsAttention} className={libraryPresentation.badge} styles={{ root: { color: "inherit" } }}>
            <MaterialIcon name="push_pin" />
          </Badge>
        </UiButton>
      </Popover>
    </div>
  );
  return (
    <section className="pinned-chat-section" aria-label={t("leftSidebar.pinned")}>
      <div className={navigationStyles.heading}>
        <button type="button" className={`${navigationStyles.sectionTitle} pinned-chat-heading`}
          aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <MaterialIcon name="push_pin" />
          <Badge dot={needsAttention} className={libraryPresentation.badge}
            styles={{ root: { color: "inherit", fontSize: "inherit" } }}>
            <span>{title}</span>
          </Badge>
          <MaterialIcon name={expanded ? "expand_more" : "chevron_right"} />
        </button>
      </div>
      {expanded && content}
    </section>
  );
}
