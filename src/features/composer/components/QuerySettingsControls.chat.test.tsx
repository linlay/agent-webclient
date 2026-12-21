/** @jest-environment jsdom */
import React, { act, useCallback, useMemo, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MODEL_SWITCH_FEEDBACK_MS, QuerySettingsControls } from "./QuerySettingsControls";
import { createInitialState } from "@/app/state/state";
import { appReducer } from "@/app/state/reducer";
import type { AppState } from "@/app/state/types";
import type { AppAction } from "@/app/state/actions";
import type { QueryModelOverride } from "@/shared/data";
import { readComposerModel } from "../lib/composerModelSelection";
import { resolveComposerAccessScope } from "../lib/composerAccessLevel";
import { interactionDefaults } from "@/shared/contracts/interaction";
import { updateAgentModelConfig } from "@/shared/data";

const mockSuccess = jest.fn();
const mockError = jest.fn();
jest.mock("@/shared/ui/useAppMessage", () => ({ useAppMessage: () => ({ success: mockSuccess, error: mockError }) }));
let mockModelAllowed = true;
let mockAccessMenu: any;
let mockContext: { state: AppState; dispatch: React.Dispatch<AppAction> };
jest.mock("@/app/state/AppContext", () => ({ useAppContext: () => mockContext }));
jest.mock("@/features/workers/lib/currentWorker", () => ({ resolveCurrentWorkerSummary: () => ({
  type: "agent", sourceId: "agent", raw: mockContext.state.currentAgent,
}) }));
jest.mock("@/shared/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock("@/shared/data", () => ({
  getModelOptions: jest.fn(async () => ({ data: { models: [
    { key: "old-model", name: "Old Model" }, { key: "new-model", name: "New Model" },
  ], reasoningEfforts: [{ key: "LOW", label: "Low" }, { key: "HIGH", label: "High" }] } })),
  updateAgentModelConfig: jest.fn(),
}));
jest.mock("antd", () => {
  const React = jest.requireActual("react");
  return { ...jest.requireActual("antd"), Dropdown: ({ menu, disabled, open, children }: any) => { if (menu.selectedKeys) mockAccessMenu = menu; return React.createElement("div", { "data-dropdown-disabled": disabled ? "true" : "false", "data-dropdown-open": open ? "true" : "false" }, children,
    !menu.selectedKeys && React.createElement("button", { "data-test": "model", onClick: (domEvent: React.MouseEvent) => menu.onClick({key:"model:new-model", domEvent}) }, React.createElement("span", {"data-model-name": true}, "select model")),
    !menu.selectedKeys && React.createElement("button", { "data-test": "reasoning", onClick: () => menu.onClick({key:"reasoning:HIGH"}) }, "select reasoning")); } };
});

function Harness({ access = "ask_for_approval", defaultLevel = "ask_for_approval", mode = "GENERAL", compact = false, disabled = false }: { mode?: "GENERAL" | "CHANNEL"; access?: import("@/shared/data").QueryAccessLevel; defaultLevel?: import("@/shared/data").QueryAccessLevel; compact?: boolean; disabled?: boolean } = {}) {
  const [state, dispatch] = useReducer(appReducer, undefined, () => ({ ...createInitialState(),
    agents: [{ key: "agent", name: "Agent", mode, modelKey: "old-model", reasoningEffort: "LOW" as const }],
    currentAgent: { key: "agent", name: "Agent", mode, modelKey: "old-model", reasoningEffort: "LOW" as const },
  }));
  mockContext = { state, dispatch };
  const target = useMemo(() => ({ scope: resolveComposerAccessScope(state.accessToken), chatId: state.chatId, agentKey: "agent" }), [state.chatId, state.accessToken]);
  const onChange = useCallback((value: QueryModelOverride) => dispatch({ type: "SET_COMPOSER_MODEL", target, value }), [target]);
  return <QuerySettingsControls accessLevel={access} defaultAccessLevel={defaultLevel} compact={compact} disabled={disabled} modelOverride={readComposerModel(state, target)}
    onAccessLevelChange={() => {}} onModelOverrideChange={onChange} interactionConfig={{...interactionDefaults("GENERAL"), model: mockModelAllowed}} />;
}
let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  jest.useFakeTimers();
  mockModelAllowed = true;
  mockSuccess.mockClear(); mockError.mockClear();
  sessionStorage.clear();
  (updateAgentModelConfig as jest.Mock).mockReset().mockImplementation(async input => ({ data: { agentKey: "agent", ...input } }));
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.useRealTimers(); });
async function click(name: string) { await act(async () => container.querySelector<HTMLButtonElement>(`[data-test="${name}"]`)!.click()); }
async function finishSwitchCooldown() { await act(async () => { jest.advanceTimersByTime(MODEL_SWITCH_FEEDBACK_MS); }); }
const modelButton = () => container.querySelector<HTMLButtonElement>(".query-model-btn")!;
async function loadOld() {
  await act(async () => mockContext.dispatch({ type: "APPLY_CONVERSATION_REPLAY", snapshot: {
    ...createInitialState(), chatId: "old-chat", events: [{ type: "request.query", chatId: "old-chat", runId: "old-run", model: { key: "old-model", reasoningEffort: "LOW" } }],
  } }));
}
it("keeps the disabled model and effort readable in the WorkPanel input tooltip without opening a menu", async () => {
  await act(async () => root.render(<Harness compact disabled />));
  expect(modelButton().disabled).toBe(true);
  const trigger = modelButton().closest<HTMLElement>('[tabindex="0"]')!;
  await act(async () => trigger.focus());
  const hint = document.querySelector('.composer-action-tooltip [role="tooltip"]');
  expect(hint?.textContent).toContain("Old Model");
  expect(hint?.textContent).toContain("composer.query.reasoning.LOW");
  expect(container.querySelector('[data-dropdown-open="true"]')).toBeNull();
  await act(async () => trigger.blur());
  expect(document.querySelector(".ant-tooltip:not(.ant-tooltip-hidden)")).toBeNull();
});

