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
import { GroupChats } from "./GroupChats";

jest.mock("@/shared/config/backendMode", () => ({ isGatewayBackendMode: jest.fn() }));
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
    await act(async () => root.render(<I18nProvider locale="en-US" persistLocale={false}><GroupChats /></I18nProvider>));
    expect(groupChats.session).toHaveBeenCalledTimes(gateway ? 0 : 1);
    await click("Group chats");
    await click("Project");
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
    await click("@Lumi");
    await type("hello");
    await click("Send");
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
    await act(async () => root.render(<I18nProvider locale="en-US" persistLocale={false}><GroupChats /></I18nProvider>));
    expect(host.textContent).toContain("Group chats");
    expect(host.textContent).toContain("Offline");
    await act(async () => host.querySelector("button")!.click());
    expect(host.querySelector('[role="status"]')?.textContent).toContain("sign-in credentials");
    expect(groupChats.list).not.toHaveBeenCalled();
    const change = jest.mocked(usePushSignal).mock.calls.find(([type]) => type === "group.session")![1];
    await act(async () => { change({frame: "push", type: "group.session", data: {}}); });
    expect(host.textContent).toContain("Group chats");
    expect(host.textContent).not.toContain("Offline");
    expect(host.querySelector('[role="status"]')).toBeNull();
    expect(groupChats.list).toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
