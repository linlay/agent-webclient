/** @jest-environment jsdom */
import React, { act, useCallback, useMemo, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  MODEL_ROLL_DURATION_MS,
  MODEL_SAVED_HOLD_MS,
  QuerySettingsControls,
} from "./QuerySettingsControls";
import { createInitialState } from "@/app/state/state";
import { appReducer } from "@/app/state/reducer";
import type { AppState } from "@/app/state/types";
import type { AppAction } from "@/app/state/actions";
import type { QueryModelOverride } from "@/shared/data";
import { readComposerModel, readComposerModelKeyLocked } from "../lib/composerModelSelection";
import { resolveComposerAccessScope } from "../lib/composerAccessLevel";
import { interactionDefaults } from "@/shared/contracts/interaction";
import { updateAgentModelConfig, updateChatModel } from "@/shared/data";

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
  updateChatModel: jest.fn(),
}));
function findMenuItem(items: any[] | undefined, key: string): any {
  for (const item of items || []) {
    if (!item) continue;
    if (String(item.key) === key) return item;
    if (Array.isArray(item.children)) {
      const found = findMenuItem(item.children, key);
      if (found) return found;
    }
  }
  return undefined;
}
jest.mock("antd", () => {
  const React = jest.requireActual("react");
  return {
    ...jest.requireActual("antd"),
    Dropdown: ({ menu, disabled, open, onOpenChange, children }: any) => {
      if (menu.selectedKeys) mockAccessMenu = menu;
      const modelItem = !menu.selectedKeys ? findMenuItem(menu.items, "model:new-model") : null;
      const reasoningItem = !menu.selectedKeys ? findMenuItem(menu.items, "reasoning:HIGH") : null;
      return React.createElement(
        "div",
        {
          "data-dropdown-disabled": disabled ? "true" : "false",
          "data-dropdown-open": open ? "true" : "false",
        },
        !menu.selectedKeys && React.createElement("button", {
          "data-test": "open-model-menu",
          type: "button",
          onClick: () => onOpenChange?.(!open, { source: "trigger" }),
        }, "toggle"),
        children,
        !menu.selectedKeys && React.createElement(
          "button",
          {
            "data-test": "model",
            "data-disabled": modelItem?.disabled ? "true" : "false",
            "aria-busy": modelItem?.["aria-busy"],
            className: modelItem?.className,
            onClick: (domEvent: React.MouseEvent) => {
              menu.onClick({ key: "model:new-model", domEvent });
              onOpenChange?.(false, { source: "menu" });
            },
          },
          modelItem?.label || React.createElement("span", { "data-model-name": true }, "select model"),
        ),
        !menu.selectedKeys && React.createElement(
          "button",
          {
            "data-test": "reasoning",
            "aria-busy": reasoningItem?.["aria-busy"],
            className: reasoningItem?.className,
            onClick: () => {
              menu.onClick({ key: "reasoning:HIGH" });
              onOpenChange?.(false, { source: "menu" });
            },
          },
          reasoningItem?.label || "select reasoning",
        ),
      );
    },
  };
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
  (updateChatModel as jest.Mock).mockReset().mockImplementation(async input => ({ code: 0, data: { chatId: input.chatId, model: input.model } }));
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.useRealTimers(); });
async function click(name: string) { await act(async () => container.querySelector<HTMLButtonElement>(`[data-test="${name}"]`)!.click()); }
async function advance(ms: number) { await act(async () => { jest.advanceTimersByTime(ms); }); }
const modelButton = () => container.querySelector<HTMLButtonElement>(".query-model-btn")!;
const modelDropdown = () => modelButton().closest<HTMLElement>("[data-dropdown-open]")!;
const modelLabelSlot = () => modelButton().querySelector<HTMLElement>(".query-model-label")!;
async function loadOld(model: { key: string; reasoningEffort: "LOW" | "HIGH"; keyLocked?: boolean } = { key: "old-model", reasoningEffort: "LOW" }) {
  await act(async () => {
    mockContext.dispatch({ type: "APPLY_CONVERSATION_REPLAY", snapshot: {
      ...createInitialState(), chatId: "old-chat", events: [],
    } });
    mockContext.dispatch({ type: "SYNC_COMPOSER_MODEL", chatId: "old-chat", value: model });
  });
}
function deferredSave() {
  let resolve!: (value: unknown) => void, reject!: (error: Error) => void;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  (updateAgentModelConfig as jest.Mock).mockImplementationOnce(() => promise);
  return {
    resolve: (data: object) => act(async () => resolve({ data: { agentKey: "agent", ...data } })),
    reject: (message: string) => act(async () => reject(new Error(message))),
  };
}
function deferredChatSave() {
  let resolve!: (value: unknown) => void, reject!: (error: Error) => void;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  (updateChatModel as jest.Mock).mockImplementationOnce(() => promise);
  return {
    resolve: (model: { key: string; reasoningEffort: "LOW" | "HIGH" }) =>
      act(async () => resolve({ code: 0, data: { chatId: "old-chat", model } })),
    reject: (message: string) => act(async () => reject(new Error(message))),
  };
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
  await click("open-model-menu");
  await click("model");
  await advance(MODEL_SAVED_HOLD_MS);
  await advance(MODEL_ROLL_DURATION_MS);
  await click("open-model-menu");
  await click("reasoning");
  await advance(MODEL_SAVED_HOLD_MS);
  await advance(MODEL_ROLL_DURATION_MS);
  expect(updateAgentModelConfig).toHaveBeenCalledTimes(2);
  await loadOld();
  expect(container.textContent).toContain("Old Model");
  expect(container.textContent).toContain("composer.query.reasoning.LOW");
  await click("open-model-menu");
  await click("reasoning");
  expect(updateAgentModelConfig).toHaveBeenCalledTimes(2);
  expect(updateChatModel).toHaveBeenCalledWith({
    chatId: "old-chat",
    model: { key: "old-model", reasoningEffort: "HIGH" },
  });
  expect(container.textContent).toContain("composer.query.reasoning.HIGH");
  expect(modelLabelSlot().dataset.modelRollPhase).toBe("idle");
  await act(async () => mockContext.dispatch({ type: "SET_CHAT_ID", chatId: "" }));
  expect(container.textContent).toContain("New Model");
  await loadOld({ key: "old-model", reasoningEffort: "HIGH" });
  expect(container.textContent).toContain("Old Model");
  expect(container.textContent).toContain("composer.query.reasoning.HIGH");
});