it("keeps old Chat model/effort after New Chat changes, and edits old Chat without changing Agent defaults", async () => {
  await act(async () => root.render(<Harness />));
  await click("model");
  await finishSwitchCooldown();
  await click("reasoning");
  await finishSwitchCooldown();
  expect(updateAgentModelConfig).toHaveBeenCalledTimes(2);
  await loadOld();
  expect(container.textContent).toContain("Old Model");
  expect(container.textContent).toContain("composer.query.reasoning.LOW");
  await click("reasoning");
  expect(updateAgentModelConfig).toHaveBeenCalledTimes(2);
  expect(container.textContent).toContain("composer.query.reasoning.HIGH");
  await act(async () => mockContext.dispatch({ type: "SET_CHAT_ID", chatId: "" }));
  expect(container.textContent).toContain("New Model");
  await loadOld();
  expect(container.textContent).toContain("Old Model");
  expect(container.textContent).toContain("composer.query.reasoning.HIGH");
});
it("a late New Chat save cannot overwrite the old Chat selected while it was pending", async () => {
  let finish!: (value: unknown) => void;
  (updateAgentModelConfig as jest.Mock).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await act(async () => root.render(<Harness />));
  await click("model");
  await loadOld();
  await act(async () => finish({ data: { agentKey: "agent", modelKey: "new-model", reasoningEffort: "HIGH" } }));
  expect(document.querySelector('[role="tooltip"]')?.textContent ?? "").not.toContain("composer.query.model.savedAsDefault");
  expect(container.textContent).toContain("Old Model");
  expect(container.textContent).toContain("composer.query.reasoning.LOW");
});

it("keeps the Chat preference while model capability is temporarily unavailable", async () => {
  await act(async () => root.render(<Harness />));
  await loadOld(); await click("reasoning");
  mockModelAllowed = false;
  await act(async () => root.render(<Harness />));
  mockModelAllowed = true;
  await act(async () => root.render(<Harness />));
  expect(container.textContent).toContain("Old Model");
  expect(container.textContent).toContain("composer.query.reasoning.HIGH");
  expect(updateAgentModelConfig).not.toHaveBeenCalled();
});

 it("shows only three concrete choices while resolving the invisible default from backend metadata", async () => {
  await act(async () => root.render(<Harness access="default" defaultLevel="full_access" />));
  expect(mockAccessMenu.items.map((item: any) => item.key)).toEqual(["ask_for_approval", "auto_approve", "full_access"]);
  expect(mockAccessMenu.selectedKeys).toEqual(["full_access"]);
  expect(container.textContent).toContain("composer.query.access.full_access");
  expect(container.textContent).not.toContain("followLabel");
  expect(container.textContent).not.toContain("agent_default");
});

