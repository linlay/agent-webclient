/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { createInitialState } from "@/app/state/state";
import { I18nProvider } from "@/shared/i18n";
import { WorkNavigation } from "./WorkNavigation";
import { GroupChatContext } from "@/features/chats/components/GroupChatContext";
import { resolveStorageIdentity } from "@/shared/data/auth/storageIdentity";

const mockState = createInitialState();
const mockMarkUnread = jest.fn();
const mockGetChats = jest.fn();
const mockInternal = jest.fn();
jest.mock("@/shared/data/api/requests/groupChats", () => ({ groupChats: { internal: (...args: unknown[]) => mockInternal(...args) } }));
jest.mock("@/shared/data", () => ({ ...jest.requireActual("@/shared/data"), getChats: (options: unknown) => mockGetChats(options), markChatUnread: (id: string) => mockMarkUnread(id) }));
jest.mock("@/app/state/AppContext", () => ({ useAppContext: () => ({ state: mockState, stateRef: { current: mockState }, dispatch: jest.fn() }) }));
jest.mock("@/features/chats/components/ChatActionsMenu", () => ({ ChatActionsMenu: ({ renderTrigger }: any) => renderTrigger(jest.fn()) }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => {
  localStorage.clear();
  mockState.chatPinnedOrder = [];
});

it.each([false, true])("clicking an Agent directly opens its Platform primary chat (collapsed: %s)", async collapsed => {
  mockState.agents = [
    { key: "platform", name: "Platform", mode: "BOT", workspaceDir: "/work/project", primaryChat: { chatId: "primary-chat", lastRunContent: "primary reply" } },
    { key: "empty", name: "Empty", mode: "BOT" },
  ];
  mockState.chats = [{ chatId: "newer-secondary", agentKey: "platform", updatedAt: Date.now(), lastRunContent: "secondary reply" }];
  const onSelectChat = jest.fn();
  mockGetChats.mockResolvedValue({ code: 0, data: [
    { agentKey: "platform", chatId: "newer-secondary", chatName: "分身任务" },
    { agentKey: "platform", chatId: "primary-chat", chatName: "主聊天" },
    { agentKey: "platform", chatId: "new-primary", primary: true, chatName: "另一主聊天" },
    { agentKey: "elsewhere", chatId: "unrelated", chatName: "跨智能体派工" },
  ] });
  const onStartPrimary = jest.fn();
  const onResetContext = jest.fn();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(<I18nProvider locale="zh-CN" persistLocale={false}>
    <WorkNavigation collapsed={collapsed} onSelectChat={onSelectChat} onStartPrimary={onStartPrimary} onResetContext={onResetContext} getChatLoading={() => false} />
  </I18nProvider>));
  try {
    const entry = host.querySelector<HTMLButtonElement>('button[aria-label^="Platform,"]')!;
    await act(async () => entry.click());
    expect(onSelectChat).toHaveBeenCalledWith("primary-chat");
    expect(onSelectChat).toHaveBeenCalledTimes(1);
    expect(onStartPrimary).not.toHaveBeenCalled();
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label^="Empty,"]')!.click());
    expect(onStartPrimary).toHaveBeenCalledWith("agent:empty");
    expect(onSelectChat).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[title="/work/project"]')).not.toBeNull();
    expect(host.textContent).not.toContain("secondary reply");
    expect(host.textContent).not.toContain("新建对话");
    expect(host.textContent).not.toContain("主要对话");
    if (!collapsed) {
      expect(host.textContent).toContain("primary reply");
      await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Platform: 更多操作"]')!.click());
      const history = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent?.includes("查看分身对话"))!;
      await act(async () => history.click());
      expect(mockGetChats).toHaveBeenCalledWith({ agentKey: "platform", primary: false });
      const dialog = document.querySelector('[role="dialog"]')!;
      expect(dialog.textContent).toContain("分身任务");
      expect(dialog.textContent).not.toMatch(/主聊天|跨智能体派工/);
      await act(async () => [...dialog.querySelectorAll("button")].find(el => el.textContent?.includes("分身任务"))!.click());
      expect(onSelectChat).toHaveBeenLastCalledWith("newer-secondary");
      await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Platform: 更多操作"]')!.click());
      const clear = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent?.includes("重置上下文"))!;
      await act(async () => clear.click());
      expect(onResetContext).toHaveBeenCalledWith("platform", "primary-chat");
      expect(onSelectChat).toHaveBeenCalledTimes(2);
    }
  } finally { await act(async () => root.unmount()); host.remove(); }
});

