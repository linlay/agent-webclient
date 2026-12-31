import { CLIENT_ROUTE_PARAMS } from "@/shared/utils/mobileRoutes";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Drawer } from "antd";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAppDispatch, useAppState } from "@/app/state/AppContext";
import { useI18n } from "@/shared/i18n";
import { LeftSidebar } from "./LeftSidebar";
import { RightSidebar } from "./sidebar/right/RightSidebar";
import type { MainChat } from "@/features/chats/hooks/useMainChat";
import { TopNav } from "./TopNav";
import { MobileSwipeDrawer, type MobileSwipeDrawerHandle } from "@/shared/ui/MobileSwipeDrawer";
import styles from "./MobileLayout.module.css";
import { useMobileViewport } from "./hooks/useMobileViewport";
import { useMobileSwipeGestures } from "@/shared/ui/hooks/useMobileSwipeGestures";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { useCommandOverlayOpen } from "@/features/command-center/components/CommandOverlayProvider";
import { useMemoryOverlayState } from "@/features/memory/components/MemoryOverlayProvider";
import {
  MobilePageHeaderActionProvider,
  MobilePageHeaderActionSlot,
} from "@/shared/ui/MobilePageHeaderAction";

export function MobileLayout({ children, conversationSearch, overlays, mainChat }: { mainChat?: MainChat; children: React.ReactNode; conversationSearch: string; overlays: React.ReactNode }) {
  const state = useAppState();
  const dispatch = useAppDispatch();
  const { t } = useI18n();
  const location = useLocation();
  const navigate = useNavigate();
  const group = mainChat?.group;
  const contentOpen = !group && state.rightSidebarOpen;
  // This route is shared. Do not leave a personal deep link in the address
  // bar when switching to a room, or it will take precedence on reload.
  const previousGroup = useRef<string>();
  useEffect(() => {
    const changed = previousGroup.current !== group?.key;
    previousGroup.current = group?.key;
    if (!changed || !group || location.pathname !== "/mobile") return;
    const params = new URLSearchParams(location.search);
    if (!params.has("chatId") && !params.has("agentKey")) return;
    for (const key of CLIENT_ROUTE_PARAMS) params.delete(key);
    void navigate({ pathname: location.pathname, search: params.toString() }, { replace: true });
  }, [group?.key, location.pathname, location.search, navigate]);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [settingsMenuReopenToken, setSettingsMenuReopenToken] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const conversation = useRef<HTMLDivElement>(null);
  const navigationDrawer = useRef<MobileSwipeDrawerHandle>(null);
  const contentDrawer = useRef<MobileSwipeDrawerHandle>(null);
  // 从设置菜单进入页面时记下离开的会话地址；页面抽屉关闭并回到这个地址时，
  // 就把导航抽屉和设置菜单恢复原样。
  const settingsPageReturnPathRef = useRef("");
  // 快捷入口（自动化/知识库/记忆）打开的全屏面板同理由导航抽屉发起，
  // 面板收起后同样回到导航抽屉。
  const quickActionReturnPathRef = useRef("");
  const commandOverlayOpen = useCommandOverlayOpen();
  const { isMemoryOpen } = useMemoryOverlayState();
  const overlayOpen = commandOverlayOpen || isMemoryOpen;
  const previousOverlayOpenRef = useRef(overlayOpen);
  useMobileViewport(root);
  const pageOpen = location.pathname !== "/mobile";

  const openNavigation = useCallback(() => {
    setNavigationOpen(true);
    if (state.rightSidebarOpen) dispatch({ type: "CLOSE_RIGHT_SIDEBAR" });
  }, [dispatch, state.rightSidebarOpen]);
  const closeNavigation = useCallback(() => setNavigationOpen(false), []);
  const openContent = useCallback(() => {
    setNavigationOpen(false);
    dispatch({ type: "OPEN_RIGHT_SIDEBAR", tab: "overview" });
  }, [dispatch]);
  const closeContent = useCallback(() => dispatch({ type: "CLOSE_RIGHT_SIDEBAR" }), [dispatch]);

  useMobileSwipeGestures({
    rootRef: root,
    left: { ref: navigationDrawer, open: navigationOpen, onOpen: openNavigation, onClose: closeNavigation },
    right: { ref: contentDrawer, open: contentOpen, onOpen: openContent, onClose: closeContent },
    disabled: pageOpen,
  });

  useEffect(() => {
    const close = () => setNavigationOpen(false);
    const events = ["agent:load-chat", "agent:start-new-conversation", "agent:select-worker"];
    events.forEach(type => window.addEventListener(type, close));
    return () => events.forEach(type => window.removeEventListener(type, close));
  }, []);
  useEffect(() => { setNavigationOpen(false); }, [location.pathname]);
  // Only one drawer is present at a time: opening content from a link keeps the
  // navigation from lingering underneath.
  useEffect(() => {
    if (state.rightSidebarOpen) setNavigationOpen(false);
  }, [state.rightSidebarOpen]);
  // The screen behind an open drawer is not part of the interaction or the
  // accessibility tree until it closes again.
  const drawerOpen = navigationOpen || contentOpen;
  useEffect(() => {
    const element = conversation.current;
    if (!element) return;
    element.inert = drawerOpen;
    return () => { element.inert = false; };
  }, [drawerOpen]);

  const returnToConversation = () => void navigate(`/mobile${conversationSearch}`);
  const markSettingsPageOpened = useCallback(() => {
    settingsPageReturnPathRef.current = `${location.pathname}${location.search}`;
  }, [location.pathname, location.search]);
  // 页面抽屉的关闭动画结束后再恢复菜单，避免导航抽屉和底部菜单盖在还
  // 在退场的页面上。只有回到当初离开的会话（而不是跳到别的会话）才恢复。
  const handlePageDrawerOpenChange = useCallback((open: boolean) => {
    if (open || !settingsPageReturnPathRef.current) return;
    const returnPath = settingsPageReturnPathRef.current;
    settingsPageReturnPathRef.current = "";
    if (`${location.pathname}${location.search}` !== returnPath) return;
    setNavigationOpen(true);
    setSettingsMenuReopenToken(token => token + 1);
  }, [location.pathname, location.search]);
  const markQuickActionOpened = useCallback(() => {
    quickActionReturnPathRef.current = `${location.pathname}${location.search}`;
  }, [location.pathname, location.search]);
  // 全屏面板收起后回到导航抽屉；若面板里跳到了别的会话则不打扰。
  useEffect(() => {
    const wasOpen = previousOverlayOpenRef.current;
    previousOverlayOpenRef.current = overlayOpen;
    if (overlayOpen || !wasOpen || !quickActionReturnPathRef.current) return;
    const returnPath = quickActionReturnPathRef.current;
    quickActionReturnPathRef.current = "";
    if (`${location.pathname}${location.search}` !== returnPath) return;
    setNavigationOpen(true);
  }, [overlayOpen, location.pathname, location.search]);
  return <div ref={root} id="app" className={`${styles.root} layout-mobile`}>
    <div ref={conversation} className={styles.conversation} data-main-chat-mode={mainChat?.mode ?? "chat"} data-new-chat={!group && !state.chatId || undefined}>
      <TopNav mainChat={mainChat} mobile onOpenNavigation={openNavigation} />
      {children}
    </div>
    <MobileSwipeDrawer ref={navigationDrawer} side="left" open={navigationOpen}
      onClose={closeNavigation} ariaLabel={t("mobile.navigation")} className={styles.navigation}>
      <LeftSidebar mobile onClose={closeNavigation}
        onSettingsPageOpen={markSettingsPageOpened}
        onQuickActionOpen={markQuickActionOpened}
        settingsMenuReopenToken={settingsMenuReopenToken} />
    </MobileSwipeDrawer>
    {!group && <MobileSwipeDrawer ref={contentDrawer} side="right" open={contentOpen}
      onClose={closeContent} ariaLabel={t("mobile.content")} className={styles.panel}>
      <RightSidebar mobile />
    </MobileSwipeDrawer>}
    <MobilePageHeaderActionProvider>
      <Drawer rootClassName={`${styles.drawer} ${styles.page}`} title={t("mobile.backToChat")}
        placement="right" width="100%" open={pageOpen} onClose={returnToConversation}
        afterOpenChange={handlePageDrawerOpenChange}
        getContainer={false} extra={<MobilePageHeaderActionSlot />} push={false}
        closeIcon={<MaterialIcon name="keyboard_arrow_right" style={{ width: 20, height: 20, fontSize: 20 }} />}
        styles={{ body: { padding: 0, overflow: "auto" } }}>
        <Outlet />
      </Drawer>
    </MobilePageHeaderActionProvider>
    {overlays}
  </div>;
}
