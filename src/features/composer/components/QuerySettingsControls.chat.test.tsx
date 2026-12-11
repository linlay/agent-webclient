/** @jest-environment jsdom */
import React, { act, useCallback, useMemo, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QuerySettingsControls, clearCoderModelOptionsCacheForTest } from "./QuerySettingsControls";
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
  return { ...jest.requireActual("antd"), Dropdown: ({ menu, children }: any) => { if (menu.selectedKeys) mockAccessMenu = menu; return React.createElement("div", null, children,
    !menu.selectedKeys && React.createElement("button", { "data-test": "model", onClick: () => menu.onClick({key:"model:new-model"}) }, "select model"),
    !menu.selectedKeys && React.createElement("button", { "data-test": "reasoning", onClick: () => menu.onClick({key:"reasoning:HIGH"}) }, "select reasoning")); } };
});

function Harness({ access = "ask_for_approval", defaultLevel = "ask_for_approval", mode = "GENERAL" }: { mode?: "GENERAL" | "CHANNEL"; access?: import("@/shared/data").QueryAccessLevel; defaultLevel?: import("@/shared/data").QueryAccessLevel } = {}) {
  const [state, dispatch] = useReducer(appReducer, undefined, () => ({ ...createInitialState(),
    agents: [{ key: "agent", name: "Agent", mode, modelKey: "old-model", reasoningEffort: "LOW" as const }],
    currentAgent: { key: "agent", name: "Agent", mode, modelKey: "old-model", reasoningEffort: "LOW" as const },
  }));
  mockContext = { state, dispatch };
  const target = useMemo(() => ({ scope: resolveComposerAccessScope(state.accessToken), chatId: state.chatId, agentKey: "agent" }), [state.chatId, state.accessToken]);
  const onChange = useCallback((value: QueryModelOverride) => dispatch({ type: "SET_COMPOSER_MODEL", target, value }), [target]);
  return <QuerySettingsControls accessLevel={access} defaultAccessLevel={defaultLevel} modelOverride={readComposerModel(state, target)}
    onAccessLevelChange={() => {}} onModelOverrideChange={onChange} interactionConfig={{...interactionDefaults("GENERAL"), model: mockModelAllowed}} />;
}
let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  mockModelAllowed = true;
  mockSuccess.mockClear(); mockError.mockClear();
  sessionStorage.clear(); clearCoderModelOptionsCacheForTest();
  (updateAgentModelConfig as jest.Mock).mockReset().mockImplementation(async input => ({ data: { agentKey: "agent", ...input } }));
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });
async function click(name: string) { await act(async () => container.querySelector<HTMLButtonElement>(`[data-test="${name}"]`)!.click()); }
async function loadOld() {
  await act(async () => mockContext.dispatch({ type: "APPLY_CONVERSATION_REPLAY", snapshot: {
    ...createInitialState(), chatId: "old-chat", events: [{ type: "request.query", chatId: "old-chat", runId: "old-run", model: { key: "old-model", reasoningEffort: "LOW" } }],
  } }));
}
it("keeps old Chat model/effort after New Chat changes, and edits old Chat without changing Agent defaults", async () => {
  await act(async () => root.render(<Harness />));
  await click("model"); await click("reasoning");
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
  expect(container.textContent).toContain("New Model");
  expect(container.textContent).toContain("composer.query.reasoning.LOW");
  expect(readComposerModel(mockContext.state, { scope: "", chatId: "", agentKey: "agent" })).toEqual({
    key: "new-model", reasoningEffort: "LOW", serviceTier: "FAST",
  });
  expect(mockContext.state.modelByChatId).toEqual({});
  expect(mockContext.state).not.toHaveProperty("newChatModelByAgentKey");
});

it("shows a saved-default hint only after a successful New Chat save", async () => {
  await act(async () => root.render(<Harness />));
  await click("model"); await click("reasoning");
  expect(mockSuccess).toHaveBeenCalledTimes(2);
  expect(mockSuccess).toHaveBeenLastCalledWith("composer.query.model.savedAsDefault");
  await loadOld(); await click("reasoning");
  expect(mockSuccess).toHaveBeenCalledTimes(2);
});

it("does not show a saved-default hint when saving fails", async () => {
  (updateAgentModelConfig as jest.Mock).mockRejectedValueOnce(new Error("save failed"));
  await act(async () => root.render(<Harness />));
  await click("model");
  expect(mockSuccess).not.toHaveBeenCalled();
  expect(mockError).toHaveBeenCalledWith("save failed");
  expect(container.textContent).toContain("Old Model");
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

  it("shows and sends the choice while the save is in flight, then follows the server result", async () => {
    await act(async () => root.render(<Harness />));
    const save = deferredSave();
    await click("model");
    expect(container.textContent).toContain("New Model");
    expect(container.textContent).not.toContain("composer.query.model.saving");
    expect(newChat()).toEqual({ key: "new-model", reasoningEffort: "LOW" });
    expect(mockContext.state.currentAgent?.modelKey).toBe("old-model");
    expect(mockSuccess).not.toHaveBeenCalled();
    await save.resolve({ modelKey: "new-model", reasoningEffort: "LOW" });
    expect(mockContext.state.currentAgent?.modelKey).toBe("new-model");
    expect(mockContext.state.pendingAgentModel).toBeNull();
    expect(newChat()).toEqual({ key: "new-model", reasoningEffort: "LOW" });
    expect(mockSuccess).toHaveBeenCalledTimes(1);
  });

  it("returns to the confirmed default when the save fails", async () => {
    await act(async () => root.render(<Harness />));
    const save = deferredSave();
    await click("model");
    expect(newChat().key).toBe("new-model");
    await save.reject("save failed");
    expect(mockError).toHaveBeenCalledWith("save failed");
    expect(container.textContent).toContain("Old Model");
    expect(mockContext.state.pendingAgentModel).toBeNull();
    expect(newChat()).toEqual({ key: "old-model", reasoningEffort: "LOW" });
  });

  it("builds each further choice on the previous one and reports only the last save", async () => {
    await act(async () => root.render(<Harness />));
    const first = deferredSave();
    await click("model"); await click("reasoning");
    expect(updateAgentModelConfig).toHaveBeenCalledTimes(1);
    expect(newChat()).toEqual({ key: "new-model", reasoningEffort: "HIGH" });
    await first.resolve({ modelKey: "new-model", reasoningEffort: "LOW" });
    expect(updateAgentModelConfig).toHaveBeenCalledTimes(2);
    expect(updateAgentModelConfig).toHaveBeenLastCalledWith(expect.objectContaining({ modelKey: "new-model", reasoningEffort: "HIGH" }));
    expect(mockContext.state.currentAgent).toMatchObject({ modelKey: "new-model", reasoningEffort: "HIGH" });
    expect(mockContext.state.pendingAgentModel).toBeNull();
    expect(mockSuccess).toHaveBeenCalledTimes(1);
  });

  it("keeps the newer choice when an earlier save fails", async () => {
    await act(async () => root.render(<Harness />));
    const first = deferredSave();
    await click("model"); await click("reasoning");
    await first.reject("stale failure");
    expect(mockError).not.toHaveBeenCalled();
    expect(mockContext.state.currentAgent).toMatchObject({ modelKey: "new-model", reasoningEffort: "HIGH" });
    expect(mockSuccess).toHaveBeenCalledTimes(1);
  });
});