it("binds the unread menu to the primary at open time and never substitutes another chat", async () => {
  const primary = (chatId: string) => ({ chatId, lastRunId: "run", read: { isRead: true } });
  mockState.agents = [{ key: "bot", name: "Bot", mode: "BOT", primaryChat: primary("old") }];
  mockState.chats = [primary("recent")];
  mockState.wsStatus = "connected";
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const render = () => act(async () => root.render(<I18nProvider locale="zh-CN" persistLocale={false}>
    <WorkNavigation onStartPrimary={jest.fn()} onSelectChat={jest.fn()} getChatLoading={() => false} />
  </I18nProvider>));
  const toggle = () => act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Bot: 更多操作"]')!.click());
  const item = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(el => el.textContent === "标记为未读");
  try {
    await render();
    await toggle();
    expect(item()).toBeDefined();
    mockState.agents = [{ ...mockState.agents[0], primaryChat: primary("new") }];
    await render();
    expect(item()?.getAttribute("aria-disabled")).toBe("true");
    await act(async () => item()!.click());
    expect(mockMarkUnread).not.toHaveBeenCalled();
    await toggle();
    await toggle();
    mockMarkUnread.mockResolvedValue({ data: { chatId: "new", changed: true, read: { isRead: false } } });
    await act(async () => item()!.click());
    expect(mockMarkUnread).toHaveBeenCalledWith("new");
  } finally { await act(async () => root.unmount()); host.remove(); }
});

it("keeps Chat pins visible without Work and excludes BOT chats even when robots are hidden", async () => {
  mockState.agents = [
    { key: "bot", name: "Robot", mode: "BOT" },
    { key: "project", name: "Project", mode: "CODER", workspaceDir: "/project" },
  ];
  mockState.chats = [
    { chatId: "bot-chat", firstAgentKey: "bot", chatName: "BOT history" },
    { chatId: "project-chat", agentKey: "project", chatName: "Project pin" },
  ];
  mockState.chatPinnedOrder = ["bot-chat", "project-chat"];
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const render = () => act(async () => root.render(<I18nProvider locale="zh-CN" persistLocale={false}>
    <WorkNavigation showBots={false} onStartPrimary={jest.fn()} onSelectChat={jest.fn()} getChatLoading={() => false} />
  </I18nProvider>));
  try {
    await render();
    expect(host.querySelector("nav")).toBeNull();
    expect(host.querySelector('[role="separator"]')).toBeNull();
    expect(host.textContent).toContain("(1)");
    expect(host.textContent).toContain("Project pin");
    expect(host.textContent).not.toContain("BOT history");
    mockState.chatPinnedOrder = ["bot-chat"];
    await render();
    expect(host.querySelector(".pinned-chat-section")).toBeNull();
  } finally { await act(async () => root.unmount()); host.remove(); }
});

