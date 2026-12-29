/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { ApprovalDialog } from "./index";
import type { ApprovalActiveAwaiting } from "@/features/tools/lib/toolsState";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
jest.mock("@/shared/i18n", () => ({ useI18n: () => ({ t: (key: string, params?: any) => params?.detail ? `Submit failed: ${params.detail}` : key }) }));
jest.mock("@/shared/ui/useAppMessage", () => ({ useAppMessage: () => ({ warning: jest.fn() }) }));
jest.mock("@/shared/utils/useKeyboard", () => ({ useKeyboard: () => {} }));
jest.mock("@/features/tools/hooks/useAwaitingTimeoutCountdown", () => ({ useAwaitingTimeoutCountdown: () => ({ label: "" }) }));
jest.mock("@/features/tools/components/buildin/useAwaitingResolutionNotice", () => ({ useAwaitingResolutionNotice: () => {} }));
jest.mock("@/shared/ui/MaterialIcon", () => ({ MaterialIcon: () => null }));
jest.mock("@/shared/ui/Pager", () => ({ Pager: ({ panels, index }: any) => panels[index] }));
jest.mock("antd", () => {
  const R = require("react");
  const Box = ({ children }: any) => R.createElement("div", null, children);
  const Radio = R.forwardRef(({ children, value, onClick }: any, _ref: any) => R.createElement("button", { "data-decision": value, onClick }, children));
  Radio.Group = Box;
  return { Radio, Typography: { Paragraph: Box, Text: Box },
    Alert: ({ message, role }: any) => R.createElement("div", { role }, message) };
});
jest.mock("antd/es", () => {
  const R = require("react");
  return { Flex: R.forwardRef(({ children }: any, ref: any) => R.createElement("div", { ref }, children)),
    Input: () => null,
    Button: ({ children, onClick, disabled, loading }: any) => R.createElement("button", { "data-submit": true, onClick, disabled: disabled || loading }, children) };
});
const data = { key: "run:wait", mode: "approval", runId: "run", awaitingId: "wait",
  approvals: [{ id: "tool", description: "Check directories", allowFreeText: true, options: [{ decision: "approve" }] }] } as ApprovalActiveAwaiting;

test("adds only the reasons disclosure to the existing approval card", async () => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const submit = jest.fn();
  const command = "find . -type f -print0 | xargs -0 du -k";
  const baseApproval = { ...data.approvals[0], command };
  const approval = {
    ...baseApproval,
    policy: { requirements: [
      { ruleKey: "xargs-rule", reasonCode: "runtime_wrapper_arguments", subject: "xargs" },
      { reasonCode: "path_outside_read_roots", subject: "/usr/bin/xargs" },
      { reasonCode: "execution_effects_unknown", subject: "/usr/bin/xargs" },
    ] },
  };
  try {
    await act(async () => root.render(React.createElement(ApprovalDialog, {
      data: { ...data, approvals: [approval] },
      onSubmit: submit,
    })));
    const originalCard = host.cloneNode(true) as HTMLElement;
    originalCard.querySelector("details")?.remove();
    const details = host.querySelector("details") as HTMLDetailsElement;
    const summary = details.querySelector("summary") as HTMLElement;
    expect(details.open).toBe(false);
    const windowKeyDown = jest.fn();
    window.addEventListener("keydown", windowKeyDown, { once: true });
    try {
      const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
      expect(summary.dispatchEvent(enter)).toBe(true);
      expect(windowKeyDown).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", windowKeyDown);
    }
    summary.click();
    expect(details.open).toBe(true);
    expect(details.querySelectorAll("li")).toHaveLength(3);
    await act(async () => root.render(React.createElement(ApprovalDialog, {
      data: { ...data, approvals: [baseApproval] },
      onSubmit: submit,
    })));
    expect(host.innerHTML).toBe(originalCard.innerHTML);
    expect(submit).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});

test("switching to reject before submission never sends the previous approval", async () => {
  jest.useFakeTimers();
  const host = document.createElement("div");
  const root = createRoot(host);
  const submit = jest.fn().mockResolvedValue(undefined);
  const request: ApprovalActiveAwaiting = { ...data, approvals: [{
    id: "tool", command: "Edit notes.md", allowFreeText: false,
    options: [{ decision: "approve" }, { decision: "reject" }],
  }] };
  try {
    await act(async () => root.render(React.createElement(ApprovalDialog, { data: request, onSubmit: submit })));
    await act(async () => host.querySelector<HTMLButtonElement>('[data-decision="approve"]')!.click());
    await act(async () => host.querySelector<HTMLButtonElement>('[data-decision="reject"]')!.click());
    await act(async () => { jest.advanceTimersByTime(300); });
    expect(submit.mock.calls).toEqual([[{
      runId: "run", awaitingId: "wait", params: [{ id: "tool", decision: "reject" }],
    }]]);
  } finally { act(() => root.unmount()); jest.useRealTimers(); }
});

test("switching the awaiting cancels a pending approval even if the next tool has the same id", async () => {
  jest.useFakeTimers();
  const host = document.createElement("div");
  const root = createRoot(host);
  const submit = jest.fn().mockResolvedValue(undefined);
  try {
    await act(async () => root.render(React.createElement(ApprovalDialog, { data, onSubmit: submit })));
    await act(async () => host.querySelector<HTMLButtonElement>('[data-decision="approve"]')!.click());
    await act(async () => root.render(React.createElement(ApprovalDialog, {
      data: { ...data, key: "run:next", awaitingId: "next" }, onSubmit: submit,
    })));
    await act(async () => { jest.advanceTimersByTime(300); });
    expect(submit).not.toHaveBeenCalled();
  } finally { act(() => root.unmount()); jest.useRealTimers(); }
});

test.each(["returned", "thrown"])("shows %s submit errors and retries with the existing decision", async (failure) => {
  jest.useFakeTimers();
  const host = document.createElement("div");
  const root = createRoot(host);
  const error = new Error("agentKey does not match run");
  const submit = jest.fn();
  if (failure === "returned") submit.mockResolvedValueOnce(error);
  else submit.mockRejectedValueOnce(error);
  submit.mockResolvedValueOnce(undefined);
  try {
    await act(async () => root.render(React.createElement(ApprovalDialog, { data, onSubmit: submit })));
    await act(async () => (host.querySelector('[data-decision="approve"]') as HTMLButtonElement).click());
    await act(async () => { jest.advanceTimersByTime(300); });
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Submit failed: agentKey does not match run");
    const retry = host.querySelector('[data-submit]') as HTMLButtonElement;
    expect(retry.disabled).toBe(false);
    await act(async () => retry.click());
    expect(submit).toHaveBeenCalledTimes(2);
    expect(submit.mock.calls[1][0]).toEqual({ runId: "run", awaitingId: "wait", params: [{ id: "tool", decision: "approve" }] });
    expect(host.querySelector('[role="alert"]')).toBeNull();
  } finally { act(() => root.unmount()); jest.useRealTimers(); }
});
