import { useEffect, useMemo, useState } from "react";
import type { MenuProps } from "antd";
import { isGatewayBackendMode } from "@/shared/config/backendMode";
import { useAppContext } from "@/app/state/AppContext";
import { useGroupWorkspace } from "@/features/chats/components/GroupChatContext";
import { GroupConnectionNotice } from "@/features/chats/components/GroupChats";
import { isChatActiveRun, isWorkerAttentionChat } from "@/features/chats/lib/chatRunState";
import { useChatUnreadAction } from "@/features/chats/hooks/useChatOperations";
import { isChatUnread } from "@/features/chats/lib/chatReadState";
import { agentDisplayName } from "@/shared/utils/agentDisplayName";
import { AgentIcon } from "@/shared/icons/agent";
import { effectiveAgentIcon } from "@/shared/icons/agentAppearance";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { UiButton } from "@/shared/ui/UiButton";
import { useI18n } from "@/shared/i18n";
import { useSidebarOrder } from "../hooks/useSidebarOrder";
import { workEntries, workTime, type WorkEntry } from "../lib/workNavigation";
import { SidebarOverflowText } from "./SidebarOverflowText";
import { SidebarSortableList, type SidebarDragProps } from "./SidebarSortableList";
import { RowMoreMenu } from "@/shared/ui/RowMoreMenu";
import { WorkChatHistory } from "./WorkChatHistory";
import { PinnedChatSection } from "./PinnedChatSection";
import { WorkCreate } from "./WorkCreate";
import styles from "./WorkNavigation.module.css";
import navigationStyles from "./SidebarAgentNavigation.module.css";

interface WorkNavigationProps {
  collapsed?: boolean;
  showBots?: boolean;
  onNavigate?: () => void;
  onBotCreated?: (agentKey: string) => Promise<void>;
  onSelectChat: (chatId: string) => void;
  onStartPrimary: (workerKey: string) => void;
  onResetContext?: (agentKey: string, chatId: string) => void;
  onEditAgent?: (agentKey: string) => void;
  getChatLoading: (chatId: string) => boolean;
}

