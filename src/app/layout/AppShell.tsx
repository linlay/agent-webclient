import { ConversationFileDropProvider, useConversationFileDropTarget } from "@/shared/ui/ConversationFileDrop";
import { bindCssModuleClasses } from "@/shared/utils/cssModuleClasses";
import appPresentation from "@/app/layout/ShellPresentation.module.css";
import { ConversationSurfaceProvider } from "@/features/conversation/components/ConversationSurfaceProvider";
import { TimelineTextSearchProvider } from "@/features/timeline/components/TimelineTextSearchProvider";
import React, { useMemo } from "react";
import { useAppState } from "@/app/state/AppContext";
import { TopNav } from "@/app/layout/TopNav";
import { GroupChatProvider } from "@/features/chats/components/GroupChats";
import { useActiveGroup } from "@/features/chats/components/GroupChatContext";
import { GroupConversation } from "@/features/chats/components/GroupConversation";
import { GroupComposer } from "@/features/composer/components/GroupComposer";
import { BottomDock } from "@/app/layout/BottomDock";
import { LeftSidebar } from "@/app/layout/LeftSidebar";
import { RightSidebar } from "@/app/layout/sidebar/right/RightSidebar";
import { ConnectedConversationStage } from "@/features/timeline/components/ConnectedConversationStage";
import { ShellOverlays } from "@/app/layout/ShellOverlays";
import { SettingsOverlayProvider } from "@/features/settings/components/SettingsOverlayProvider";
import { MemoryOverlayProvider } from "@/features/memory/components/MemoryOverlayProvider";
import { CommandOverlayProvider } from "@/features/command-center/components/CommandOverlayProvider";
import { GlobalSearchOverlayProvider } from "@/features/search/components/GlobalSearchOverlayProvider";
import { useAppRuntimes } from "@/app/layout/hooks/useAppRuntimes";
import { useDeriveChatAction } from "@/features/conversation/hooks/useDeriveChatAction";
import { useRunFeedbackAction } from "@/features/conversation/hooks/useRunFeedbackAction";
import { TerminalDock, resolveTerminalDockWorkspaceKey } from "./TerminalDock";
import { resolveCurrentWorkerSummary, workerShowsTerminal } from "@/features/workers/lib/currentWorker";
import { GlobalShortcutLayer } from "@/features/shortcuts/components/GlobalShortcutLayer";
import { MobileLayout } from "./MobileLayout";
const presentationClasses = bindCssModuleClasses({ ...appPresentation });


const APP_SHELL_BASE_CLASS =
  presentationClasses("app-shell layout-desktop-fixed tw:grid tw:h-screen tw:overflow-hidden tw:bg-[var(--shell-page-bg)] tw:grid-rows-[minmax(0,1fr)] tw:[&_.drawer-close]:hidden tw:[&_.left-sidebar]:col-start-1 tw:[&_.left-sidebar]:row-start-1 tw:[&_.left-sidebar]:min-w-0 tw:[&_.right-sidebar]:relative tw:[&_.right-sidebar]:col-start-3 tw:[&_.right-sidebar]:row-start-1 tw:[&_.right-sidebar]:translate-x-0 tw:[&_.app-shell-center]:col-start-2 tw:[&_.app-shell-center]:row-start-1");
const APP_SHELL_CENTER_CLASS =
  "app-shell-center tw:relative tw:flex tw:min-h-0 tw:min-w-0 tw:flex-col";
const APP_SHELL_COLUMN_CLASS_BY_STATE = {
  closedDebug:
    "left-drawer-closed desktop-debug-enabled tw:grid-cols-[var(--left-sidebar-close-width)_minmax(420px,1fr)_var(--right-sidebar-width)]",
  openDebug:
    "left-drawer-open desktop-debug-enabled tw:grid-cols-[var(--left-sidebar-width)_minmax(420px,1fr)_var(--right-sidebar-width)] tw:[&_.left-sidebar]:w-[var(--left-sidebar-width)] tw:[&_.left-sidebar]:min-w-[var(--left-sidebar-width)] tw:[&_.left-sidebar]:pointer-events-auto",
  closedNoDebug:
    "left-drawer-closed desktop-debug-disabled tw:grid-cols-[var(--left-sidebar-close-width)_minmax(420px,1fr)_0] tw:[&_.right-sidebar]:w-0 tw:[&_.right-sidebar]:min-w-0 tw:[&_.right-sidebar]:translate-x-full tw:[&_.right-sidebar]:border-l-0 tw:[&_.right-sidebar]:pointer-events-none",
  openNoDebug:
    "left-drawer-open desktop-debug-disabled tw:grid-cols-[var(--left-sidebar-width)_minmax(420px,1fr)_0] tw:[&_.left-sidebar]:w-[var(--left-sidebar-width)] tw:[&_.left-sidebar]:min-w-[var(--left-sidebar-width)] tw:[&_.left-sidebar]:pointer-events-auto tw:[&_.right-sidebar]:w-0 tw:[&_.right-sidebar]:min-w-0 tw:[&_.right-sidebar]:translate-x-full tw:[&_.right-sidebar]:border-l-0 tw:[&_.right-sidebar]:pointer-events-none",
} as const;

