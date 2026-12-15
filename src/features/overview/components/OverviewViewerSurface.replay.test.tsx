/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { getChat } from "@/shared/data";
import { DESKTOP_LIVE_SURFACE_ACTIVE_EVENT } from "@/shared/data/desktop/desktopSurfaceLifecycle";
import type { AgentEvent } from "@/shared/contracts/agentEvents";
import type { PushFrame, PushTransport, RunCompletion, RunExecution, RunSubscribeInput } from "@/features/transport/contracts/realtimeTransport";
import { RealtimeTransportError } from "@/features/transport/contracts/realtimeTransportErrors";
import { OverviewViewerSurface } from "./OverviewViewerSurface";

const mockRuns = { subscribe: jest.fn<RunExecution, [RunSubscribeInput]>() };
let notify: (frame: PushFrame) => void;
const mockPush: PushTransport = {
  subscribe: (_, listener) => {
    notify = listener;
    return () => { notify = () => undefined; };
  },
};
jest.mock("@/features/transport/hooks/useRealtimeTransport", () => ({
  useRunTransport: () => mockRuns, usePushTransport: () => mockPush,
}));
jest.mock("@/shared/data", () => ({ ...jest.requireActual("@/shared/data"), getChat: jest.fn() }));
jest.mock("@/shared/utils/routing", () => ({ ...jest.requireActual("@/shared/utils/routing"), isDesktopAppMode: () => true }));
jest.mock("@/shared/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock("@/features/overview/components/OverviewPanel", () => ({
  OverviewContentView: ({ state }: { state: { events: AgentEvent[] } }) =>
    <output>{state.events.map(event => event.type).join(",")}</output>,
}));

const chatId = "chat-1", runId = "run-2", agentKey = "agent";
const event = (type: string, seq: number) => ({
  chatId, runId, type, seq, agentKey, timestamp: 1_710_000_000_000 + seq,
}) as AgentEvent;
const snapshot = (lastSeq: number | null = 7, detail = "simple") => ({
  status: 200, code: 0, msg: "", data: {
    chatId, agentKey, activeRun: lastSeq === null ? null : { runId, agentKey, lastSeq, detail },
    events: [event("run.start", 5001), ...(lastSeq === null ? [event("run.complete", 5002)] : [])],
  },
});
const expired = new RealtimeTransportError("seq_expired", "outside replay window");
const mount = () => act(async () => { root.render(<OverviewViewerSurface chatId={chatId} />); });
const tick = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
const activate = (active: boolean) => act(async () => {
  window.dispatchEvent(new CustomEvent(DESKTOP_LIVE_SURFACE_ACTIVE_EVENT, { detail: { active } }));
});
let root: Root;
let el: HTMLDivElement;
let fail: boolean;
let complete: (completion: RunCompletion) => void;

