/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ComposerAttachments } from "@/features/composer/components/ComposerAttachments";
import { createComposerContextAttachment } from "@/features/composer/lib/composerAttachments";
import { TimelineAttachmentView } from "@/features/timeline/components/TimelineAttachmentView";
import { normalizeTimelineAttachments } from "@/features/events/lib/timelineAttachments";
import { isSpaceDocumentId } from "@/shared/contracts/references";
import { useOpenTarget } from "./useOpenTarget";

const mockError = jest.fn();
const mockDispatch = jest.fn();
const mockPanel = { openDescriptor: jest.fn() };
jest.mock("@/app/state/AppContext", () => ({
  useAppDispatch: () => mockDispatch,
  useAppState: () => ({ chatId: "chat1", chats: [], chatAgentById: new Map() }),
}));
jest.mock("@/features/transport/components/RealtimeTransportProvider", () => ({
  useOptionalWorkPanelTransport: () => mockPanel,
}));
jest.mock("@/features/artifacts/components/AttachmentCard", () => ({ AttachmentCard: () => null }));
jest.mock("@/features/skills/components/SkillIcon", () => ({ SkillIcon: () => null }));
jest.mock("@/features/timeline/components/GeneratedImageTile", () => ({ GeneratedImageTile: () => null }));
jest.mock("@/shared/ui/useAppMessage", () => ({ useAppMessage: () => ({ error: mockError }) }));

const previousConfig = globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__;
const previousBridge = window.__AGENT_WEBCLIENT_WORKPANEL_BRIDGE__;
const previousPath = window.location.pathname;
const legacy = "docx:proj:101:node:2003:rev:9001";
const current = legacy + ":pick:" + "a".repeat(32);
const title = "20260101 - 示例项目&年度计划.lake";
const preview = jest.fn();
const remove = jest.fn();
let host: HTMLDivElement;
let root: Root;
function Fixture({ id, composer }: { id: string; composer: boolean }) {
  const ref = { type: "space_document" as const, id, name: title };
  const openTarget = useOpenTarget();
  if (composer) return <ComposerAttachments
    attachments={[createComposerContextAttachment({ ...ref, meta: { editable: false, location: "团队 / 周报" } })]}
    onRemoveAttachment={remove} useUnifiedComposerAttachmentRow
  />;
  return <TimelineAttachmentView attachment={normalizeTimelineAttachments([ref])[0]} options={{}}
    surfaceContext={{ chatId: "chat1" }} openTarget={openTarget} />;
}
async function mount(id: string, composer = false) {
  await act(async () => { root.render(<Fixture id={id} composer={composer} />); });
  return host.querySelector<HTMLElement>('[data-reference-type="space_document"]')!;
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  jest.clearAllMocks();
  preview.mockResolvedValue({ ok: true, workspaceId: "chat1" });
  window.history.replaceState({}, "", "/agent/demo?chatId=chat1");
  globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { DESKTOP_APP: true, BACKEND_MODE: "platform" };
  window.__AGENT_WEBCLIENT_WORKPANEL_BRIDGE__ = {
    getCapabilities: jest.fn(), activateItem: jest.fn(), closeItem: jest.fn(), openItem: jest.fn(),
    openResource: jest.fn(), openDocument: jest.fn(), openSpaceDocument: preview,
  };
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  window.__AGENT_WEBCLIENT_WORKPANEL_BRIDGE__ = previousBridge;
  globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = previousConfig;
  window.history.replaceState({}, "", previousPath);
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

it.each([legacy, current])("opens a sent or replayed Space card once per click or keyboard activation (%s)", async id => {
  const card = await mount(id);
  expect(card.getAttribute("role")).toBe("button");
  expect(card.tabIndex).toBe(0);
  expect(card.getAttribute("aria-label")).toContain(title);
  expect(card.classList.contains("is-interactive")).toBe(true);
  expect(host.innerHTML).not.toContain("docx:proj:");
  await act(async () => card.click());
  for (const key of ["Enter", " "]) {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    await act(async () => { card.dispatchEvent(event); });
    expect(event.defaultPrevented).toBe(true);
  }
  expect(preview.mock.calls).toEqual(Array(3).fill([{referenceId: id, title}]));
  expect(isSpaceDocumentId(id)).toBe(id === current);
  expect(mockPanel.openDescriptor).not.toHaveBeenCalled();
  expect(mockDispatch).not.toHaveBeenCalled();
});

it("strips the composer UI prefix, never forwards metadata or opens when removing", async () => {
  const card = await mount(current, true);
  expect(card.title).toBe("团队 / 周报");
  await act(async () => card.click());
  const button = card.querySelector("button")!;
  await act(async () => {
    button.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    button.click();
  });
  expect(preview.mock.calls).toEqual([[{referenceId: current, title}]]);
  expect(remove).toHaveBeenCalledWith("space_document:" + current);
});

it("opens the intended like-named file from a restored multi-file draft and removes only its draft attachment", async()=>{
  const other = "docx:proj:102:node:2003:rev:9002:pick:"+"b".repeat(32);
  const attachments = [current,other].map((id,index)=>({
    ...createComposerContextAttachment({type:"space_document",id,name:title,meta:{editable:false,location:"团队 "+index}}),
    id:"restored-steer:"+index,
  }));
  await act(async()=>root.render(<ComposerAttachments attachments={attachments} onRemoveAttachment={remove} useUnifiedComposerAttachmentRow />));
  const cards = [...host.querySelectorAll<HTMLElement>('[data-reference-type="space_document"]')];
  expect(cards).toHaveLength(2);
  expect(cards[0].textContent).toContain("#1");
  expect(cards[1].textContent).toContain("#2");
  await act(async()=>cards[1].click());
  await act(async()=>cards[0].querySelector("button")!.click());
  expect(preview.mock.calls).toEqual([[{referenceId:other,title}]]);
  expect(remove).toHaveBeenCalledWith("restored-steer:0");
});

it.each(["docx:proj:101:node:0:rev:1", "docx:proj:101:node:9007199254740992:rev:1", current + ":extra", legacy + ":pick:invalid", "https://example.test/"])("keeps malformed references passive: %s", async id => {
  const card = await mount(id);
  expect(card.getAttribute("role")).toBeNull();
  await act(async () => card.click());
  expect(preview).not.toHaveBeenCalled();
});

it("keeps non-chat surfaces, standalone and older hosts passive", async () => {
  window.history.replaceState({}, "", "/chat-preview/chat1");
  expect((await mount(current)).getAttribute("role")).toBeNull();
  window.history.replaceState({}, "", "/agent/demo");
  globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { DESKTOP_APP: false };
  expect((await mount(current)).getAttribute("role")).toBeNull();
  globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { DESKTOP_APP: true };
  delete window.__AGENT_WEBCLIENT_WORKPANEL_BRIDGE__?.openSpaceDocument;
  expect((await mount(current)).getAttribute("role")).toBeNull();
});

it.each(["denied", "disconnected"])("reports %s without opening a browser on failure", async reason => {
  if (reason === "denied") preview.mockResolvedValueOnce({ok:false, error:{code:"capability_denied",message:current}});
  else preview.mockRejectedValueOnce(new Error(current));
  const card = await mount(current);
  await act(async () => card.click());
  expect(preview).toHaveBeenCalledTimes(1);
  expect(mockError).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(mockError.mock.calls)).not.toContain(current);
  expect(mockPanel.openDescriptor).not.toHaveBeenCalled();
});
