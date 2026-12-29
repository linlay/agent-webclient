/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { TextEncoder } from "node:util";
import { I18nProvider } from "@/shared/i18n";
import { groupChats } from "@/shared/data/api/requests/groupChats";
import { isGatewayBackendMode } from "@/shared/config/backendMode";
import { usePushSignal } from "@/features/transport/hooks/useRefreshSignals";
import { WorkNavigation } from "@/features/workers/components/WorkNavigation";
import { createInitialState } from "@/app/state/state";
import { GroupChatProvider } from "./GroupChats";
import { useMainChat } from "../hooks/useMainChat";
import { GroupActions } from "./GroupActions";
import { GroupComposer } from "@/features/composer/components/GroupComposer";

const mockState = createInitialState();
jest.mock("@/app/state/AppContext", () => ({ useAppState: () => mockState, useAppContext: () => ({ state: mockState, stateRef: { current: mockState }, dispatch: jest.fn() }) }));

function Main() {
  const { mode, group } = useMainChat();
  if (!group) return <div data-mode={mode}>Personal chat</div>;
  return <>
    <div data-mode={mode}>
      <GroupActions key={group.key} group={group} />
    </div>
    {group.composer && <GroupComposer key={group.key} {...group.composer} />}
  </>;
}
function Shell() {
  return <I18nProvider locale="en-US" persistLocale={false}>
    <GroupChatProvider><WorkNavigation onStartPrimary={jest.fn()} onSelectChat={jest.fn()} getChatLoading={() => false} /><Main /></GroupChatProvider>
  </I18nProvider>;
}

jest.mock("@/shared/config/backendMode", () => ({ getBackendMode: () => "platform", isGatewayBackendMode: jest.fn() }));
jest.mock("@/shared/data/auth/gatewaySession", () => ({
  getGatewaySession: () => isGatewayBackendMode() ? { user: { subject: "alice" }, features: { groupChats: true, groupMentions: true } } : undefined,
}));
jest.mock("@/features/transport/hooks/useRefreshSignals", () => ({ useReconnectSignal: jest.fn(), usePushSignal: jest.fn() }));
jest.mock("@/shared/data/api/http", () => ({ createRequestId: () => "req" }));
jest.mock("@/shared/data/api/requests/groupChats", () => ({
  groupChats: {
    session: jest.fn(async () => ({ data: { userId: "alice" } })),
    list: jest.fn(async () => ({ data: [{ chatId: "g1", title: "Project", ownerId: "bob" }] })),
    history: jest.fn(),
    agentOptions: jest.fn(async () => ({ data: [{ key: "lumi", name: "Lumi", deviceId: "d1", deviceName: "Mac" }] })),
    addAgent: jest.fn(),
    send: jest.fn(),
  },
}));

it("opens a Desktop room only under the matching Link identity and membership", async () => {
  jest.clearAllMocks();
  jest.mocked(isGatewayBackendMode).mockReturnValue(false);
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  const root = createRoot(host);
  function Target() {
    const { group } = useMainChat();
    return <span>{group?.room.title}</span>;
  }
  const show = (userId: string, roomId: string) => act(async () => root.render(
    <I18nProvider locale="en-US" persistLocale={false}>
      <GroupChatProvider targetRoom={{ userId, roomId }}><Target /></GroupChatProvider>
    </I18nProvider>));
  (groupChats.history as jest.Mock).mockResolvedValue({ data: { messages: [], more: false, members: [] } });
  try {
    await show("bob", "g1");
    await show("alice", "missing");
    expect(groupChats.history).not.toHaveBeenCalled();
    await show("alice", "g1");
    expect(host.textContent).toBe("Project");
    expect(groupChats.history).toHaveBeenCalledWith("g1", undefined);
    await show("bob", "g1");
    expect(host.textContent).toBe("");
  } finally {
    await act(async () => root.unmount());
  }
});

// jsdom provides no layout metrics to the TextArea autosize mirror.
jest.mock("rc-textarea/lib/calculateNodeHeight", () => () => ({ height: 32 }));

it.each([false, true])("enrolls a local agent and mentions the member (gateway mode %s)", async (gateway) => {
  jest.clearAllMocks();
  jest.mocked(isGatewayBackendMode).mockReturnValue(gateway);
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, TextEncoder });
  window.matchMedia = jest.fn().mockReturnValue({ matches: false, addListener() {}, removeListener() {} });
  const originalStyle = window.getComputedStyle;
  window.getComputedStyle = (element) => originalStyle(element);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const member = { id: "agent:1", name: "Lumi", agentKey: "lumi", providerId: "alice" };
  (groupChats.history as jest.Mock).mockImplementation(async () => ({
    data: { messages: [], more: false, members: jest.mocked(groupChats.addAgent).mock.calls.length ? [member] : [] },
  }));
  async function click(label: string) {
    const target = [...document.querySelectorAll("button")].find((button) => button.textContent?.includes(label));
    expect(target).toBeDefined();
    await act(async () => { target!.click(); });
  }
  try {
    await act(async () => root.render(<Shell />));
    expect(groupChats.session).toHaveBeenCalledTimes(gateway ? 0 : 1);
    expect(host.textContent).toContain("Personal chat");
    expect(host.querySelector("[data-mode]")?.getAttribute("data-mode")).toBe("chat");
    await click("Project");
    expect(host.querySelector("[data-mode]")?.getAttribute("data-mode")).toBe("work");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(host.textContent).not.toContain("Personal chat");
    await click("Members");
    await click("Add agent");
    await click("Lumi");
    expect(groupChats.addAgent).toHaveBeenCalledWith("g1", expect.objectContaining({ deviceId: "d1" }));
    const input = document.querySelector<HTMLTextAreaElement>("textarea[placeholder]")!;
    async function type(value: string) {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    }
    await type("@");
    const choice = document.querySelector('[role="option"]')!;
    await act(async () => { choice.dispatchEvent(new Event("pointerdown", { bubbles: true, cancelable: true })); });
    await click("@Lumi");
    await type("hello");
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Send"]')!.click());
    expect(groupChats.send).toHaveBeenCalledWith("g1", "req", "hello", { memberId: "agent:1", key: "lumi", name: "Lumi" });
  } finally {
    await act(async () => root.unmount());
    host.remove();
    window.getComputedStyle = originalStyle;
  }
});

