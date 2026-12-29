/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { useRuntimeAccessLevel } from "./useRuntimeAccessLevel";
import { createInitialState } from "@/app/state/state";
import { appReducer } from "@/app/state/reducer";
import { readComposerAccessLevel, readComposerQueryAccessLevel, resolveComposerAccessScope } from "../lib/composerAccessLevel";
import type { QueryAccessLevel } from "@/shared/data";

const mockUpdate = jest.fn();
const mockRuns = { updateAccessLevel: mockUpdate };
jest.mock("@/features/transport/hooks/useRealtimeTransport", () => ({ useRunTransport: () => mockRuns }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("commits late receipts to their original Chat and Run so each Chat keeps its confirmed level after run completion without polluting other Chats", async () => {
  const root = createRoot(document.createElement("div"));
  const receipts: Array<() => void> = [];
  mockUpdate.mockImplementation(({ runId, accessLevel }) => new Promise(resolve => receipts.push(() => resolve({
    code: 0, data: { accepted: true, chatAccessUpdated: true, runId, version: 2, accessLevel },
  }))));
  let state = createInitialState();
  const scope = resolveComposerAccessScope(state.accessToken);
  state = appReducer(state, {
    type: "SET_COMPOSER_ACCESS_LEVEL",
    target: { scope, chatId: "", agentKey: "agent" },
    value: "ask_for_approval",
  });
  state = appReducer(state, {
    type: "SET_COMPOSER_ACCESS_LEVEL",
    target: { scope, chatId: "a", agentKey: "" },
    value: "ask_for_approval",
  });
  state = appReducer(state, {
    type: "SET_COMPOSER_ACCESS_LEVEL",
    target: { scope, chatId: "b", agentKey: "" },
    value: "ask_for_approval",
  });
  const confirmed = jest.fn();
  const setAccessLevel = jest.fn();
  let change!: (value: QueryAccessLevel) => Promise<boolean>;
  function Harness({ chatId }: { chatId: string }) {
    ({ change } = useRuntimeAccessLevel({
      scope, chatId, accessLevel: "ask_for_approval", activeRunId: `run-${chatId}`,
      activeRunOwner: { kind: "agent", agentKey: "agent" }, isRunActive: true,
      setAccessLevel,
      onConfirmed: (snapshot, chatAccessUpdated) => {
        confirmed(chatId, snapshot, chatAccessUpdated);
        state = appReducer(state, {
          type: "SYNC_COMPOSER_ACCESS_LEVEL",
          scope,
          chatId,
          snapshot,
          chatAccessUpdated,
        });
      },
      messageApi: { warning: jest.fn(), error: jest.fn() }, t: key => key,
    }));
    return null;
  }
  const show = (chatId: string) => act(() => root.render(<Harness chatId={chatId} />));
  try {
    show("a");
    act(() => { void change("auto_approve"); });
    show("b");
    act(() => { void change("full_access"); });
    expect(confirmed).not.toHaveBeenCalled();
    await act(async () => receipts[1]());
    await act(async () => receipts[0]());
    expect(confirmed.mock.calls).toEqual([
      ["b", { runId: "run-b", accessLevel: "full_access", version: 2 }, true],
      ["a", { runId: "run-a", accessLevel: "auto_approve", version: 2 }, true],
    ]);
    expect(setAccessLevel).not.toHaveBeenCalled();
    expect(readComposerAccessLevel(state, { scope, chatId: "a", agentKey: "agent" })).toBe("auto_approve");
    expect(readComposerQueryAccessLevel(state, { scope, chatId: "a", agentKey: "agent" })).toBeUndefined();
    expect(readComposerAccessLevel(state, { scope, chatId: "b", agentKey: "agent" })).toBe("full_access");
    expect(readComposerQueryAccessLevel(state, { scope, chatId: "b", agentKey: "agent" })).toBeUndefined();
    expect(readComposerAccessLevel(state, { scope, chatId: "", agentKey: "agent" })).toBe("ask_for_approval");
  } finally {
    act(() => root.unmount());
  }
});

it("unblocks the idle Chat after both an accepted and a rejected change", async () => {
  const root = createRoot(document.createElement("div"));
  const setAccessLevel = jest.fn();
  let control!: ReturnType<typeof useRuntimeAccessLevel>;
  function Harness() {
    control = useRuntimeAccessLevel({
      scope: "scope", chatId: "idle", agentKey: "agent", accessLevel: "ask_for_approval",
      activeRunId: "", activeRunOwner: null, isRunActive: false,
      setAccessLevel, onConfirmed: jest.fn(),
      messageApi: { warning: jest.fn(), error: jest.fn() }, t: key => key,
    });
    return null;
  }
  try {
    act(() => root.render(<Harness />));
    for (const accepted of [true, false]) {
      let reply!: () => void;
      mockUpdate.mockImplementationOnce(() => new Promise(resolve => {
        reply = () => resolve({ code: 0, data: { accepted, accessLevel: "auto_approve" } });
      }));
      act(() => { void control.change("auto_approve"); });
      expect(control.pending).toBe(true);
      await act(async () => reply());
      expect(control.pending).toBe(false);
    }
    expect(setAccessLevel).toHaveBeenCalledTimes(1);
    expect(setAccessLevel).toHaveBeenCalledWith("auto_approve");
  } finally {
    act(() => root.unmount());
  }
});