it("uses server-confirmed New Chat settings without writing a Composer model copy", async () => {
  await act(async () => root.render(<Harness />));
  expect(container.textContent).toContain("Old Model");
  (updateAgentModelConfig as jest.Mock).mockResolvedValueOnce({ data: {
    agentKey: "agent", modelKey: "new-model", reasoningEffort: "LOW", serviceTier: "FAST",
  } });
  await click("reasoning");
  expect(updateAgentModelConfig).toHaveBeenCalledWith(expect.objectContaining({ agentKey: "agent", reasoningEffort: "HIGH" }));
  expect(modelButton().disabled).toBe(false);
  expect(modelButton().textContent).toContain("New Model");
  expect(modelButton().textContent).toContain("composer.query.reasoning.LOW");
  expect(document.querySelector('[role="tooltip"]')?.textContent).toContain("composer.query.model.savedAsDefault");
  await finishSwitchCooldown();
  expect(modelButton().disabled).toBe(false);
  expect(container.textContent).toContain("New Model");
  expect(container.textContent).toContain("composer.query.reasoning.LOW");
  expect(readComposerModel(mockContext.state, { scope: "", chatId: "", agentKey: "agent" })).toEqual({
    key: "new-model", reasoningEffort: "LOW", serviceTier: "FAST",
  });
  expect(mockContext.state.modelByChatId).toEqual({});
  expect(mockContext.state).not.toHaveProperty("newChatModelByAgentKey");
});

it("does not show a toast popup after a successful New Chat save", async () => {
  await act(async () => root.render(<Harness />));
  await click("model");
  await finishSwitchCooldown();
  await click("reasoning");
  await finishSwitchCooldown();
  expect(mockSuccess).not.toHaveBeenCalled();
  await loadOld(); await click("reasoning");
  expect(mockSuccess).not.toHaveBeenCalled();
});

it("clears switching feedback and does not show a success toast when saving fails", async () => {
  (updateAgentModelConfig as jest.Mock).mockRejectedValueOnce(new Error("save failed"));
  await act(async () => root.render(<Harness />));
  await click("model");
  expect(mockSuccess).not.toHaveBeenCalled();
  expect(mockError).toHaveBeenCalledWith("save failed");
  expect(modelButton().disabled).toBe(false);
  expect(container.textContent).toContain("Old Model");
  expect(container.textContent).not.toContain("composer.query.model.switching");
  expect(container.textContent).not.toContain("composer.query.model.savedAsDefault");
});


it("selects a remote new Chat model without mutating local or remote Agent defaults", async () => {
  await act(async () => root.render(<Harness mode="CHANNEL" />));
  await click("model"); await click("reasoning");
  expect(updateAgentModelConfig).not.toHaveBeenCalled();
  expect(mockContext.state.currentAgent?.modelKey).toBe("old-model");
  expect(container.textContent).toContain("New Model");
  expect(readComposerModel(mockContext.state, {scope:resolveComposerAccessScope(mockContext.state.accessToken), chatId:"", agentKey:"agent"})).toMatchObject({key:"new-model",reasoningEffort:"HIGH"});
});

