/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createInitialState } from "@/app/state/AppContext";
import { PlanPanel } from "@/features/plan/components/PlanPanel";
import { t } from "@/shared/i18n";

jest.mock("@/app/state/AppContext", () => {
  const actual = jest.requireActual("@/app/state/AppContext");
  return {
    ...actual,
    useAppState: jest.fn(),
    useAppDispatch: jest.fn(),
  };
});

const { useAppState, useAppDispatch } = jest.requireMock(
  "@/app/state/AppContext",
) as {
  useAppState: jest.Mock;
  useAppDispatch: jest.Mock;
};

describe("PlanPanel close interaction", () => {
  let host: HTMLDivElement;
  let root: Root;
  let dispatchMock: jest.Mock;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    window.localStorage.clear();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    dispatchMock = jest.fn();
    useAppDispatch.mockReturnValue(dispatchMock);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("stays closed across same-plan updates and conversation switches back", () => {
    const baseState = createInitialState();
    let state = {
      ...baseState,
      chatId: "chat_1",
      plan: {
        planId: "plan_1",
        plan: [{ taskId: "task_1", description: "Step 1" }],
      },
    };
    useAppState.mockImplementation(() => state);

    act(() => root.render(React.createElement(PlanPanel)));
    const closeButton = host.querySelector<HTMLButtonElement>(
      `button[aria-label="${t("plan.panel.close")}"]`,
    );
    expect(closeButton).not.toBeNull();

    act(() => closeButton!.click());
    expect(host.innerHTML).toBe("");

    // Updating the same plan does not reopen it.
    state = {
      ...state,
      plan: {
        planId: "plan_1",
        plan: [{ taskId: "task_1", description: "Step 1 updated" }],
      },
    };
    act(() => root.render(React.createElement(PlanPanel)));
    expect(host.innerHTML).toBe("");

    // Switching to another conversation (including unmounting/remounting) shows that conversation's plan.
    act(() => root.unmount());
    root = createRoot(host);
    state = {
      ...baseState,
      chatId: "chat_2",
      plan: {
        planId: "plan_1",
        plan: [{ taskId: "task_1", description: "Other chat step" }],
      },
    };
    act(() => root.render(React.createElement(PlanPanel)));
    expect(host.querySelector(".plan-title")?.textContent).toBe(
      t("plan.summary.titleText"),
    );

    // Switching back to the original conversation keeps the dismissed plan hidden.
    act(() => root.unmount());
    root = createRoot(host);
    state = {
      ...baseState,
      chatId: "chat_1",
      plan: {
        planId: "plan_1",
        plan: [{ taskId: "task_1", description: "Step 1" }],
      },
    };
    act(() => root.render(React.createElement(PlanPanel)));
    expect(host.innerHTML).toBe("");

    // A new planId in the same conversation renders again.
    state = {
      ...state,
      plan: {
        planId: "plan_2",
        plan: [{ taskId: "task_2", description: "New plan" }],
      },
    };
    act(() => root.render(React.createElement(PlanPanel)));
    expect(host.querySelector(".plan-title")?.textContent).toBe(
      t("plan.summary.titleText"),
    );
  });
});
