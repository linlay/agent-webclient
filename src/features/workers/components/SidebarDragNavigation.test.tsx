/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createInitialState } from "@/app/state/state";
import { I18nProvider } from "@/shared/i18n";
import { buildWorkerRows } from "../lib/workerListFormatter";
import { SidebarAgentNavigation } from "./SidebarAgentNavigation";
import { WorkNavigation } from "./WorkNavigation";
import { resolveStorageIdentity } from "@/shared/data/auth/storageIdentity";
import { SidebarTouchContext } from "./SidebarTouchContext";

const mockState = createInitialState();
const mockUpdatePin = jest.fn();
jest.mock("@/features/chats/hooks/useChatPinActions", () => ({
  useChatPinActions: () => ({ update: mockUpdatePin, pending: mockState.chatPinningPending }),
}));
jest.mock("@/app/state/AppContext", () => ({ useAppContext: () => ({ state: mockState }) }));
jest.mock("../hooks/useSidebarChatPreviews", () => ({ useSidebarChatPreviews: () => ({
  fetchedIds: [], limits: {}, pending: {}, moreAvailable: {}, errors: {}, showMore: jest.fn(), retry: jest.fn(),
}) }));
jest.mock("./WorkerActionsMenu", () => ({ WorkerActionsMenu: ({ children }: any) => children }));
jest.mock("@/features/chats/components/ChatActionsMenu", () => ({ ChatActionsMenu: ({ renderTrigger }: any) => renderTrigger(jest.fn()) }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const select = jest.fn();
const noOp = jest.fn();
let touchSorting = false;
const render = async () => {
  await act(async () => root.render(<I18nProvider locale="zh-CN" persistLocale={false}>
    <SidebarTouchContext.Provider value={touchSorting}>
    <WorkNavigation onSelectChat={select} onStartPrimary={noOp} getChatLoading={() => false} />
    <SidebarAgentNavigation generalAgentKey="agent:general" onSelectGeneralAgent={noOp} onNewConversation={noOp}
      onNewProject={noOp} creatingProject={false} onSelectChat={select} onOpenHistory={noOp} getChatLoading={() => false}
      chatsByWorker={new Map(mockState.workerRows.map(row => [row.key, mockState.chats.filter(chat => chat.agentKey === row.sourceId).map(chat => ({ ...chat, updatedAt: Number(chat.updatedAt), chatName: chat.chatName || "", lastRunContent: "" }))]))}
      workerActions={{} as any} terminalStatuses={new Map()} excludeAgentKeys={new Set(["bot-a", "bot-b"])} />
    </SidebarTouchContext.Provider>
  </I18nProvider>));
};

beforeEach(async () => {
  touchSorting = false;
  mockState.chatPinningPending = false;
  mockState.chatPinnedOrder = [];
  mockUpdatePin.mockReset().mockResolvedValue(undefined);
  localStorage.clear(); select.mockClear();
  mockState.accessToken = "identity-a";
  mockState.agents = [
    { key: "general", name: "General", mode: "GENERAL" },
    { key: "project-a", name: "Project A", mode: "CODER", workspaceDir: "/a" },
    { key: "project-b", name: "Project B", mode: "CODER", workspaceDir: "/b" },
    { key: "bot-a", name: "Bot A", mode: "BOT", primaryChat: { chatId: "bot-chat-a" } },
    { key: "bot-b", name: "Bot B", mode: "BOT", primaryChat: { chatId: "bot-chat-b" } },
  ];
  mockState.chats = ["general", "project-a", "project-b"].flatMap(agentKey => [0, 1].map(i => ({
    chatId: `${agentKey}-${i}`, chatName: `${agentKey}-${i}`, agentKey, updatedAt: 1710000000000 - i,
  })));
  mockState.workerSelectionKey = "agent:project-a";
  mockState.workerRows = buildWorkerRows({ agents: mockState.agents, chats: mockState.chats });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await render();
});

it("drags the touch grip only within its own list without opening chats or rendering move buttons", async () => {
  touchSorting = true;
  await render();
  const general = host.querySelector('section[aria-label="对话"]')!;
  const grip = general.querySelector<HTMLElement>('[title="拖动排序"]')!;
  expect(general.querySelector('button[aria-label="下移"],button[aria-label="上移"]')).toBeNull();
  const hit = jest.fn();
  const previous = document.elementFromPoint;
  document.elementFromPoint = hit;
  grip.setPointerCapture = jest.fn();
  grip.hasPointerCapture = () => true;
  const touch = (type: string) => act(async () => {
    grip.dispatchEvent(new MouseEvent(type, { bubbles: true, clientY: 1 }));
  });
  try {
    for (const [target, finish] of [["project-a-1", "pointerup"], ["general-1", "pointercancel"], ["general-1", "pointerup"]]) {
      expect(chatIds(general)).toEqual(["general-0", "general-1"]);
      hit.mockReturnValue(chat(target));
      await touch("pointerdown");
      await touch("pointermove");
      await touch(finish);
    }
    expect(chatIds(general)).toEqual(["general-1", "general-0"]);
    expect(select).not.toHaveBeenCalled();
    touchSorting = false;
    await render();
    expect(general.querySelector('[title="拖动排序"]')).toBeNull();
    expect(chatIds(general)).toEqual(["general-1", "general-0"]);
  } finally { document.elementFromPoint = previous; }
});

it("keeps the two drag scopes separate in the shared pin section and uses the actual drop edge for Chat moves", async () => {
  const key = "agent-webclient:sidebar-order:v1:" + JSON.stringify([resolveStorageIdentity(mockState.accessToken), "pinned-work"]);
  localStorage.setItem(key, JSON.stringify(["bot:bot-a", "bot:bot-b"]));
  mockState.chatPinnedOrder = ["general-0", "project-a-0", "general-1"];
  await act(async () => root.unmount());
  root = createRoot(host);
  await render();
  const pins = host.querySelector(".pinned-chat-section")!;
  expect(pins.textContent).toContain("(5)");
  expect(chatIds(pins)).toEqual(mockState.chatPinnedOrder);
  expect(host.querySelectorAll("nav [data-work-kind]")).toHaveLength(0);
  expect(chatIds(host.querySelector('section[aria-label="对话"]')!)).toEqual([]);
  expect(chatIds(host.querySelector('section[aria-label="项目"]')!)).toEqual(["project-a-1"]);
  await drag(row("Bot A"), row("Bot B"), true);
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual(["bot:bot-b", "bot:bot-a"]);
  await drag(row("Bot B"), chat("general-0"));
  await drag(chat("general-0"), row("Bot A"));
  await drag(chat("general-0"), chat("project-a-1"));
  expect(mockUpdatePin).not.toHaveBeenCalled();
  await drag(chat("general-0"), chat("general-1"));
  expect(mockUpdatePin).toHaveBeenLastCalledWith({ operation: "move", chatId: "general-0", beforeChatId: "general-1" });
  await drag(chat("project-a-0"), chat("general-1"), true);
  expect(mockUpdatePin).toHaveBeenLastCalledWith({ operation: "move", chatId: "project-a-0", afterChatId: "general-1" });
  mockState.chatPinningPending = true;
  await render();
  await drag(chat("general-1"), chat("project-a-0"));
  expect(mockUpdatePin).toHaveBeenCalledTimes(2);
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual(["bot:bot-b", "bot:bot-a"]);
  expect(select).not.toHaveBeenCalled();
});

it("caps the agent selector menu so a long agent list scrolls instead of overflowing", async () => {
  const trigger = host.querySelector<HTMLButtonElement>('button[title="选择对话智能体"]')!;
  expect(trigger.hasAttribute("data-menu-open")).toBe(false);
  await act(async () => { trigger.click(); });
  // 菜单在 body 弹层里，触发器靠 data-menu-open 保持可见，不能跟着标题 hover 一起淡出。
  expect(trigger.getAttribute("data-menu-open")).toBe("true");
  const menus = [...document.querySelectorAll<HTMLElement>(".ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu")];
  expect(menus).toHaveLength(1);
  expect(menus[0].style.maxHeight).toBe("320px");
  expect(menus[0].style.overflowY).toBe("auto");
});

afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

function row(label: string): HTMLElement {
  return host.querySelector<HTMLElement>(`[aria-label="${label}"], [aria-label^="${label},"]`)!.closest<HTMLElement>('[draggable="true"]')!;
}
function chat(id: string): HTMLElement {
  return [...host.querySelectorAll<HTMLElement>('.worker-chat-item')].find(item => item.textContent?.includes(id))!;
}
function dragEvent(element: HTMLElement, type: string, after = false) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    dataTransfer: { value: { setData: jest.fn(), setDragImage: jest.fn() } },
    clientY: { value: after ? 1 : -1 },
  });
  element.dispatchEvent(event);
}
async function drag(from: HTMLElement, to: HTMLElement, after = false) {
  expect(from.draggable).toBe(true); expect(to.draggable).toBe(true);
  await act(async () => dragEvent(from, "dragstart"));
  await act(async () => dragEvent(to, "dragover", after));
  await act(async () => dragEvent(to, "drop", after));
  await act(async () => dragEvent(from, "dragend"));
}
const chatIds = (section: Element) => [...section.querySelectorAll('.worker-chat-item')].map(item => item.textContent?.match(/(?:general|project-[ab])-\d/)?.[0]);