describe("New Chat selection takes effect before the Agent default is saved", () => {
  const newChat = () => readComposerModel(mockContext.state, { scope: resolveComposerAccessScope(mockContext.state.accessToken), chatId: "", agentKey: "agent" });
  function deferredSave() {
    let resolve!: (value: unknown) => void, reject!: (error: Error) => void;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    (updateAgentModelConfig as jest.Mock).mockImplementationOnce(() => promise);
    return { resolve: (data: object) => act(async () => resolve({ data: { agentKey: "agent", ...data } })), reject: (message: string) => act(async () => reject(new Error(message))) };
  }

  it("locks selection for 1s while keeping the new model visible and shows saved tooltip after save", async () => {
    await act(async () => root.render(<Harness />));
    const save = deferredSave();
    await click("model");
    expect(modelButton().disabled).toBe(true);
    expect(modelButton().getAttribute("aria-label")).toContain("composer.query.model.switching");
    expect(modelButton().textContent).toContain("New Model");
    expect(modelButton().textContent).toContain("composer.query.reasoning.LOW");
    expect(newChat()).toEqual({ key: "new-model", reasoningEffort: "LOW" });
    expect(mockContext.state.currentAgent?.modelKey).toBe("old-model");
    // 1 秒内不能再次选择。
    await click("reasoning");
    expect(newChat()).toEqual({ key: "new-model", reasoningEffort: "LOW" });
    expect(updateAgentModelConfig).toHaveBeenCalledTimes(1);

    await act(async () => { jest.advanceTimersByTime(MODEL_SWITCH_FEEDBACK_MS - 1); });
    expect(modelButton().disabled).toBe(true);
    expect(modelButton().getAttribute("aria-label")).toContain("composer.query.model.switching");

    await act(async () => { jest.advanceTimersByTime(1); });
    expect(modelButton().disabled).toBe(false);
    expect(modelButton().textContent).toContain("New Model");
    expect(modelButton().getAttribute("aria-label")).not.toContain("composer.query.model.switching");
    expect(mockContext.state.currentAgent?.modelKey).toBe("old-model");
    expect(mockSuccess).not.toHaveBeenCalled();

    await save.resolve({ modelKey: "new-model", reasoningEffort: "LOW" });
    expect(mockContext.state.currentAgent?.modelKey).toBe("new-model");
    expect(mockContext.state.pendingAgentModel).toBeNull();
    expect(newChat()).toEqual({ key: "new-model", reasoningEffort: "LOW" });
    expect(modelButton().textContent).toContain("New Model");
    expect(document.querySelector('[role="tooltip"]')?.textContent).toContain("composer.query.model.savedAsDefault");
    expect(modelButton().disabled).toBe(false);
    await finishSwitchCooldown();
    expect(modelButton().textContent).toContain("New Model");
    expect(mockSuccess).not.toHaveBeenCalled();
  });

  it("shows save confirmation tooltip above the full button and restores its normal tooltip", async () => {
    await act(async () => root.render(<Harness />));
    await click("model");
    expect(modelButton().textContent).toContain("New Model");
    expect(document.querySelector('[role="tooltip"]')?.textContent).toContain("composer.query.model.savedAsDefault");
    await finishSwitchCooldown();
    expect(document.querySelector(".ant-tooltip:not(.ant-tooltip-hidden)")).toBeNull();
    await act(async () => { modelButton().focus(); });
    expect(document.querySelector('[role="tooltip"]')?.textContent).toContain("composer.query.model.tooltip");
  });

  it("shows confirmation on the compact icon without requiring hover", async () => {
    await act(async () => root.render(<Harness compact />));
    const save = deferredSave();
    await click("model");
    expect(modelButton().disabled).toBe(true);
    expect(modelButton().getAttribute("aria-label")).toContain("composer.query.model.switching");
    await finishSwitchCooldown();
    expect(modelButton().disabled).toBe(false);
    expect(modelButton().getAttribute("aria-label")).toContain("New Model");
    await save.resolve({ modelKey: "new-model", reasoningEffort: "LOW" });
    expect(modelButton().getAttribute("aria-label")).toContain("composer.query.model.savedAsDefault");
    expect(document.querySelector('[role="tooltip"]')?.textContent).toContain("composer.query.model.savedAsDefault");
    await finishSwitchCooldown();
    expect(modelButton().getAttribute("aria-label")).toContain("New Model");
  });

  it("returns to the confirmed default when the save fails during or after the 1s feedback", async () => {
    await act(async () => root.render(<Harness />));
    const firstFail = deferredSave();
    await click("model");
    expect(newChat().key).toBe("new-model");
    expect(modelButton().disabled).toBe(true);
    await firstFail.reject("save failed");
    expect(mockError).toHaveBeenCalledWith("save failed");
    expect(modelButton().disabled).toBe(false);
    expect(container.textContent).toContain("Old Model");
    expect(mockContext.state.pendingAgentModel).toBeNull();
    expect(newChat()).toEqual({ key: "old-model", reasoningEffort: "LOW" });

    const lateFail = deferredSave();
    await click("model");
    await finishSwitchCooldown();
    expect(container.textContent).toContain("New Model");
    await lateFail.reject("late failure");
    expect(mockError).toHaveBeenCalledWith("late failure");
    expect(container.textContent).toContain("Old Model");
    expect(newChat()).toEqual({ key: "old-model", reasoningEffort: "LOW" });
  });

  it("builds each further choice after cooldown on the previous one without success popups", async () => {
    await act(async () => root.render(<Harness />));
    const first = deferredSave();
    const last = deferredSave();
    await click("model");
    await finishSwitchCooldown();
    await click("reasoning");
    expect(updateAgentModelConfig).toHaveBeenCalledTimes(1);
    expect(newChat()).toEqual({ key: "new-model", reasoningEffort: "HIGH" });
    await first.resolve({ modelKey: "new-model", reasoningEffort: "LOW" });
    expect(modelButton().getAttribute("aria-label")).toContain("composer.query.model.switching");
    await last.resolve({ modelKey: "new-model", reasoningEffort: "HIGH" });
    expect(document.querySelector('[role="tooltip"]')?.textContent).toContain("composer.query.model.savedAsDefault");
    expect(updateAgentModelConfig).toHaveBeenCalledTimes(2);
    expect(updateAgentModelConfig).toHaveBeenLastCalledWith(expect.objectContaining({ modelKey: "new-model", reasoningEffort: "HIGH" }));
    expect(mockContext.state.currentAgent).toMatchObject({ modelKey: "new-model", reasoningEffort: "HIGH" });
    expect(mockContext.state.pendingAgentModel).toBeNull();
    await loadOld();
    expect(document.querySelector(".ant-tooltip:not(.ant-tooltip-hidden)")).toBeNull();
    expect(mockSuccess).not.toHaveBeenCalled();
  });

  it("keeps the newer choice and its switching feedback when an earlier save fails", async () => {
    await act(async () => root.render(<Harness />));
    const first = deferredSave();
    await click("model");
    await finishSwitchCooldown();
    await click("reasoning");
    expect(modelButton().disabled).toBe(true);
    await first.reject("stale failure");
    expect(mockError).not.toHaveBeenCalled();
    expect(document.querySelector('[role="tooltip"]')?.textContent).toContain("composer.query.model.savedAsDefault");
    expect(mockContext.state.currentAgent).toMatchObject({ modelKey: "new-model", reasoningEffort: "HIGH" });
    await finishSwitchCooldown();
    expect(modelButton().disabled).toBe(false);
    expect(mockSuccess).not.toHaveBeenCalled();
  });
});

