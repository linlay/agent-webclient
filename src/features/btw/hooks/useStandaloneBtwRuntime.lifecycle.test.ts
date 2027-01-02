/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { RunCompletion, RunExecution, RunIdentity } from "@/features/transport/contracts/realtimeTransport";
import { DESKTOP_LIVE_SURFACE_ACTIVE_EVENT } from "@/shared/data/desktop/desktopSurfaceLifecycle";
import { useStandaloneBtwRuntime } from "./useStandaloneBtwRuntime";

const mockRuns = { subscribe: jest.fn(), startBtw: jest.fn(), interrupt: jest.fn() };
let mockDesktop = false;
const mockRead = jest.fn();
jest.mock("@/features/transport/lib/platformDataRequestTransport", () => ({
  requestPlatformData: (...args: unknown[]) => mockRead(...args),
}));
jest.mock("@/features/transport/hooks/useRealtimeTransport", () => ({
  useRealtimeTransport: () => ({ runs: mockRuns, kind: mockDesktop ? "desktop" : "standalone" }),
}));

const owner = { kind: "agent" as const, agentKey: "agent-a" };
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((accept) => { resolve = accept; });
  return { promise, resolve };
}
function execution() {
  const identity = deferred<RunIdentity>();
  const completion = deferred<RunCompletion>();
  const value: RunExecution = { identity: identity.promise, completion: completion.promise, detach: jest.fn(async () => undefined) };
  return { identity, completion, value };
}
const identity = (runId: string): RunIdentity => ({ requestId: runId, chatId: "chat-a", runId, owner });
let root: Root;
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

beforeEach(() => {
  jest.clearAllMocks();
  mockDesktop = false;
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
});

it("only sends on explicit submit and keeps follow-up and interrupt on the same side branch", async () => {
  const initial = execution();
  const followUp = execution();
  mockRuns.startBtw.mockReturnValueOnce(initial.value).mockReturnValueOnce(followUp.value);
  mockRuns.interrupt.mockResolvedValue({ code: 0, data: { accepted: true, runId: "run-next" } });
  let current!: ReturnType<typeof useStandaloneBtwRuntime>;
  const Harness = () => { current = useStandaloneBtwRuntime({ chatId: "chat-a", owner }); return null; };
  act(() => root.render(React.createElement(Harness)));
  expect(mockRuns.startBtw).not.toHaveBeenCalled();
  expect(mockRuns.subscribe).not.toHaveBeenCalled();

  act(() => { current.setDraft("first"); current.send(); });
  const input = mockRuns.startBtw.mock.calls[0][0];
  await act(async () => {
    initial.identity.resolve(identity("run-initial"));
    await Promise.resolve();
    input.onEvent({ type: "request.query", runId: "run-initial", lane: "btw", sideId: "branch-initial" });
    input.onEvent({ type: "run.start", runId: "run-initial" });
    input.onEvent({ type: "run.complete", runId: "run-initial" });
    initial.completion.resolve({ reason: "done", lastSeq: 2 });
  });
  act(() => { current.setDraft("follow up"); current.send(); });
  expect(mockRuns.startBtw).toHaveBeenCalledTimes(2);
  expect(mockRuns.startBtw).toHaveBeenLastCalledWith(expect.objectContaining({
    btwId: "branch-initial", message: "follow up", owner,
  }));
  await act(async () => { followUp.identity.resolve(identity("run-next")); });
  await act(async () => { current.interrupt(); });
  expect(mockRuns.interrupt).toHaveBeenCalledWith(expect.objectContaining({ runId: "run-next", owner }));
  expect(followUp.value.detach).toHaveBeenCalledTimes(1);
});