interface AppShellProps {
  presentation?: "desktop" | "mobile";
  targetChatId?: string;
  conversationSearch?: string;
}

export const AppShell: React.FC<AppShellProps> = (props) => (
  <ConversationSurfaceProvider expectedChatId={props.targetChatId}>
    <TimelineTextSearchProvider>
      <ConversationFileDropProvider>
        <GroupChatProvider targetChatId={props.targetChatId}><AppShellContent {...props} /></GroupChatProvider>
      </ConversationFileDropProvider>
    </TimelineTextSearchProvider>
  </ConversationSurfaceProvider>
);

const AppShellContent: React.FC<AppShellProps> = ({ presentation = "desktop", targetChatId, conversationSearch = "" }) => {
  const mobile = presentation === "mobile";
  const state = useAppState();
  const group = useActiveGroup();
  // The composer owns the drop receiver; the whole center column accepts the
  // drop so the hint drawn over it never lands on a navigation target.
  const conversationFileDrop = useConversationFileDropTarget();

  /* Initialize business logic hooks */
  useAppRuntimes({ targetChatId });
  const deriveChatAction = useDeriveChatAction();
  const onFeedback = useRunFeedbackAction();

  const currentWorker = useMemo(
    () => resolveCurrentWorkerSummary(state),
    [state],
  );
  const effectiveTerminalDockOpen = !group && state.terminalDockOpen && workerShowsTerminal(currentWorker);
  const desktopRightSidebarVisible = !group && state.rightSidebarOpen;

  const emptyLayoutClass = !group && !state.chatId ? "timeline-empty-layout" : "";
  const columnClass = desktopRightSidebarVisible
    ? state.leftDrawerOpen
      ? APP_SHELL_COLUMN_CLASS_BY_STATE.openDebug
      : APP_SHELL_COLUMN_CLASS_BY_STATE.closedDebug
    : state.leftDrawerOpen
      ? APP_SHELL_COLUMN_CLASS_BY_STATE.openNoDebug
      : APP_SHELL_COLUMN_CLASS_BY_STATE.closedNoDebug;

  const conversation = group ? (
    <GroupConversation key={group.chatId} room={group}
      renderComposer={props => <BottomDock><GroupComposer {...props} /></BottomDock>} />
  ) : <>
    <ConnectedConversationStage surfaceMode="main" deriveChatAction={deriveChatAction} onFeedback={onFeedback} />
    <BottomDock />
    {effectiveTerminalDockOpen && currentWorker ? (
      <TerminalDock agentKey={currentWorker.sourceId}
        workspaceKey={resolveTerminalDockWorkspaceKey(currentWorker)} worker={currentWorker} mobile={mobile} />
    ) : null}
  </>;

  return (
    <MemoryOverlayProvider>
    <SettingsOverlayProvider>
      <CommandOverlayProvider>
        <GlobalSearchOverlayProvider>
          <GlobalShortcutLayer />
          {mobile ? <MobileLayout conversationSearch={conversationSearch}
            overlays={<ShellOverlays commandOverlayVariant="mobile" settingsOverlayVariant="mobile" />}>
            {conversation}
          </MobileLayout> : <div
            className={[
              APP_SHELL_BASE_CLASS,
              columnClass,
              emptyLayoutClass,
              effectiveTerminalDockOpen ? "terminal-dock-open" : "",
            ]
              .filter(Boolean)
              .join(" ")}
            id="app"
          >
            <LeftSidebar />
            <div data-agent-pointer-surface={!group && !state.chatId ? "" : undefined} className={APP_SHELL_CENTER_CLASS} {...(group ? {} : conversationFileDrop.handlers)}>
              {!group && <TopNav />}
              {conversation}
            </div>
            {!group && <RightSidebar />}
            <ShellOverlays />
          </div>}
        </GlobalSearchOverlayProvider>
      </CommandOverlayProvider>
    </SettingsOverlayProvider>
    </MemoryOverlayProvider>
  );
};