describe("New Chat model fly-in", () => {
  const ghost = () => document.querySelector<HTMLElement>("[data-model-fly]");
  const advance = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
  const animate = jest.fn(() => ({ cancel: jest.fn(), onfinish: null as null | (() => void) }));
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "animate");
  beforeEach(() => {
    animate.mockClear();
    Object.defineProperty(HTMLElement.prototype, "animate", { configurable: true, value: animate });
    jest.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ left: 10, top: 20, width: 400, height: 20 } as DOMRect);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    if (original) Object.defineProperty(HTMLElement.prototype, "animate", original);
    else Reflect.deleteProperty(HTMLElement.prototype, "animate");
  });

  it("flies immediately to the new model slot without waiting and shows saved tooltip on landing", async () => {
    await act(async () => root.render(<Harness />));
    await click("model");
    // 立即开始飞入：按钮已占位新模型名（同步设为 opacity: 0）并启动动画，不再干等 600ms。
    expect(ghost()).toBeTruthy();
    expect(animate).toHaveBeenCalledWith(
      expect.objectContaining({ transform: expect.any(Array) }),
      expect.objectContaining({ duration: 280 }),
    );
    expect(modelButton().querySelector<HTMLElement>(".query-model-label")?.style.opacity).toBe("0");
    expect(document.querySelector('[role="tooltip"]')).toBeNull();

    // 落地时先同步恢复目标文本可见再清除浮层（无空白闪烁帧），再弹出“已保存为默认”轻提示。
    await act(async () => { animate.mock.results[0].value.onfinish(); });
    expect(ghost()).toBeNull();
    expect(modelButton().querySelector<HTMLElement>(".query-model-label")?.style.opacity).toBe("");
    expect(modelButton().textContent).toContain("New Model");
    expect(modelButton().className).not.toContain("is-saved");
    expect(document.querySelector('[role="tooltip"]')?.textContent).toContain("composer.query.model.savedAsDefault");
  });

  it("still completes fly-in smoothly even when saving takes over 500ms", async () => {
    (updateAgentModelConfig as jest.Mock).mockImplementationOnce(input =>
      new Promise(resolve => setTimeout(() => resolve({ data: { agentKey: "agent", ...input } }), 550)));
    await act(async () => root.render(<Harness />));
    await click("model");
    expect(ghost()).toBeTruthy();
    expect(animate).toHaveBeenCalledWith(expect.objectContaining({ transform: expect.any(Array) }), expect.anything());
    await act(async () => { animate.mock.results[0].value.onfinish(); });
    expect(ghost()).toBeNull();
    await advance(550);
    expect(document.querySelector('[role="tooltip"]')?.textContent).toContain("composer.query.model.savedAsDefault");
  });

  it.each([100, 260])("removes the overlay when switching chats after %i ms", async ms => {
    await act(async () => root.render(<Harness />));
    await click("model");
    await advance(ms);
    expect(ghost()).toBeTruthy();
    await loadOld();
    expect(ghost()).toBeNull();
    await advance(1200);
    expect(modelButton().textContent).toContain("Old Model");
  });
});
