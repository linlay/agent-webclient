import { agentDisplayName } from "@/shared/utils/agentDisplayName";
import { effectiveAgentIcon } from "@/shared/icons/agentAppearance";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dropdown, Tooltip } from "antd";
import { useActiveGroup } from "@/features/chats/components/GroupChatContext";
import { useAppContext } from "@/app/state/AppContext";
import { AgentIcon } from "@/shared/icons/agent";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { UiButton } from "@/shared/ui/UiButton";
import { useI18n } from "@/shared/i18n";
import type { WorkerConversationRow, WorkerRow } from "../lib/workerState";
import { GENERAL_CHAT_LIMIT, GENERAL_CHAT_MAX, PROJECT_CHAT_LIMIT, PROJECT_CHAT_MAX, selectGeneralSidebarChats, splitSidebarWorkers } from "../lib/sidebarNavigation";
import { useSidebarChatPreviews } from "../hooks/useSidebarChatPreviews";
import { AGENT_MENU_MAX_HEIGHT, getAgentMenuMaxHeight } from "../lib/agentMenuLayout";
import { WorkerChatPreviewItem } from "./WorkerChatPreviewItem";
import { WorkerActionsMenu, type WorkerActionHandlers } from "./WorkerActionsMenu";
import type { TerminalAgentTerminalStatus } from "@/features/terminal/lib/terminalStatusActivity";
import styles from "./SidebarAgentNavigation.module.css";
import { useSidebarOrder } from "../hooks/useSidebarOrder";
import { SidebarSortableList, type SidebarDragProps } from "./SidebarSortableList";

function ProjectChatList({ agentKey, chats, limit, renderChat }: {
  agentKey: string;
  chats: WorkerConversationRow[];
  limit: number;
  renderChat: (chat: WorkerConversationRow, showOwner: boolean, drag: SidebarDragProps) => React.ReactNode;
}) {
  const order = useSidebarOrder(`project-chats:${agentKey}`);
  return <SidebarSortableList items={order.sort(chats, chat => chat.chatId).slice(0, limit)}
    getId={chat => chat.chatId} onMove={order.move} renderItem={(chat, drag) => renderChat(chat, false, drag)} />;
}