it("shows an offline entry without fetching rooms and restores groups when Link reconnects", async () => {
  jest.clearAllMocks();
  jest.mocked(isGatewayBackendMode).mockReturnValue(false);
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, TextEncoder });
  const offline = { data: { userId: "" } };
  (groupChats.session as jest.Mock).mockResolvedValueOnce(offline).mockResolvedValueOnce(offline);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () => root.render(<Shell />));
    expect(host.textContent).toContain("Group chats");
    expect(host.textContent).toContain("Offline");
    await act(async () => Array.from(host.querySelectorAll("button")).find(b => b.textContent?.includes("Offline"))!.click());
    expect(host.querySelector('[role="status"]')?.textContent).toContain("sign-in credentials");
    expect(groupChats.list).not.toHaveBeenCalled();
    const change = jest.mocked(usePushSignal).mock.calls.find(([type]) => type === "group.session")![1];
    await act(async () => { change({frame: "push", type: "group.session", data: {}}); });
    expect(host.textContent).toContain("Work");
    expect(host.textContent).not.toContain("Offline");
    expect(host.querySelector('[role="status"]')).toBeNull();
    expect(groupChats.list).toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("keeps mentions and text scoped to the room and sends only an explicitly selected agent", async () => {
  jest.clearAllMocks();
  jest.mocked(isGatewayBackendMode).mockReturnValue(false);
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, TextEncoder });
  window.matchMedia = jest.fn().mockReturnValue({ matches: false, addListener() {}, removeListener() {} });
  const originalStyle = window.getComputedStyle;
  window.getComputedStyle = element => originalStyle(element);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const members = [
    { id: "alice", name: "Alice" }, { id: "bob", name: "Bob" }, { id: "chen", name: "Chen" },
    { id: "bot:1", name: "Lumi", agentKey: "lumi" }, { id: "bot:2", name: "Kai", agentKey: "kai" },
  ];
  (groupChats.list as jest.Mock).mockResolvedValue({ data: [
    { chatId: "g1", title: "Design", ownerId: "bob", unread: false },
    { chatId: "g2", title: "Launch", ownerId: "bob", unread: false },
  ] });
  (groupChats.history as jest.Mock).mockResolvedValue({ data: { messages: [], more: false, members } });
  const input = () => host.querySelector<HTMLTextAreaElement>("#message-input")!;
  async function click(label: string) {
    const button = [...host.querySelectorAll("button")].find(b => b.textContent === label || b.getAttribute("aria-label") === label || b.getAttribute("aria-label")?.startsWith(label + ","));
    expect(button).toBeDefined();
    await act(async () => { button!.click(); });
  }
  async function edit(value: string, caret = value.length) {
    await act(async () => {
      const node = input();
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(node, value);
      node.setSelectionRange(caret, caret);
      node.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  async function key(key: string, extra: KeyboardEventInit = {}) {
    await act(async () => { input().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...extra })); });
  }
  try {
    await act(async () => root.render(<Shell />));
    await click("Design");
    for (const detail of [{ chatId: "behind", backgroundRefresh: true }, { chatId: "behind", forceReload: true, focusComposerOnComplete: false }]) {
      await act(async () => { window.dispatchEvent(new CustomEvent("agent:load-chat", { detail })); });
      expect(host.textContent).not.toContain("Personal chat");
    }
    await edit("before @bo after", 10);
    await key("Enter");
    expect(input().value).toBe("before  after");
    await edit("@ch");
    await key("Enter");
    await edit("@lu");
    await key("Enter");
    await edit("@kai");
    expect(document.querySelector('[role="option"]')).toBeNull();
    await key("Escape");
    await edit("release");
    await click("Work");
    expect(input().value).toBe("release");
    await click("Work");
    await click("Launch");
    expect(input().value).toBe("");
    await edit("separate draft");
    await act(async () => { window.dispatchEvent(new CustomEvent("agent:load-chat")); });
    expect(host.textContent).toContain("Personal chat");
    await click("Design");
    expect(input().value).toBe("release");
    await key("Enter", { isComposing: true });
    await key("Enter", { shiftKey: true });
    expect(groupChats.send).not.toHaveBeenCalled();
    await key("Enter");
    expect(groupChats.send).toHaveBeenCalledWith("g1", "req", "@Bob @Chen release", { memberId: "bot:1", key: "lumi", name: "Lumi" });
    await edit("@lu");
    await key("Enter");
    await key("Backspace");
    await edit("@bo");
    await key("Enter");
    await edit("hello");
    await click("Send");
    expect(groupChats.send).toHaveBeenLastCalledWith("g1", "req", "@Bob hello", undefined);
    await act(async () => { input().dispatchEvent(new Event("paste", { bubbles: true })); });
    await edit("@Lumi");
    await key("Enter");
    expect(groupChats.send).toHaveBeenLastCalledWith("g1", "req", "@Lumi", undefined);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    window.getComputedStyle = originalStyle;
  }
});