it("shows work and chat pins once, keeping their identities independent across remounts and the collapsed rail", async () => {
  mockState.agents = [
    { key: "bot", name: "Robot", mode: "BOT", primaryChat: { chatId: "old-primary" } },
    { key: "empty", name: "Empty", mode: "BOT" },
  ];
  mockState.chats = [{ chatId: "ordinary-pin", agentKey: "general", chatName: "Ordinary pin" }];
  mockState.chatPinnedOrder = ["ordinary-pin"];
  const host = document.createElement("div"); document.body.append(host);
  let root = createRoot(host);
  const onSelectChat = jest.fn(); const onStartPrimary = jest.fn();
  const botActions = { onStartPrimary };
  const render = async (collapsed = false) => {
    await act(async () => root.render(<I18nProvider locale="zh-CN" persistLocale={false}>
      <WorkNavigation {...botActions} collapsed={collapsed} onSelectChat={onSelectChat} getChatLoading={() => false} />
    </I18nProvider>));
  };
  const pin = async (name: string, label: string) => {
    await act(async () => host.querySelector<HTMLButtonElement>(`button[aria-label="${name}: 更多操作"]`)!.click());
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent?.includes(label))!;
    await act(async () => item.click());
  };
  try {
    await render();
    const heading = host.querySelector<HTMLButtonElement>('nav > div > button[aria-expanded]')!;
    expect(heading.textContent).toContain("工作");
    await act(async () => heading.click());
    expect(host.querySelector('[aria-label^="Robot,"]')).toBeNull();
    await act(async () => heading.click());
    await pin("Robot", "置顶");
    const pinned = host.querySelector('.pinned-chat-section')!;
    expect(pinned.querySelector('[data-work-pinned] [aria-label^="Robot,"]')).not.toBeNull();
    expect(pinned.querySelector('[role="separator"]')).not.toBeNull();
    expect(pinned.textContent!.indexOf("Robot")).toBeLessThan(pinned.textContent!.indexOf("Ordinary pin"));
    expect(pinned.textContent).toContain("Ordinary pin");
    expect(pinned.textContent).toContain("(2)");
    expect(host.querySelectorAll('[aria-label^="Robot,"]')).toHaveLength(1);
    expect(pinned.nextElementSibling?.textContent).toContain("工作");
    expect(pinned.nextElementSibling?.querySelector('[aria-label^="Robot,"]')).toBeNull();
    await act(async () => heading.click());
    expect(pinned.querySelector('[aria-label^="Robot,"]')).not.toBeNull();
    await act(async () => heading.click());
    expect(mockState.chatPinnedOrder).toEqual(["ordinary-pin"]);
    // Pinning an empty bot does not create a Chat.
    await pin("Empty", "置顶");
    expect(onStartPrimary).not.toHaveBeenCalled();
    await render(true);
    expect(host.querySelector("nav")).toBeNull();
    expect(host.querySelector('button[aria-label="置顶"]')).not.toBeNull();
    await act(async () => root.unmount()); root = createRoot(host);
    mockState.agents = mockState.agents.map(agent => agent.key === "bot" ? { ...agent, primaryChat: { chatId: "new-primary" } } : agent);
    await render();
    expect(host.querySelector('.pinned-chat-section')?.textContent).toContain("(3)");
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label^="Robot,"]')!.click());
    expect(onSelectChat).toHaveBeenCalledWith("new-primary");
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label^="Empty,"]')!.click());
    expect(onStartPrimary).toHaveBeenCalledWith("agent:empty");
    await pin("Robot", "取消置顶");
    expect(host.querySelector('.pinned-chat-section [aria-label^="Robot,"]')).toBeNull();
    expect(host.querySelector('.pinned-chat-section')?.nextElementSibling?.querySelector('[aria-label^="Robot,"]')).not.toBeNull();
    await render(true);
    expect(host.innerHTML.indexOf('aria-label="置顶"')).toBeLessThan(host.innerHTML.indexOf('aria-label="Robot,'));
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="置顶"]')!.click());
    const emptyPin = document.querySelector<HTMLButtonElement>('.ant-popover [data-work-pinned] button[aria-label^="Empty,"]')!;
    expect(host.querySelector('nav [aria-label^="Empty,"]')).toBeNull();
    expect(host.querySelector('nav [aria-label^="Robot,"]')).not.toBeNull();
    expect(document.querySelector('.ant-popover')?.textContent).toContain("Ordinary pin");
    expect(emptyPin).not.toBeNull();
    await act(async () => emptyPin.click());
    expect(onStartPrimary).toHaveBeenLastCalledWith("agent:empty");
  } finally { await act(async () => root.unmount()); host.remove(); }
});

