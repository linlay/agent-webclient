/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { MessageInstance } from "antd/es/message/interface";
import type { QueryModelOverride } from "@/shared/data";
import type { AgentWebclientSelectionActionId } from "@/shared/contracts/generated/agentWebclientBridge";
import { createSelectedTextFragment } from "@/features/selection/lib/selectedTextReference";
import { DESKTOP_SELECTION_BTW_TARGET } from "@/features/selection/lib/selectionTransfer";
import { BtwProvider, useOptionalBTW } from "@/features/btw/components/BtwProvider";
import { useDesktopSelectionActions } from "./useDesktopSelectionActions";
import { rememberSelectedTextAnchor } from "@/shared/data/desktop/selectedTextAnchors";

const mockStartBtw = jest.fn();
const mockRuns = { startBtw: mockStartBtw, subscribe: jest.fn(), interrupt: jest.fn() };
const mockOpenTarget = jest.fn();
const mockStageTransfer = jest.fn();
const mockCancelTransfer = jest.fn();
const mockHostHandler = jest.fn();
const mockMessageApi = { warning: jest.fn(), error: jest.fn() };
const mockAddMainFragment = jest.fn();
const mockDispatch = jest.fn();
let mockDesktopMode = false;
let mockUseRealBtw = false;
let mockState: any;
let mockContext: any;
let mockBtw: any;

jest.mock("@/features/transport/hooks/useRealtimeTransport", () => ({ useRunTransport: () => mockRuns }));
jest.mock("@/features/surfaces/hooks/useOpenTarget", () => ({ useOpenTarget: () => mockOpenTarget }));
jest.mock("@/app/state/AppContext", () => ({
  useAppState: () => mockState,
  useAppContext: () => mockContext,
}));
jest.mock("@/shared/data", () => ({ createRequestId: jest.fn() }));
jest.mock("@/shared/data/desktop/desktopContextMenu", () => ({
  useDesktopSelectionActionHandler: (handler: unknown) => mockHostHandler(handler),
}));
jest.mock("@/shared/utils/routing", () => ({
  ...jest.requireActual("@/shared/utils/routing"),
  isDesktopAppMode: () => mockDesktopMode,
}));
jest.mock("@/shared/i18n", () => {
  const t = (key: string) => key;
  return { useI18n: () => ({ t }), t };
});
jest.mock("@/features/selection/lib/selectionTransfer", () => ({
  ...jest.requireActual("@/features/selection/lib/selectionTransfer"),
  stageSelectedTextTransfer: (input: unknown) => mockStageTransfer(input),
  cancelSelectedTextTransfer: (id: string) => mockCancelTransfer(id),
}));
jest.mock("@/features/btw/components/BtwProvider", () => {
  const actual = jest.requireActual("@/features/btw/components/BtwProvider");
  return { ...actual, useOptionalBTW: () => mockUseRealBtw ? actual.useOptionalBTW() : mockBtw };
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const model: QueryModelOverride = { key: "chat-model", reasoningEffort: "HIGH" };
const fragment = createSelectedTextFragment({ text: "selected answer", targetId: "message-a", sourceKind: "message" })!;
const roots = new Set<Root>();

function mount(options: { realBtw?: boolean; enabled?: boolean } = {}) {
  mockUseRealBtw = Boolean(options.realBtw);
  let current!: ReturnType<typeof useDesktopSelectionActions>;
  let btw: ReturnType<typeof useOptionalBTW> = null;
  function Harness() {
    current = useDesktopSelectionActions({ enabled: options.enabled ?? true, addMainFragment: mockAddMainFragment, model,
      messageApi: mockMessageApi as unknown as MessageInstance });
    btw = useOptionalBTW();
    return null;
  }
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.add(root);
  act(() => {
    const tree = React.createElement(Harness);
    root.render(options.realBtw ? React.createElement(BtwProvider, null, tree) : tree);
  });
  return { get actions() { return current; }, get btw() { return btw; } };
}

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  mockDesktopMode = false;
  mockUseRealBtw = false;
  mockState = { chatId: "chat-a", chats: [{ chatId: "chat-a", agentKey: "agent-a" }],
    chatAgentById: new Map([["chat-a", "agent-a"]]), currentRunAgentKey: "agent-a" };
  mockContext = { stateRef: { current: mockState }, dispatch: mockDispatch };
  mockBtw = { openBTW: jest.fn(() => true), addDraftSelection: jest.fn(() => true) };
  mockOpenTarget.mockReturnValue(true);
  mockAddMainFragment.mockReturnValue(true);
  mockStageTransfer.mockReturnValue({ transferId: "transfer-a", delivered: Promise.resolve(true) });
});