beforeEach(() => {
  jest.useFakeTimers();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  el = document.createElement("div");
  root = createRoot(el);
  jest.mocked(getChat).mockReset().mockResolvedValue(snapshot());
  fail = false;
  mockRuns.subscribe.mockReset().mockImplementation(() => ({
    identity: fail ? Promise.reject(expired) : new Promise(() => {}),
    completion: fail ? Promise.resolve({ reason: "error", error: expired, lastSeq: 7 })
      : new Promise(resolve => { complete = resolve; }),
    detach: jest.fn().mockResolvedValue(undefined),
  }));
});
afterEach(() => {
  act(() => root.unmount());
  jest.useRealTimers();
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

it.each([0, 7])("attaches at live cursor %i even when history has a higher seq and follows filtered events to terminal", async cursor => {
  jest.mocked(getChat).mockResolvedValue(snapshot(cursor, "summary"));
  await mount();
  const [input] = mockRuns.subscribe.mock.calls[0];
  expect(input).toMatchObject({ lastSeq: cursor, role: "overview", chatId, runId });
  await act(async () => {
    input.onEvent(event("usage.snapshot", 11));
    input.onEvent(event("run.complete", 15));
    complete({ reason: "done", lastSeq: 15 });
  });
  expect(el.querySelector("output")?.textContent).toBe("run.start,usage.snapshot,run.complete");
  expect(getChat).toHaveBeenCalledTimes(1);
});

it("keeps the saved view, coalesces identity/completion failures and backs off until history advances", async () => {
  fail = true;
  await mount();
  expect(el.querySelector("output")?.textContent).toBe("run.start");
  expect(el.querySelector('[role="alert"]')).toBeTruthy();
  expect(getChat).toHaveBeenCalledTimes(2);
  await tick(1999);
  expect(getChat).toHaveBeenCalledTimes(2);
  await tick(1);
  expect(getChat).toHaveBeenCalledTimes(3);
  await tick(3999);
  expect(getChat).toHaveBeenCalledTimes(3);
  fail = false;
  jest.mocked(getChat).mockResolvedValue(snapshot(50));
  await tick(1);
  expect(mockRuns.subscribe.mock.calls.map(([input]) => input.lastSeq)).toEqual([7, 7, 7, 50]);
  expect(el.querySelector('[role="alert"]')).toBeNull();
  await tick(60_000);
  expect(getChat).toHaveBeenCalledTimes(4);
});

it("a click replaces one delayed retry and hiding cancels it until reactivation", async () => {
  fail = true;
  await mount();
  await act(async () => { el.querySelector("button")!.click(); });
  expect(getChat).toHaveBeenCalledTimes(3);
  await activate(false);
  await tick(60_000);
  expect(getChat).toHaveBeenCalledTimes(3);
  jest.mocked(getChat).mockResolvedValue(snapshot(null));
  await activate(true);
  expect(el.querySelector("output")?.textContent).toBe("run.start,run.complete");
  expect(getChat).toHaveBeenCalledTimes(4);
  expect(mockRuns.subscribe).toHaveBeenCalledTimes(3);
});

it("a repeated detailed gap cannot silently freeze the viewer or deliver stale callbacks", async () => {
  jest.mocked(getChat).mockResolvedValue(snapshot(7, "detailed"));
  await mount();
  const gap = () => act(async () => { mockRuns.subscribe.mock.calls.at(-1)![0].onEvent(event("usage.snapshot", 10)); });
  await gap();
  await gap();
  expect(el.querySelector('[role="alert"]')).toBeTruthy();
  jest.mocked(getChat).mockResolvedValue(snapshot(null));
  await tick(2000);
  await act(async () => { mockRuns.subscribe.mock.calls[0][0].onEvent(event("usage.snapshot", 8)); });
  expect(el.querySelector("output")?.textContent).toBe("run.start,run.complete");
});

it.each(["finished", "detached"])("reconciles a visible %s stream without a terminal event from saved history", async reason => {
  await mount();
  jest.mocked(getChat).mockResolvedValue(snapshot(null));
  await act(async () => complete({ reason, lastSeq: 8 }));
  expect(el.querySelector("output")?.textContent).toBe("run.start,run.complete");
  expect(mockRuns.subscribe).toHaveBeenCalledTimes(1);
});

it("a matching finish wakes only a pending retry and the next Run reuses the open viewer", async () => {
  fail = true;
  await mount();
  const finish = (id: string) => act(async () => notify({
    frame: "push", type: "run.finished", data: { chatId, runId: id, finishedAt: 1_710_000_000_010 },
  }));
  await finish("other");
  expect(getChat).toHaveBeenCalledTimes(2);
  jest.mocked(getChat).mockResolvedValue(snapshot(null));
  await finish(runId);
  expect(el.querySelector("output")?.textContent).toBe("run.start,run.complete");
  fail = false;
  const next = snapshot(0);
  next.data.activeRun!.runId = "next";
  jest.mocked(getChat).mockResolvedValue(next);
  await act(async () => notify({
    frame: "push", type: "run.started", data: { chatId, runId: "next", startedAt: 1_710_000_000_020 },
  }));
  expect(mockRuns.subscribe.mock.calls.at(-1)![0].runId).toBe("next");
  await finish("next");
  await tick(60_000);
  expect(getChat).toHaveBeenCalledTimes(4);
});