it("directly drags projects, project chats, general chats and bots, retaining all orders after remount", async () => {
  await drag(row("Project B"), row("Project A"));
  expect([...host.querySelectorAll('[aria-label^="Project "]')].map(item => item.getAttribute("aria-label"))).toEqual(["Project B", "Project A"]);
  await drag(chat("project-a-1"), chat("project-a-0"));
  await act(async () => {
    const project = host.querySelector<HTMLElement>('[aria-label="Project B"]')!;
    project.dispatchEvent(new Event("pointerdown", { bubbles: true })); project.click();
  });
  expect(chatIds(row("Project B").parentElement!)).toEqual(["project-b-0", "project-b-1"]);
  await drag(chat("project-a-1"), chat("project-b-0"));
  expect(chatIds(row("Project B").parentElement!)).toEqual(["project-b-0", "project-b-1"]);
  await drag(chat("general-0"), chat("general-1"), true);
  await drag(row("Bot B"), row("Bot A"));
  // A drag must not activate the row when the browser emits a subsequent click.
  await act(async () => chat("general-0").click());
  expect(select).not.toHaveBeenCalled();
  await act(async () => root.unmount()); root = createRoot(host); await render();
  expect(chatIds(host.querySelector('section[aria-label="对话"]')!)).toEqual(["general-1", "general-0"]);
  expect(chatIds(row("Project A").parentElement!)).toEqual(["project-a-1", "project-a-0"]);
  expect([...host.querySelectorAll('nav button[aria-label^="Bot "][aria-label*=","]')].map(item => item.getAttribute("aria-label")?.slice(0, 5))).toEqual(["Bot B", "Bot A"]);
  expect([...host.querySelectorAll('[aria-label^="Project "]')].map(item => item.getAttribute("aria-label"))).toEqual(["Project B", "Project A"]);
  // Normal clicks still open chats after a new pointer interaction.
  await act(async () => { chat("general-0").dispatchEvent(new Event("pointerdown", { bubbles: true })); chat("general-0").click(); });
  expect(select).toHaveBeenCalledWith("general-0");
});