afterEach(() => {
  act(() => { for (const root of roots) root.unmount(); });
  roots.clear();
  document.body.replaceChildren();
  jest.restoreAllMocks();
});

it.each([false, true])("blocks all selection operations on a text-only surface, desktopMode=%s", async desktopMode => {
  mockDesktopMode = desktopMode;
  const h = mount({ enabled: false });
  expect(mockHostHandler).toHaveBeenLastCalledWith(null);
  for (const action of ["add-to-chat", "ask-in-side-chat"] as const) {
    await expect(h.actions.handleAction({ action, fragment })).resolves.toEqual({ ok: false, code: "surface_not_ready" });
  }
  expect(mockAddMainFragment).not.toHaveBeenCalled();
  expect(mockStartBtw).not.toHaveBeenCalled();
  expect(mockBtw.openBTW).not.toHaveBeenCalled();
  expect(mockOpenTarget).not.toHaveBeenCalled();
});

it.each([false, true])("adds a selection without sending on desktopMode=%s and only registers the Desktop host handler when needed", async (desktopMode) => {
  mockDesktopMode = desktopMode;
  const focus = jest.fn();
  window.addEventListener("agent:focus-composer", focus);
  const h = mount();
  const registered = mockHostHandler.mock.calls.at(-1)![0];
  expect(desktopMode ? typeof registered : registered).toBe(desktopMode ? "function" : null);
  await expect(h.actions.handleAction({ action: "add-to-chat", fragment })).resolves.toEqual({ ok: true });
  expect(mockAddMainFragment).toHaveBeenCalledTimes(1);
  expect(mockAddMainFragment).toHaveBeenCalledWith(fragment);
  expect(focus).toHaveBeenCalledTimes(1);
  expect(mockStartBtw).not.toHaveBeenCalled();
  expect(mockOpenTarget).not.toHaveBeenCalled();
  window.removeEventListener("agent:focus-composer", focus);
});

it.each([false, true])("leaves focus to the anchored annotation editor on desktopMode=%s", async (desktopMode) => {
  mockDesktopMode = desktopMode;
  const text = document.createElement("p");
  text.textContent = "anchored selection";
  document.body.append(text);
  const range = document.createRange();
  range.selectNodeContents(text);
  const previous = Object.getOwnPropertyDescriptor(Range.prototype, "getClientRects");
  Object.defineProperty(Range.prototype, "getClientRects", { configurable: true, value: () => [
    { left: 10, top: 20, right: 110, bottom: 40, width: 100, height: 20 },
  ] });
  const anchored = createSelectedTextFragment({ text: text.textContent, targetId: "message-anchor", sourceKind: "message" })!;
  rememberSelectedTextAnchor(anchored.reference.id, range, anchored.reference.text);
  const focus = jest.fn();
  window.addEventListener("agent:focus-composer", focus);
  try {
    const h = mount();
    await expect(h.actions.handleAction({ action: "add-to-chat", fragment: anchored })).resolves.toEqual({ ok: true });
    expect(mockAddMainFragment).toHaveBeenCalledWith(anchored);
    expect(focus).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener("agent:focus-composer", focus);
    if (previous) Object.defineProperty(Range.prototype, "getClientRects", previous);
    else delete (Range.prototype as any).getClientRects;
  }
});

it("adds browser side questions to the existing real BTW draft without transfer, duplicate session, or automatic send", async () => {
  const h = mount({ realBtw: true });
  const previousFragment = createSelectedTextFragment({ text: "previous selection", targetId: "message-older", sourceKind: "message" })!;
  act(() => {
    h.btw!.openBTW({ parentChatId: "chat-a" });
    h.btw!.setDraft("chat-a", "unfinished question");
    h.btw!.addDraftSelection("chat-a", previousFragment);
  });
  const oldFocusToken = h.btw!.getSession("chat-a")!.focusToken;
  await act(async () => { expect(await h.actions.handleAction({ action: "ask-in-side-chat", fragment })).toEqual({ ok: true }); });
  expect(h.btw!.sessions.size).toBe(1);
  expect(h.btw!.getSession("chat-a")).toMatchObject({ draft: "unfinished question",
    draftSelections: [previousFragment, fragment], config: { model, accessLevel: "ask_for_approval" } });
  expect(h.btw!.getSession("chat-a")!.focusToken).toBeGreaterThan(oldFocusToken);
  expect(mockDispatch).toHaveBeenLastCalledWith({ type: "OPEN_RIGHT_SIDEBAR", tab: "btw" });
  expect(mockOpenTarget).not.toHaveBeenCalled();
  expect(mockStageTransfer).not.toHaveBeenCalled();
  expect(mockStartBtw).not.toHaveBeenCalled();
});

