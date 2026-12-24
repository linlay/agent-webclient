/** @jest-environment jsdom */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { GroupChatContext, type GroupWorkspace } from "@/features/chats/components/GroupChatContext";
import { useWorkResume } from "./useWorkResume";

const room = { chatId: "room", title: "Project", ownerId: "alice", unread: false };
const bot = { key: "assistant", mode: "BOT", primaryChat: { chatId: "primary" } };
const mockState = { agents: [bot], primaryNavigation: true, chatId: "", accessToken: "a" };
jest.mock("@/app/state/AppContext", () => ({ useAppState: () => mockState }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function Shell({ target }: { target?: string }) {
  useWorkResume(target);
  return null;
}

const select = jest.fn();
const open = jest.fn();
const workspace: GroupWorkspace = {
  user: "alice", select, rooms: [room], failed: false, refreshIdentity: jest.fn(), close: jest.fn(), drafts: new Map(),
};
let root: ReturnType<typeof createRoot>;
let page = 0;
function render(groups: Partial<GroupWorkspace> = {}, target?: string) {
  act(() => root.render(<GroupChatContext.Provider key={page} value={{ ...workspace, ...groups }}>
    <Shell target={target} />
  </GroupChatContext.Provider>));
}
function reload() {
  act(() => { window.dispatchEvent(new Event("pagehide")); });
  page++;
  mockState.chatId = "";
}

beforeEach(() => {
  jest.clearAllMocks();
  sessionStorage.clear();
  Object.assign(mockState, { chatId: "", agents: [bot], accessToken: "a" });
  root = createRoot(document.createElement("div"));
  window.addEventListener("agent:load-chat", open);
});
afterEach(() => {
  act(() => root.unmount());
  window.removeEventListener("agent:load-chat", open);
});

it("resolves the latest primary by BOT identity, never a stale chat id", () => {
  mockState.chatId = "primary";
  render();
  reload();
  mockState.agents = [{ ...bot, primaryChat: { chatId: "current" } }];
  render();
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ detail: { chatId: "current" } }));
  expect(select).not.toHaveBeenCalled();
});

it.each(["same", "link changed", "platform changed", "user navigated", "deep link"])(
  "resolves group membership once and respects navigation (%s)", scenario => {
    mockState.chatId = "primary"; // personal conversation behind the group
    render({ current: room });
    reload();
    if (scenario === "platform changed") mockState.accessToken = "b";
    const target = scenario === "deep link" ? "explicit" : undefined;
    render({ rooms: [], user: null }, target);
    expect(select).not.toHaveBeenCalled();
    if (scenario === "link changed") render({ user: "bob" });
    if (scenario === "user navigated") window.dispatchEvent(new Event("agent:select-worker"));
    render({}, target);
    render({}, target);
    expect(open).not.toHaveBeenCalled();
    expect(select.mock.calls).toEqual(scenario === "same" ? [["room"]] : []);
  },
);