it("keeps groups and identities isolated, and toggles time ordering explicitly", async () => {
  await drag(chat("general-1"), chat("project-a-0"));
  expect(chatIds(host.querySelector('section[aria-label="对话"]')!)).toEqual(["general-0", "general-1"]);
  await drag(chat("general-1"), chat("general-0"));
  mockState.accessToken = "identity-b"; await render();
  expect(chatIds(host.querySelector('section[aria-label="对话"]')!)).toEqual(["general-0", "general-1"]);
  mockState.accessToken = "identity-a"; await render();
  expect(chatIds(host.querySelector('section[aria-label="对话"]')!)).toEqual(["general-1", "general-0"]);
  const sortToggle = () => host.querySelector<HTMLButtonElement>('button[aria-label="按时间降序"], button[aria-label="按时间升序"]')!;
  expect(sortToggle().getAttribute("aria-label")).toBe("按时间降序");
  await act(async () => sortToggle().click());
  expect(sortToggle().getAttribute("aria-label")).toBe("按时间升序");
  expect(chatIds(host.querySelector('section[aria-label="对话"]')!)).toEqual(["general-1", "general-0"]);
  await act(async () => sortToggle().click());
  expect(sortToggle().getAttribute("aria-label")).toBe("按时间降序");
  expect(chatIds(host.querySelector('section[aria-label="对话"]')!)).toEqual(["general-0", "general-1"]);
});

it("shows the current time sort state while hovering the toggle", async () => {
  const toggle = () => host.querySelector<HTMLButtonElement>('button[aria-label="按时间降序"], button[aria-label="按时间升序"]')!;
  await act(async () => { toggle().dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); await new Promise(resolve => setTimeout(resolve, 250)); });
  expect([...document.querySelectorAll<HTMLElement>(".ant-tooltip")].map(node => node.textContent).join("")).toContain("按时间降序");
  await act(async () => toggle().click());
  await act(async () => { toggle().dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); await new Promise(resolve => setTimeout(resolve, 250)); });
  expect([...document.querySelectorAll<HTMLElement>(".ant-tooltip")].map(node => node.textContent).join("")).toContain("按时间升序");
});

it("keeps project actions clickable and supports moving a focused row with Alt+Arrow", async () => {
  const project = row("Project A");
  const action = project.querySelector<HTMLButtonElement>('.ui-btn')!;
  await act(async () => action.dispatchEvent(new Event("pointerdown", { bubbles: true })));
  await act(async () => dragEvent(project, "dragstart"));
  await act(async () => dragEvent(row("Project B"), "drop", true));
  expect([...host.querySelectorAll('[aria-label^="Project "]')].map(item => item.getAttribute("aria-label"))).toEqual(["Project A", "Project B"]);
  await act(async () => chat("general-1").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", altKey: true, bubbles: true })));
  expect(chatIds(host.querySelector('section[aria-label="对话"]')!)).toEqual(["general-1", "general-0"]);
});