it("unmounting one BTW viewer detaches only its own stream", async () => {
  const first = execution();
  const second = execution();
  mockRuns.startBtw.mockReturnValueOnce(first.value).mockReturnValueOnce(second.value);
  const sessions: ReturnType<typeof useStandaloneBtwRuntime>[] = [];
  const Viewer = ({ index }: { index: number }) => {
    sessions[index] = useStandaloneBtwRuntime({ chatId: "chat-a", initialBtwId: "side-" + index, owner });
    return null;
  };
  const render = (showSecond: boolean) => act(() => root.render(React.createElement(React.Fragment, null,
    React.createElement(Viewer, { index: 0 }), showSecond ? React.createElement(Viewer, { index: 1 }) : null)));
  render(true);
  act(() => sessions.forEach(runtime => { runtime.setDraft("send"); runtime.send(); }));
  await act(async () => {
    first.identity.resolve(identity("run-first"));
    second.identity.resolve(identity("run-second"));
  });
  render(false);
  expect(second.value.detach).toHaveBeenCalledTimes(1);
  expect(first.value.detach).not.toHaveBeenCalled();
  expect(mockRuns.interrupt).not.toHaveBeenCalled();
  const firstInput = mockRuns.startBtw.mock.calls[0][0];
  expect(firstInput.btwId).toBe("side-0");
  act(() => firstInput.onEvent({ type: "content.delta", contentId: "side-answer", delta: "still running" }));
  expect([...sessions[0].session.projection.timelineNodes.values()]).toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: "content", text: "still running" }),
  ]));
});

it("keeps the accepted identity when switching before run.start, resumes from the branch cursor and restores a completed answer", async () => {
  mockDesktop = true;
  const initial = execution();
  const resumed = execution();
  mockRuns.startBtw.mockReturnValueOnce(initial.value);
  mockRuns.subscribe.mockReturnValueOnce(resumed.value);
  let current!: ReturnType<typeof useStandaloneBtwRuntime>;
  const onBtwId = jest.fn();
  const Harness = () => { current = useStandaloneBtwRuntime({ chatId: "chat-a", owner, onBtwId }); return null; };
  const activate = (active: boolean) => window.dispatchEvent(new CustomEvent(DESKTOP_LIVE_SURFACE_ACTIVE_EVENT, { detail: { active } }));
  act(() => root.render(React.createElement(Harness)));
  act(() => { current.setDraft("branch question"); current.send(); });
  expect(mockRuns.startBtw).toHaveBeenCalledWith(expect.objectContaining({ detached: true }));
  const runId = "r1";
  const sideId = "side-a";
  const chatId = "chat-a";
  const agentKey = owner.agentKey;
  const requestId = current.session.requestId;
  const base = { runId, agentKey, chatId, timestamp: 1788000000000 };
  const events = [
    { ...base, type: "request.query", requestId, message: "branch question", hidden: true, lane: "btw", seq: 1 },
    { ...base, type: "run.start", seq: 2 },
  ];
  await act(async () => {
    activate(false);
    initial.identity.resolve({ ...identity(runId), requestId, sideId });
    initial.completion.resolve({ reason: "detached", lastSeq: 0 });
  });
  expect(current.session).toMatchObject({ status: "running", btwId: sideId, runId, interruptReady: false });
  expect(onBtwId).toHaveBeenCalledWith(sideId);
  expect(mockRead).not.toHaveBeenCalled();
  mockRead.mockResolvedValueOnce({ data: { chatId, agentKey, sideId, events, activeRun: { runId, lastSeq: 8 } } });
  await act(async () => { activate(true); });
  expect(mockRead).toHaveBeenCalledWith("/api/btw/history", { chatId, sideId });
  const input = mockRuns.subscribe.mock.calls[0][0];
  expect(input).toMatchObject({ runId, chatId, owner, lastSeq: 8, role: "btw" });
  await act(async () => {
    resumed.identity.resolve(identity(runId));
    input.onEvent({ ...base, type: "content.delta", contentId: "answer", delta: "half", seq: 9 });
  });
  act(() => current.setDraft("draft"));
  await act(async () => {
    activate(false);
    resumed.completion.resolve({ reason: "detached", lastSeq: 9 });
  });
  mockRead.mockResolvedValueOnce({ data: { chatId, agentKey, sideId, events: [
    ...events,
    { ...base, type: "content.snapshot", contentId: "answer", text: "full answer", seq: 3 },
    { ...base, type: "run.complete", seq: 4 },
  ] } });
  await act(async () => { activate(true); });
  expect(current.session).toMatchObject({ status: "idle", draft: "draft", btwId: sideId });
  const texts = [...current.session.projection.timelineNodes.values()].map(node => node.text);
  expect(texts.filter(text => text === "branch question")).toHaveLength(1);
  expect(texts.filter(text => text === "full answer")).toHaveLength(1);
  expect(texts).not.toContain("half");
  expect(mockRuns.subscribe).toHaveBeenCalledTimes(1);
  expect(mockRuns.startBtw).toHaveBeenCalledTimes(1);
  expect(mockRuns.interrupt).not.toHaveBeenCalled();
});
