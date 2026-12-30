/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { RunCompletion, RunExecution, RunIdentity } from "@/features/transport/contracts/realtimeTransport";
import { useStandaloneBtwRuntime } from "./useStandaloneBtwRuntime";

const mockRuns = { subscribe: jest.fn(), startBtw: jest.fn(), interrupt: jest.fn() };
jest.mock("@/features/transport/hooks/useRealtimeTransport", () => ({ useRunTransport: () => mockRuns }));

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
