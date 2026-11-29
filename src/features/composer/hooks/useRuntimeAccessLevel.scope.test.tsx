/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { useRuntimeAccessLevel } from "./useRuntimeAccessLevel";
import type { QueryAccessLevel } from "@/shared/data";

const mockUpdate = jest.fn();
const mockRuns = { updateAccessLevel: mockUpdate };
jest.mock("@/features/transport/hooks/useRealtimeTransport", () => ({ useRunTransport: () => mockRuns }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("keeps a late receipt on its original Chat and Run without changing draft preferences", async () => {
  const root = createRoot(document.createElement("div"));
  const receipts: Array<() => void> = [];
  mockUpdate.mockImplementation(({ runId }) => new Promise(resolve => receipts.push(() => resolve({
    code: 0, data: { accepted: true, runId, version: 2, accessLevel: "auto_approve" },
  }))));
  const confirmed = jest.fn();
  const setAccessLevel = jest.fn();
  let change!: (value: QueryAccessLevel) => Promise<boolean>;
  function Harness({ chatId }: { chatId: string }) {
    ({ change } = useRuntimeAccessLevel({
      scope: "user", chatId, accessLevel: "ask_for_approval", activeRunId: `run-${chatId}`,
      activeRunOwner: { kind: "agent", agentKey: "agent" }, isRunActive: true,
      setAccessLevel, onConfirmed: snapshot => confirmed(chatId, snapshot),
      messageApi: { warning: jest.fn(), error: jest.fn() }, t: key => key,
    }));
    return null;
  }
  const show = (chatId: string) => act(() => root.render(<Harness chatId={chatId} />));
  try {
    show("a");
    act(() => { void change("full_access"); });
    show("b");
    act(() => { void change("full_access"); });
    expect(confirmed).not.toHaveBeenCalled();
    await act(async () => receipts[1]());
    await act(async () => receipts[0]());
    expect(confirmed.mock.calls).toEqual(["b", "a"].map(id => [id, {
      runId: `run-${id}`, accessLevel: "auto_approve", version: 2,
    }]));
    expect(setAccessLevel).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
  }
});