it("mixes rooms and BOTs by activity, keeps pins scoped to the Link user and never opens a group as a personal Chat", async () => {
  mockState.agents = [
    { key: "same", name: "Bot", mode: "BOT", primaryChat: { chatId: "same", updatedAt: 30 } },
    { key: "other", name: "Other", mode: "BOT", primaryChat: { chatId: "p", updatedAt: 10 } },
    { key: "coder", name: "Coder", mode: "CODER" },
  ];
  mockState.chats = [{ chatId: "worker", agentKey: "other", updatedAt: 100 }];
  const select = jest.fn(), personal = jest.fn();
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const render = async (user: string) => {
    await act(async () => root.render(<I18nProvider locale="zh-CN" persistLocale={false}>
      <GroupChatContext.Provider value={{ user, select, close: jest.fn(), refreshIdentity: jest.fn(), failed: false, drafts: new Map(),
        rooms: [{ chatId: "same", title: "Team", ownerId: "alice", updatedAt: 20, unread: true, unreadCount: 5, preview: "Latest" }] }}>
        <WorkNavigation onStartPrimary={jest.fn()} onSelectChat={personal} getChatLoading={() => false} />
      </GroupChatContext.Provider>
    </I18nProvider>));
  };
  const labels = () => [...host.querySelectorAll("[data-work-kind] > button:first-child")].map(b => b.getAttribute("aria-label")?.split(",")[0]);
  try {
    await render("alice");
    expect(labels()).toEqual(["Bot", "Team", "Other"]);
    mockInternal.mockResolvedValue({ code: 0, data: {
      members: [{ memberId: "mine", key: "coder", name: "代码助手" }], memberId: "mine",
      turns: [{ question: "本群的问题", answer: "只读答复", tools: ["datetime"] }],
    } });
    const entry = host.querySelector<HTMLButtonElement>('button[aria-label^="Team,"]')!;
    await act(async () => { entry.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); });
    const internal = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent === "查看内部对话")!;
    await act(async () => internal.click());
    expect(mockInternal).toHaveBeenCalledWith("same", undefined);
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("本群的问题");
    expect(dialog.textContent).toContain("只读答复");
    expect(dialog.textContent).toContain("datetime");
    expect(dialog.querySelector("textarea")).toBeNull();
    expect(select).not.toHaveBeenCalled();
    expect(personal).not.toHaveBeenCalled();
    await render("bob");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await render("alice");
    expect(host.textContent).toContain("Latest");
    expect(host.textContent).toContain("5");
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label^="Team,"]')!.click());
    expect(select).toHaveBeenCalledWith("same");
    expect(personal).not.toHaveBeenCalled();
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Team: 更多操作"]')!.click());
    const pin = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find(item => item.textContent === "置顶");
    await act(async () => pin!.click());
    expect(labels()).toEqual(["Team", "Bot", "Other"]);
    expect(host.querySelector(".pinned-chat-section")?.textContent).toContain("(1)");
    expect(host.querySelector('.pinned-chat-section [role="separator"]')).toBeNull();
    expect(host.querySelector('nav [data-work-kind="group"]')).toBeNull();
    await act(async () => host.querySelector<HTMLButtonElement>('.pinned-chat-section [aria-label^="Team,"]')!.click());
    expect(personal).not.toHaveBeenCalled();
    expect(select).toHaveBeenCalledTimes(2);
    await render("bob");
    expect(host.querySelector(".pinned-chat-section")).toBeNull();
    expect(labels()).toEqual(["Bot", "Team", "Other"]);
    await render("");
    expect(labels()).toEqual(["Bot", "Other"]);
    await render("alice");
    expect(labels()).toEqual(["Team", "Bot", "Other"]);
  } finally { await act(async () => root.unmount()); host.remove(); }
});

it("adopts the old BOT pin order without adding personal chat pins", async () => {
  mockState.agents = [{ key: "a", name: "A", mode: "BOT" }, { key: "b", name: "B", mode: "BOT" }];
  const identity = resolveStorageIdentity(mockState.accessToken);
  localStorage.setItem("agent-webclient:sidebar-order:v1:" + JSON.stringify([identity, "pinned-bots"]), JSON.stringify(["b"]));
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () => root.render(<I18nProvider locale="zh-CN" persistLocale={false}>
      <WorkNavigation onStartPrimary={jest.fn()} onSelectChat={jest.fn()} getChatLoading={() => false} />
    </I18nProvider>));
    expect(host.querySelector("[data-work-kind]")?.getAttribute("data-work-pinned")).toBe("true");
    expect(host.querySelector("[data-work-kind]")?.textContent).toContain("B");
  } finally { await act(async () => root.unmount()); host.remove(); }
});