it("retains the original Chat model and shows an error when /api/chat/model fails", async () => {
  const save = deferredChatSave();
  await act(async () => root.render(<Harness />));
  await loadOld({ key: "old-model", reasoningEffort: "LOW" });
  await click("open-model-menu");
  await click("model");
  expect(updateChatModel).toHaveBeenCalledWith({
    chatId: "old-chat",
    model: { key: "new-model", reasoningEffort: "LOW" },
  });
  expect(modelButton().textContent).toContain("Old Model");
  await save.reject("active run found for chat");
  expect(mockError).toHaveBeenCalledWith("active run found for chat");
  expect(modelButton().textContent).toContain("Old Model");
  expect(container.textContent).toContain("composer.query.reasoning.LOW");
  expect(updateAgentModelConfig).not.toHaveBeenCalled();
});

it("a late New Chat save cannot overwrite the old Chat selected while it was pending", async () => {
  const save = deferredSave();
  await act(async () => root.render(<Harness />));
  await click("open-model-menu");
  await click("model");
  await loadOld();
  await save.resolve({ modelKey: "new-model", reasoningEffort: "HIGH" });
  expect(modelLabelSlot().dataset.modelRollPhase).toBe("idle");
  expect(modelLabelSlot().textContent).not.toContain("composer.query.model.savedAsDefault");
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

it("selects a remote new Chat model without mutating local or remote Agent defaults", async () => {
  await act(async () => root.render(<Harness mode="CHANNEL" />));
  await click("open-model-menu");
  await click("model");
  expect(modelDropdown().dataset.dropdownOpen).toBe("false");
  await click("reasoning");
  expect(updateAgentModelConfig).not.toHaveBeenCalled();
  expect(mockContext.state.currentAgent?.modelKey).toBe("old-model");
  expect(container.textContent).toContain("New Model");
  expect(readComposerModel(mockContext.state, { scope: resolveComposerAccessScope(mockContext.state.accessToken), chatId: "", agentKey: "agent" })).toMatchObject({ key: "new-model", reasoningEffort: "HIGH" });
});

describe("New Chat in-menu loading and saved-to-model vertical roll", () => {
  it("keeps the menu open with item loading state until saved, then displays saved label and rolls into the model name without tooltip", async () => {
    const save = deferredSave();
    await act(async () => root.render(<Harness />));
    await click("open-model-menu");
    expect(modelDropdown().dataset.dropdownOpen).toBe("true");

    await click("model");
    // Menu stays open with loading indicator on the clicked model item
    expect(modelDropdown().dataset.dropdownOpen).toBe("true");
    const clickedModel = container.querySelector<HTMLButtonElement>('[data-test="model"]')!;
    expect(clickedModel.getAttribute("aria-busy")).toBe("true");
    expect(clickedModel.className).toContain("is-loading");
    expect(clickedModel.querySelector("img")).toBeNull();
    expect(clickedModel.querySelector('[data-material-icon="progress_activity"]')).not.toBeNull();
    expect(modelButton().textContent).toContain("Old Model");
    expect(modelLabelSlot().dataset.modelRollPhase).toBe("idle");

    // Duplicate selections are ignored while saving
    await click("reasoning");
    expect(updateAgentModelConfig).toHaveBeenCalledTimes(1);

    // Server confirms save: menu closes, no saved tooltip pops up, label shows saved text
    await save.resolve({ modelKey: "new-model", reasoningEffort: "LOW" });
    expect(modelDropdown().dataset.dropdownOpen).toBe("false");
    expect(clickedModel.getAttribute("aria-busy")).toBeNull();
    expect(clickedModel.querySelector("img")).not.toBeNull();
    expect(clickedModel.querySelector('[data-material-icon="progress_activity"]')).toBeNull();
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    expect(modelLabelSlot().dataset.modelRollPhase).toBe("saved");
    expect(modelLabelSlot().textContent).toContain("composer.query.model.savedAsDefault");
    expect(modelLabelSlot().querySelector('[data-material-icon="check"]')).toBeNull();
    expect(mockSuccess).not.toHaveBeenCalled();

    // After hold, rolls vertically from saved label into the new model name
    await advance(MODEL_SAVED_HOLD_MS);
    expect(modelLabelSlot().dataset.modelRollPhase).toBe("rolling");
    expect(modelLabelSlot().textContent).toContain("composer.query.model.savedAsDefault");
    expect(modelLabelSlot().textContent).toContain("New Model");

    // After roll duration, settles cleanly on the new model name
    await advance(MODEL_ROLL_DURATION_MS);
    expect(modelLabelSlot().dataset.modelRollPhase).toBe("idle");
    expect(modelLabelSlot().textContent).toBe("New Model");
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
  });

  it("keeps menu open, clears loading, and retains the confirmed model when save fails", async () => {
    const save = deferredSave();
    await act(async () => root.render(<Harness />));
    await click("open-model-menu");
    await click("model");
    expect(modelDropdown().dataset.dropdownOpen).toBe("true");
    expect(container.querySelector('[data-test="model"]')?.getAttribute("aria-busy")).toBe("true");

    await save.reject("save failed");
    expect(mockError).toHaveBeenCalledWith("save failed");
    expect(mockSuccess).not.toHaveBeenCalled();
    expect(modelDropdown().dataset.dropdownOpen).toBe("true");
    expect(container.querySelector('[data-test="model"]')?.getAttribute("aria-busy")).toBeNull();
    expect(modelLabelSlot().dataset.modelRollPhase).toBe("idle");
    expect(modelButton().textContent).toContain("Old Model");
    expect(container.textContent).not.toContain("composer.query.model.savedAsDefault");
  });

  it("shows loading state on reasoning chip and closes menu once confirmed", async () => {
    const save = deferredSave();
    await act(async () => root.render(<Harness />));
    await click("open-model-menu");
    await click("reasoning");
    expect(modelDropdown().dataset.dropdownOpen).toBe("true");
    const reasoningBtn = container.querySelector<HTMLButtonElement>('[data-test="reasoning"]')!;
    expect(reasoningBtn.getAttribute("aria-busy")).toBe("true");
    expect(reasoningBtn.className).toContain("is-loading");

    await save.resolve({ modelKey: "old-model", reasoningEffort: "HIGH" });
    expect(modelDropdown().dataset.dropdownOpen).toBe("false");
    expect(modelLabelSlot().dataset.modelRollPhase).toBe("saved");
    await advance(MODEL_SAVED_HOLD_MS);
  await advance(MODEL_ROLL_DURATION_MS);
    expect(modelLabelSlot().dataset.modelRollPhase).toBe("idle");
    expect(modelButton().textContent).toContain("composer.query.reasoning.HIGH");
  });

  it("skips the rolling animation when prefers-reduced-motion is enabled", async () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = jest.fn(() => ({ matches: true } as MediaQueryList));
    try {
      await act(async () => root.render(<Harness />));
      await click("open-model-menu");
      await click("model");
      expect(modelLabelSlot().dataset.modelRollPhase).toBe("saved");
      await advance(MODEL_SAVED_HOLD_MS);
      expect(modelLabelSlot().dataset.modelRollPhase).toBe("idle");
      expect(modelLabelSlot().textContent).toBe("New Model");
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it("cancels saved roll cleanly when switching to an old chat", async () => {
    await act(async () => root.render(<Harness />));
    await click("open-model-menu");
    await click("model");
    expect(modelLabelSlot().dataset.modelRollPhase).toBe("saved");
    await loadOld();
    expect(modelLabelSlot().dataset.modelRollPhase).toBe("idle");
    expect(modelLabelSlot().textContent).toBe("Old Model");
  });
});

describe("locked chat model (model attestation)", () => {
  it("applies the key lock returned by a confirmed Chat model save", async () => {
    await act(async () => root.render(<Harness />));
    await loadOld();
    (updateChatModel as jest.Mock).mockResolvedValueOnce({
      code: 0, data: { chatId: "old-chat", model: { key: "old-model", reasoningEffort: "HIGH", keyLocked: true } },
    });
    await click("open-model-menu");
    await click("reasoning");
    expect(modelButton().querySelector('[data-material-icon="lock"]')).not.toBeNull();
    expect(container.textContent).toContain("composer.query.reasoning.HIGH");
  });

  it("shows lock icon, blocks model switches, and keeps reasoning effort editable without losing the lock", async () => {
    await act(async () => root.render(<Harness />));
    await loadOld({ key: "old-model", reasoningEffort: "LOW", keyLocked: true });

    expect(modelButton().disabled).toBe(false);
    expect(modelButton().querySelector('[data-material-icon="lock"]')).not.toBeNull();
    expect(modelButton().getAttribute("aria-label")).toContain("composer.query.model.keyLockedTooltip");

    await click("open-model-menu");
    const modelOpt = container.querySelector<HTMLButtonElement>('[data-test="model"]')!;
    expect(modelOpt.dataset.disabled).toBe("true");

    // Clicking a model item while locked is ignored even if triggered programmatically.
    await click("model");
    expect(updateChatModel).not.toHaveBeenCalled();

    // Adjusting reasoning effort still calls /api/chat/model with the locked model key and preserves lock.
    await click("open-model-menu");
    await click("reasoning");
    expect(updateChatModel).toHaveBeenCalledWith({
      chatId: "old-chat",
      model: { key: "old-model", reasoningEffort: "HIGH" },
    });
    expect(container.textContent).toContain("composer.query.reasoning.HIGH");
    expect(modelButton().querySelector('[data-material-icon="lock"]')).not.toBeNull();
    expect(
      readComposerModelKeyLocked(mockContext.state, {
        scope: resolveComposerAccessScope(mockContext.state.accessToken),
        chatId: "old-chat",
        agentKey: "agent",
      }),
    ).toBe(true);
  });

  it("includes locked tooltip label in compact mode", async () => {
    await act(async () => root.render(<Harness compact />));
    await loadOld({ key: "old-model", reasoningEffort: "LOW", keyLocked: true });
    expect(modelButton().querySelector('[data-material-icon="brain"]')).not.toBeNull();
    expect(modelButton().getAttribute("aria-label")).toContain("composer.query.model.keyLockedTooltip");
  });
});