export function SidebarAgentNavigation(props: {
  generalAgentKey: string;
  onSelectGeneralAgent: (workerKey: string) => void;
  onNewConversation: (workerKey: string) => void;
  onNewProject: () => void;
  creatingProject: boolean;
  onSelectChat: (chatId: string) => void;
  onOpenHistory: (agentKey?: string) => void;
  getChatLoading: (chatId: string) => boolean;
  chatsByWorker: Map<string, WorkerConversationRow[]>;
  workerActions: WorkerActionHandlers;
  terminalStatuses: ReadonlyMap<string, TerminalAgentTerminalStatus>;
  excludeAgentKeys?: ReadonlySet<string>;
}) {
  const { state } = useAppContext();
  const inGroup = Boolean(useActiveGroup());
  const { t } = useI18n();
  const [timeSortAscending, setTimeSortAscending] = useState(false);
  const generalOrder = useSidebarOrder("chats");
  const projectOrder = useSidebarOrder("projects");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(state.workerSelectionKey ? [state.workerSelectionKey] : []));
  const [generalOpen, setGeneralOpen] = useState(true);
  const [projectsOpen, setProjectsOpen] = useState(true);
  // 智能体选择菜单的高度上限：按触发器位置和视口高度收口，智能体多了就在菜单内滚动，
  // 否则菜单会一直向下撑出视口。默认值保证首次打开也不会先闪出一屏高菜单。
  const agentSelectorRef = useRef<HTMLButtonElement>(null);
  const [agentMenuOpen, setAgentMenuOpen] = useState(false);
  const [agentMenuMaxHeight, setAgentMenuMaxHeight] = useState(AGENT_MENU_MAX_HEIGHT);
  const measureAgentMenu = useCallback(() => {
    const anchor = agentSelectorRef.current?.getBoundingClientRect();
    if (!anchor) return;
    setAgentMenuMaxHeight(getAgentMenuMaxHeight(anchor, window.innerHeight));
  }, []);
  useEffect(() => {
    if (!agentMenuOpen) return;
    // 菜单打开时窗口变矮，上限也要跟着收，否则仍会溢出。
    measureAgentMenu();
    window.addEventListener("resize", measureAgentMenu);
    return () => window.removeEventListener("resize", measureAgentMenu);
  }, [agentMenuOpen, measureAgentMenu]);
  const visibleAgents = useMemo(() => state.agents.filter(agent => !props.excludeAgentKeys?.has(agent.key)), [state.agents, props.excludeAgentKeys]);
  const groups = useMemo(() => splitSidebarWorkers(state.workerRows.filter(row => !props.excludeAgentKeys?.has(row.sourceId)), visibleAgents), [state.workerRows, visibleAgents, props.excludeAgentKeys]);
  const catalogKey = visibleAgents.map(agent => `${agent.key}:${String(agent.workspaceDir || "").trim()}`).join("|");
  const preview = useSidebarChatPreviews(true, catalogKey, groups.general.length > 0,
    props.excludeAgentKeys?.size ? groups.general.map(row => row.sourceId) : undefined);
  const generalChats = selectGeneralSidebarChats({ chats: state.chats.filter(chat => !props.excludeAgentKeys?.has(chat.agentKey || chat.firstAgentKey || "")), agents: visibleAgents, fetchedIds: preview.fetchedIds, pinnedOrder: state.chatPinnedOrder, sortDirection: timeSortAscending ? "asc" : "desc" });
  const generalLimit = preview.limits.general || GENERAL_CHAT_LIMIT;
  const selectedGeneral = groups.general.find(row => row.key === props.generalAgentKey);
  const icons = new Map(state.agents.map(agent => [agent.key, effectiveAgentIcon(agent.icon, agent.mode)]));
  const allProjectsExpanded = groups.projects.length > 0 && groups.projects.every(row => expanded.has(row.key));
  const toggleAllProjects = () => setExpanded(value => {
    const next = new Set(value);
    for (const row of groups.projects) {
      if (allProjectsExpanded) next.delete(row.key); else next.add(row.key);
    }
    return next;
  });

  useEffect(() => {
    if (state.workerSelectionKey) setExpanded(value => new Set(value).add(state.workerSelectionKey));
  }, [state.workerSelectionKey]);

  const chatRow = (chat: WorkerConversationRow, showOwner: boolean, drag?: SidebarDragProps) => {
    const agent = state.agents.find(item => item.key === chat.agentKey);
    return <WorkerChatPreviewItem key={chat.chatId} chat={chat}
      isActive={!inGroup && state.chatId === chat.chatId} loading={props.getChatLoading(chat.chatId)}
      onClick={() => props.onSelectChat(chat.chatId)}
      ownerLabel={showOwner ? agentDisplayName(agent?.name || chat.agentKey || "", agent) : undefined}
      ownerType={showOwner && agent ? "agent" : undefined} ownerIcon={agent?.icon}
      ownerPosition="before" dragProps={drag} />;
  };
  const footer = (key: string, canShowMore: boolean, agentKey?: string) => <div className={styles.footer}>
    {canShowMore && <UiButton size="mini" variant="ghost" disabled={preview.pending[key]}
      onClick={() => preview.showMore(key)}>{t("leftSidebar.navigation.showMore")}</UiButton>}
    <UiButton size="mini" variant="ghost" onClick={() => props.onOpenHistory(agentKey)}>{t("leftSidebar.navigation.showHistory")}</UiButton>
    {preview.pending[key] && <MaterialIcon name="progress_activity" className={styles.loading} />}
    {preview.errors[key] && <UiButton size="mini" variant="ghost" title={preview.errors[key]}
      onClick={() => preview.retry(key)}>{t("leftSidebar.navigation.retry")}</UiButton>}
  </div>;
  const toggleProject = (row: WorkerRow) => setExpanded(value => {
    const next = new Set(value);
    if (next.has(row.key)) next.delete(row.key); else next.add(row.key);
    return next;
  });

  return <div className={styles.navigation}>
    {(groups.general.length > 0 || !props.excludeAgentKeys?.size) && <section aria-label={t("leftSidebar.navigation.chats")}>
      <div className={styles.heading}>
        <button className={styles.sectionTitle} type="button" aria-expanded={generalOpen} onClick={() => setGeneralOpen(!generalOpen)}>
          <span>{t("leftSidebar.navigation.chats")}</span><MaterialIcon name={generalOpen ? "expand_more" : "chevron_right"} />
        </button>
        <div className={styles.headingActions}>
          {selectedGeneral && <Dropdown trigger={["click"]}
            onOpenChange={open => { setAgentMenuOpen(open); if (open) measureAgentMenu(); }}
            menu={{
              selectedKeys: [selectedGeneral.key],
              style: { maxHeight: agentMenuMaxHeight, overflowY: "auto" },
              onClick: ({ key }) => props.onSelectGeneralAgent(key),
              items: groups.general.map(row => ({ key: row.key, label: <span className={styles.agentMenuIdentity}>
                <AgentIcon interactive={false} type="agent" icon={icons.get(row.sourceId)} props={{ icon: { width: 16, height: 16 }, avatar: { size: 16 } }} />
                <span>{row.displayName}</span>
              </span> })),
            }}>
            <UiButton ref={agentSelectorRef} data-agent-pointer-idle="" data-agent-identity="" data-menu-open={agentMenuOpen || undefined} className={`${styles.agentSelector} ${styles.headingHoverAction}`} size="mini" variant="ghost" title={t("leftSidebar.navigation.chooseAgent")}>
              <AgentIcon type="agent" icon={icons.get(selectedGeneral.sourceId)} props={{ icon: { width: 14, height: 14 }, avatar: { size: 14 } }} />
              <span>{selectedGeneral.displayName}</span><MaterialIcon name="expand_more" />
            </UiButton>
          </Dropdown>}
          <Tooltip title={t(timeSortAscending ? "leftSidebar.sort.timeAsc" : "leftSidebar.sort.timeDesc")}>
            <UiButton className={`${styles.iconButton} ${styles.headingHoverAction}`} size="mini" variant="ghost" iconOnly
              aria-label={t(timeSortAscending ? "leftSidebar.sort.timeAsc" : "leftSidebar.sort.timeDesc")}
              onClick={() => { setTimeSortAscending(value => !value); generalOrder.reset(); }}>
              <MaterialIcon name="list_arrow" className={timeSortAscending ? styles.sortAscending : undefined} />
            </UiButton>
          </Tooltip>
          <UiButton className={styles.iconButton} size="mini" variant="ghost" iconOnly
            aria-label={t("leftSidebar.newConversation")} title={t("leftSidebar.newConversation")} disabled={!selectedGeneral}
            onClick={() => selectedGeneral && props.onNewConversation(selectedGeneral.key)}><MaterialIcon name="edit_square" /></UiButton>
        </div>
      </div>
      {generalOpen && <>
        <SidebarSortableList items={generalOrder.sort(generalChats, chat => chat.chatId).slice(0, generalLimit)}
          getId={chat => chat.chatId} onMove={generalOrder.move} renderItem={(chat, drag) => chatRow(chat, true, drag)} />
        {generalChats.length === 0 && !preview.pending.general && <div className={styles.empty}>{t("leftSidebar.navigation.noChats")}</div>}
        {footer("general", generalLimit < GENERAL_CHAT_MAX && (generalChats.length > generalLimit || preview.moreAvailable.general === true))}
      </>}
    </section>}
    {(groups.projects.length > 0 || !props.excludeAgentKeys?.size) && <section className={styles.projects} aria-label={t("leftSidebar.navigation.projects")}>
      <div className={styles.heading}>
        <button className={styles.sectionTitle} type="button" aria-expanded={projectsOpen} onClick={() => setProjectsOpen(!projectsOpen)}>
          <span>{t("leftSidebar.navigation.projects")}</span><MaterialIcon name={projectsOpen ? "expand_more" : "chevron_right"} />
        </button>
        <div className={styles.headingActions}>
          {projectsOpen && <UiButton className={`${styles.iconButton} ${styles.headingHoverAction} ui-icon-hover-24`} size="mini" variant="ghost" iconOnly
            disabled={groups.projects.length === 0} onClick={toggleAllProjects}
            title={t(allProjectsExpanded ? "leftSidebar.navigation.collapseProjects" : "leftSidebar.navigation.expandProjects")}
            aria-label={t(allProjectsExpanded ? "leftSidebar.navigation.collapseProjects" : "leftSidebar.navigation.expandProjects")}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
              <path d={allProjectsExpanded ? "m6 3 6 6 6-6" : "m6 9 6-6 6 6"} />
              <path d={allProjectsExpanded ? "m6 21 6-6 6 6" : "m6 15 6 6 6-6"} />
              <path d="M3 12h18" />
            </svg>
          </UiButton>}
          <UiButton className={styles.iconButton} size="mini" variant="ghost" iconOnly disabled={props.creatingProject}
            onClick={props.onNewProject} title={t("topNav.newProject")} aria-label={t("topNav.newProject")}><MaterialIcon name="create_new_folder" /></UiButton>
        </div>
      </div>
      {projectsOpen && <SidebarSortableList items={projectOrder.sort(groups.projects, row => row.key)} getId={row => row.key} onMove={projectOrder.move} renderItem={(row, drag) => {
        const open = expanded.has(row.key);
        const limit = preview.limits[row.key] || PROJECT_CHAT_LIMIT;
        const chats = (props.chatsByWorker.get(row.key) || []).filter(chat => !chat.pinned && !state.chatPinnedOrder?.includes(chat.chatId));
        const agent = state.agents.find(item => item.key === row.sourceId);
        const status = props.terminalStatuses.get(row.sourceId);
        const attention = chats.some(chat => chat.hasPendingAwaiting || chat.hasActiveRun || chat.isRead === false) || (agent?.stats?.unreadCount || 0) > 0;
        return <div className={styles.project} key={row.key}>
          <div {...drag} className={`${styles.projectHead} ${drag.className}`}>
            <WorkerActionsMenu row={row} trigger={["contextMenu"]} {...props.workerActions}>
              <div data-agent-pointer-idle="" data-agent-identity="" className={`${styles.projectButton} ${state.workerSelectionKey === row.key ? styles.selectedProject : ""}`} role="button" tabIndex={0}
                aria-label={row.displayName} aria-expanded={open} onClick={() => toggleProject(row)}
                onKeyDown={event => { if (event.key === " " || event.key === "Enter") { event.preventDefault(); toggleProject(row); } }}>
                <AgentIcon type="agent" icon={icons.get(row.sourceId)} props={{ icon: { width: 18, height: 18 }, avatar: { size: 18 } }} />
                <span className={styles.projectName} title={row.workspaceDir || row.displayName}>{row.displayName}</span>
                {status && <MaterialIcon name="terminal" className={status === "busy" ? styles.loading : styles.terminal} />}
                {attention && <span className={styles.attention} />}
              </div>
            </WorkerActionsMenu>
            <div className={styles.projectActions}>
              <WorkerActionsMenu row={row} {...props.workerActions}><UiButton size="mini" variant="ghost" iconOnly className={`${styles.iconButton} ${styles.projectMore} ui-icon-hover-24`}
                aria-label={t("leftSidebar.moreActions")}><MaterialIcon name="more_horiz" /></UiButton></WorkerActionsMenu>
              <UiButton size="mini" variant="ghost" iconOnly className={`${styles.iconButton} ui-icon-hover-24`} aria-label={t("leftSidebar.newConversation")}
                onClick={() => props.onNewConversation(row.key)}><MaterialIcon name="edit_square" /></UiButton>
            </div>
          </div>
          {open && <div className={styles.projectChats}>
            <ProjectChatList agentKey={row.sourceId} chats={chats} limit={limit} renderChat={chatRow} />
            {chats.length === 0 && <div className={styles.empty}>{t("leftSidebar.navigation.noChats")}</div>}
            {footer(row.key, limit < PROJECT_CHAT_MAX && (chats.length > limit || preview.moreAvailable[row.key] === true || (preview.moreAvailable[row.key] === undefined && (agent?.stats?.totalCount || 0) > limit)), row.sourceId)}
          </div>}
        </div>;
      }} />}
      {projectsOpen && groups.projects.length === 0 && <div className={styles.empty}>{t("leftSidebar.navigation.noProjects")}</div>}
    </section>}
  </div>;
}