it("does not fall back to a host window when the browser BTW provider cannot open", async () => {
  mockBtw.openBTW.mockReturnValue(false);
  const h = mount();
  await expect(h.actions.handleAction({ action: "ask-in-side-chat", fragment })).resolves.toEqual({ ok: false, code: "surface_not_ready" });
  expect(mockBtw.addDraftSelection).not.toHaveBeenCalled();
  expect(mockStageTransfer).not.toHaveBeenCalled();
  expect(mockOpenTarget).not.toHaveBeenCalled();
});

it("Desktop side questions keep the WorkPanel transfer handshake and do not touch the browser draft", async () => {
  mockDesktopMode = true;
  let deliver!: (ok: boolean) => void;
  const delivered = new Promise<boolean>(resolve => { deliver = resolve; });
  mockStageTransfer.mockReturnValue({ transferId: "transfer-a", delivered });
  const h = mount();
  const hostHandler = mockHostHandler.mock.calls.at(-1)![0];
  let settled = false;
  const action = hostHandler({ action: "ask-in-side-chat", fragment }).then((result: unknown) => { settled = true; return result; });
  await act(async () => {});
  expect(settled).toBe(false);
  expect(mockStageTransfer).toHaveBeenCalledWith({ targetId: DESKTOP_SELECTION_BTW_TARGET, chatId: "chat-a", fragment });
  expect(mockOpenTarget).toHaveBeenCalledTimes(1);
  expect(mockOpenTarget).toHaveBeenCalledWith({ version: 1, kind: "btw", chatId: "chat-a", instanceId: DESKTOP_SELECTION_BTW_TARGET,
    selectionTransferTarget: DESKTOP_SELECTION_BTW_TARGET, title: "selection.sideChat.title" });
  deliver(true);
  await expect(action).resolves.toEqual({ ok: true });
  expect(mockStartBtw).not.toHaveBeenCalled();
  expect(mockBtw.openBTW).not.toHaveBeenCalled();
  expect(mockBtw.addDraftSelection).not.toHaveBeenCalled();
});

it("cancels a Desktop transfer when WorkPanel refuses the target", async () => {
  mockDesktopMode = true;
  mockOpenTarget.mockReturnValue(false);
  const h = mount();
  await expect(h.actions.handleAction({ action: "ask-in-side-chat", fragment })).resolves.toEqual({ ok: false, code: "surface_not_ready" });
  expect(mockCancelTransfer).toHaveBeenCalledWith("transfer-a");
  expect(mockBtw.openBTW).not.toHaveBeenCalled();
});

it.each([false, true])("rejects retired selection actions without starting a run or touching a draft, desktopMode=%s", async desktopMode => {
  mockDesktopMode = desktopMode;
  const h = mount();
  const action = "more-details" as AgentWebclientSelectionActionId;
  await expect(h.actions.handleAction({ action, fragment })).resolves.toEqual({ ok: false, code: "stale_selection" });
  expect(mockAddMainFragment).not.toHaveBeenCalled();
  expect(mockStartBtw).not.toHaveBeenCalled();
  expect(mockRuns.subscribe).not.toHaveBeenCalled();
  expect(mockRuns.interrupt).not.toHaveBeenCalled();
  expect(mockStageTransfer).not.toHaveBeenCalled();
  expect(mockOpenTarget).not.toHaveBeenCalled();
  expect(mockBtw.openBTW).not.toHaveBeenCalled();
  expect(mockBtw.addDraftSelection).not.toHaveBeenCalled();
});

it.each([false, true])("requires an existing Chat for a side question, desktopMode=%s", async desktopMode => {
  mockDesktopMode = desktopMode;
  mockState.chatId = "";
  const h = mount();
  await expect(h.actions.handleAction({ action: "ask-in-side-chat", fragment })).resolves.toEqual({ ok: false, code: "chat_required" });
  expect(mockMessageApi.warning).toHaveBeenCalledWith("selection.action.chatRequired");
  expect(mockStartBtw).not.toHaveBeenCalled();
  expect(mockBtw.openBTW).not.toHaveBeenCalled();
  expect(mockOpenTarget).not.toHaveBeenCalled();
});