export function WorkNavigation(props: WorkNavigationProps) {
  const { state } = useAppContext();
  const groups = useGroupWorkspace();
  const { t, locale } = useI18n();
  const { canMarkUnread, markUnread } = useChatUnreadAction(t);
  const [menu, setMenu] = useState<{ id: string; chatId?: string }>();
  const [expanded, setExpanded] = useState(true);
  const order = useSidebarOrder("work", "bots");
  const pins = useSidebarOrder("pinned-work", "pinned-bots");
  const rows = useMemo(() => workEntries(props.showBots === false ? [] : state.agents, state.chats, groups?.user, groups?.rooms),
    [props.showBots, state.agents, state.chats, groups?.user, groups?.rooms]);
  const [historyId, setHistoryId] = useState<string>();
  const history = rows.find(item => item.id === historyId);
  useEffect(() => {
    if (!history) setHistoryId(undefined);
  }, [history]);
  const pinnedIds = new Set(pins.ids);
  const pinned = pins.sort(rows.filter(row => pinnedIds.has(row.id)), row => row.id);
  const rest = order.sort(rows.filter(row => !pinnedIds.has(row.id)), row => row.id);
  const createBot = props.showBots === false ? undefined : props.onBotCreated;
  const showWork = props.collapsed ? rest.length > 0 : rows.length > 0 || groups?.user != null || Boolean(createBot);
  const needsAttention = (row: WorkEntry) => row.kind === "group" ? row.room.unread :
    row.chat && (isWorkerAttentionChat(row.chat) || props.getChatLoading(row.chat.chatId));

  function renderRow(row: WorkEntry, drag: SidebarDragProps, closePins?: () => void) {
    const { id } = row;
    const bot = row.kind === "bot" ? row : undefined;
    const room = row.kind === "group" ? row.room : undefined;
    const chat = bot?.chat;
    const pinned = pinnedIds.has(id);
    const compact = props.collapsed && !pinned;
    const name = bot ? agentDisplayName(bot.agent.name, bot.agent) : room!.title;
    const active = room ? groups?.current?.chatId === room.chatId : !groups?.current && (chat
      ? state.chatId === chat.chatId : !state.chatId && state.pendingNewChatAgentKey === bot?.agent.key);
    const awaiting = chat?.hasPendingAwaiting === true;
    const running = Boolean(chat && (isChatActiveRun(chat) || props.getChatLoading(chat.chatId)));
    const unread = room ? room.unread : chat && isChatUnread(chat);
    const preview = room ? room.preview || t("groupChats.noPosts") :
      chat ? String(chat.lastRunContent || chat.chatName || t("leftSidebar.navigation.primaryNoReply")).replace(/\s+/g, " ")
        : t("leftSidebar.navigation.primaryNoChat");
    const status = awaiting ? t("leftSidebar.navigation.primaryAwaiting") : running ? t("leftSidebar.navigation.primaryRunning") : "";
    const time = workTime(row.updatedAt, locale);
    const current = menu?.id === id && menu.chatId === chat?.chatId;
    const items: MenuProps["items"] = [
      { key: "pin", icon: <MaterialIcon name="push_pin" />, label: t(pinned ? "chatActions.unpin" : "chatActions.pin") },
    ];
    if (bot && chat) items.push({ key: "markUnread", icon: <MaterialIcon name="draft" />, label: t("chatActions.markUnread"),
      disabled: !current || !canMarkUnread(chat) });
    if (bot || !isGatewayBackendMode()) {
      items.push({ key: "history", icon: <MaterialIcon name="history" />,
        label: t(bot ? "work.viewWorkers" : "work.viewInternal") });
    }
    if (bot) {
      if (props.onEditAgent) items.push({ key: "settings", icon: <MaterialIcon name="settings" />, label: t("leftSidebar.editAgent") });
      if (props.onResetContext) items.push({ type: "divider" }, { key: "resetContext", icon: <MaterialIcon name="refresh" />,
        label: t("leftSidebar.navigation.resetContext"), disabled: !current || !chat || running || awaiting });
    }
    const open = () => {
      closePins?.();
      if (room) groups?.select(room.chatId);
      else if (chat) props.onSelectChat(chat.chatId);
      else if (bot) props.onStartPrimary("agent:" + bot.agent.key);
      props.onNavigate?.();
    };

    const rowProps = { ...drag, "data-work-kind": row.kind, "data-work-pinned": pinned || undefined };
    return <RowMoreMenu items={items} label={t("leftSidebar.moreActions")} ariaLabel={`${name}: ${t("leftSidebar.moreActions")}`}
      className={`${styles.row} ${drag.className}`} rowProps={rowProps} buttonClassName={styles.history}
      onOpenChange={open => setMenu(previous => open ? { id, chatId: chat?.chatId } : previous?.id === id ? undefined : previous)}
      onSelect={({ key, domEvent }) => {
        domEvent.stopPropagation();
        if (key === "pin") pins.toggle(id);
        if (key === "history") setHistoryId(id);
        if (!bot) return;
        if (key === "markUnread" && chat && current) void markUnread(chat, bot.agent.key);
        if (key === "settings") props.onEditAgent?.(bot.agent.key);
        if (key === "resetContext" && chat && current && !running && !awaiting) props.onResetContext?.(bot.agent.key, chat.chatId);
      }}>
      <button type="button" data-agent-identity={bot ? "" : undefined} data-agent-pointer-idle={bot ? "" : undefined}
        className={`${styles.item} ${active ? styles.active : ""}`}
        aria-current={active ? "page" : undefined}
        title={`${name}\n${preview}${status ? " · " + status : ""}`}
        aria-label={`${name}, ${room ? t("groupChats.title") + ", " : ""}${preview}${status ? ", " + status : ""}`}
        onClick={open}>
        <span className={styles.icon}>
          {bot ? <>
            <AgentIcon type="agent" icon={effectiveAgentIcon(bot.agent.icon, bot.agent.mode)}
              props={{ icon: { width: 36, height: 36 }, avatar: { size: 36 } }} />
            {bot.agent.workspaceDir && <span className={styles.workspace} title={bot.agent.workspaceDir}><MaterialIcon name="folder" /></span>}
          </> : <span className={styles.groupIcon}><MaterialIcon name="agent_group" /></span>}
        </span>
        {!compact && <span className={styles.body}>
          <span className={styles.top}>
            <SidebarOverflowText className={styles.name} text={name} />
            {time && <span className={styles.time}>{time}</span>}
          </span>
          <SidebarOverflowText className={styles.preview} text={preview} />
        </span>}
        {(awaiting || running || unread) && <span className={styles.status} aria-label={status || t("groupChats.unread")}>
          {awaiting ? <MaterialIcon name="front_hand" /> : running ? <MaterialIcon name="progress_activity" className={styles.loading} /> :
            room?.unreadCount && !compact ? <span className={styles.count}>{room.unreadCount > 99 ? "99+" : room.unreadCount}</span> :
              <span className={styles.unread} />}
        </span>}
      </button>
    </RowMoreMenu>;
  }

  return <>
    <PinnedChatSection
      collapsed={Boolean(props.collapsed)}
      onSelectChat={props.onSelectChat}
      getChatLoading={props.getChatLoading}
      work={{
        count: pinned.length,
        needsAttention: pinned.some(needsAttention),
        render: close => <div className={styles.fullList}>
          <SidebarSortableList items={pinned} getId={row => row.id} onMove={pins.move}
            renderItem={(row, drag) => renderRow(row, drag, close)} />
        </div>,
      }}
    />
    {showWork && <nav className={`${styles.navigation} ${props.collapsed ? styles.collapsed : styles.fullList}`} aria-label={t("work.title")}>
      {!props.collapsed && <div className={navigationStyles.heading}>
        <button className={navigationStyles.sectionTitle} type="button" aria-expanded={expanded}
          aria-label={t("work.title")} onClick={() => setExpanded(!expanded)}>
          <span>{t("work.title")}</span><MaterialIcon name={expanded ? "expand_more" : "chevron_right"} />
          {!expanded && rest.some(needsAttention) && <span className={styles.unread} />}
        </button>
        <div className={navigationStyles.headingActions}>
          {order.manual && <UiButton variant="ghost" size="sm" iconOnly className={navigationStyles.iconButton}
            title={t("work.recent")} aria-label={t("work.recent")} onClick={order.reset}><MaterialIcon name="history" /></UiButton>}
          <WorkCreate key={groups?.user} onBotCreated={createBot} onNavigate={() => { setExpanded(true); props.onNavigate?.(); }} />
        </div>
      </div>}
      {(props.collapsed || expanded) && <>
        <SidebarSortableList items={rest} getId={row => row.id} onMove={order.move} renderItem={renderRow} />
        {!props.collapsed && <GroupConnectionNotice />}
        {!props.collapsed && !rest.length && !groups?.failed && (pinned.length > 0 || groups?.user) &&
          <div className={styles.empty}>{t(pinned.length ? "work.allPinned" : "work.empty")}</div>}
      </>}
    </nav>}
    {history && <WorkChatHistory key={history.id} entry={history} onClose={() => setHistoryId(undefined)}
      onSelectChat={chatId => {
        setHistoryId(undefined);
        props.onSelectChat(chatId);
        props.onNavigate?.();
      }} />}
  </>;
}
