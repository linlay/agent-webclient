/** @jest-environment jsdom */
import { interactionDefaults } from "@/shared/contracts/interaction";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QuerySettingsControls } from "./QuerySettingsControls";
import { dataQueryCache } from "@/shared/data/query/serverState";
import { getModelOptions } from "@/shared/data/api/routedClient";

const mockRequest = jest.fn();
jest.mock("@/shared/data/api/dataRequestExecutor", () => ({
  requestDataThroughExecutor: (...args: unknown[]) => mockRequest(...args),
}));
jest.mock("@/shared/config/backendMode", () => ({ getBackendMode: () => "gateway" }));
let mockChatId = "";
jest.mock("@/app/state/AppContext", () => ({
  useAppContext: () => ({ state: { agents: [], chatId: mockChatId }, dispatch: jest.fn() }),
}));
const worker: { type: string; sourceId: string; raw: Record<string, unknown> } = {
  type: "agent", sourceId: "coder",
  raw: { mode: "CODER" },
};
jest.mock("@/features/workers/lib/currentWorker", () => ({ resolveCurrentWorkerSummary: () => worker }));
jest.mock("@/shared/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

const response = (key: string) => ({ data: { models: [{ key, name: key }] } });

describe("Composer model catalog", () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeAll(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    window.matchMedia = jest.fn().mockImplementation(() => ({ matches: false, addListener: jest.fn(), removeListener: jest.fn() }));
  });
  beforeEach(() => {
    worker.sourceId = "coder";
    worker.raw = { mode: "CODER" };
    mockChatId = "";
    dataQueryCache.clear();
    mockRequest.mockReset().mockResolvedValue(response("cached"));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); });

  const button = () => document.querySelector<HTMLButtonElement>('[aria-label="composer.query.model.refresh"]')!;
  const modelNames = () => Array.from(document.querySelectorAll("[data-model-name]"), node => node.textContent);
  async function renderAgent(agentKey: string, onChange = jest.fn()) {
    worker.sourceId = agentKey;
    await act(async () => root.render(React.createElement(QuerySettingsControls, {
      accessLevel: "ask_for_approval", modelOverride: {}, interactionConfig: interactionDefaults("CODER"),
      onAccessLevelChange: jest.fn(), onModelOverrideChange: onChange,
    })));
  }
  async function openMenu() {
    await act(async () => container.querySelector<HTMLButtonElement>(".query-model-btn")!.click());
    // 模型列表在一级菜单直接展开，刷新入口打开后即可见，不需要再悬停子菜单。
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(button()).not.toBeNull();
  }

  it("refreshes on every click even with a warm route cache", async () => {
    await getModelOptions("coder");
    await renderAgent("coder");
    await openMenu();
    expect(mockRequest).toHaveBeenCalledTimes(1);
    for (const [index, key] of ["fresh-1", "fresh-2"].entries()) {
      mockRequest.mockResolvedValue(response(key));
      await act(async () => button().click());
      expect(mockRequest).toHaveBeenCalledTimes(index + 2);
      expect(mockRequest).toHaveBeenLastCalledWith("/api/model-options", { agentKey: "coder" });
      expect(document.body.textContent).toContain(key);
      expect(button().disabled).toBe(false);
    }
  });

  it("keeps the list on failure, shows loading, and permits retry", async () => {
    await renderAgent("~b2~zenmi");
    await openMenu();
    let reject!: (error: Error) => void;
    mockRequest.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
    await act(async () => button().click());
    expect(button().disabled).toBe(true);
    expect(button().getAttribute("aria-busy")).toBe("true");
    await act(async () => reject(new Error("unavailable")));
    expect(modelNames()).toEqual(["cached"]);
    expect(document.body.textContent).toContain("composer.query.model.refreshFailed");
    expect(button().disabled).toBe(false);
    mockRequest.mockResolvedValue(response("recovered"));
    await act(async () => button().click());
    expect(mockRequest).toHaveBeenCalledTimes(3);
    expect(mockRequest).toHaveBeenLastCalledWith("/api/model-options", { agentKey: "~b2~zenmi" });
    expect(document.body.textContent).toContain("recovered");
    expect(document.body.textContent).not.toContain("composer.query.model.refreshFailed");
  });

  it("drops A's list immediately and keeps it out on B loading, failure and retry", async () => {
    mockRequest.mockResolvedValueOnce(response("only-A"));
    await renderAgent("~a1~zenmi");
    await openMenu();
    expect(modelNames()).toEqual(["only-A"]);

    let fail!: (error: Error) => void;
    mockRequest.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
    await renderAgent("~b2~zenmi");
    expect(modelNames()).toEqual([]);
    await openMenu();
    expect(button().disabled).toBe(true);
    expect(modelNames()).toEqual([]);
    await act(async () => fail(new Error("offline")));
    expect(document.body.textContent).toContain("composer.query.model.loadFailed");
    expect(modelNames()).toEqual([]);
    expect(button().disabled).toBe(false);
    mockRequest.mockResolvedValueOnce(response("only-B"));
    await act(async () => button().click());
    expect(modelNames()).toEqual(["only-B"]);
    expect(mockRequest.mock.calls).toEqual(["~a1~zenmi", "~b2~zenmi", "~b2~zenmi"].map(agentKey =>
      ["/api/model-options", { agentKey }]));
  });

  it.each(["resolve", "reject"])("ignores a late %s from A's refresh after switching to B", async outcome => {
    await renderAgent("~a1~zenmi");
    await openMenu();
    let finish!: () => void;
    mockRequest.mockImplementationOnce(() => new Promise((resolve, reject) => {
      finish = () => outcome === "resolve" ? resolve(response("late-A")) : reject(new Error("offline"));
    }));
    await act(async () => button().click());
    mockRequest.mockResolvedValueOnce(response("only-B"));
    await renderAgent("~b2~zenmi");
    await openMenu();
    expect(modelNames()).toEqual(["only-B"]);
    await act(async () => finish());
    expect(modelNames()).toEqual(["only-B"]);
    expect(document.body.textContent).not.toContain("composer.query.model.refreshFailed");
  });

  it.each(["", "~b2~existing"])("only saves the device default in a new chat (chatId=%s)", async chatId => {
    mockChatId = chatId;
    const onChange = jest.fn();
    const agentKey = "~b2~zenmi";
    const config = { agentKey, modelKey: "chosen", reasoningEffort: "MEDIUM", serviceTier: null };
    const chatModelPayload = { chatId, model: { key: "chosen", reasoningEffort: "MEDIUM" } };
    mockRequest
      .mockResolvedValueOnce(response("chosen"))
      .mockResolvedValueOnce(chatId ? { code: 0, data: chatModelPayload } : { data: config });
    await renderAgent(agentKey, onChange);
    await openMenu();
    await act(async () => document.querySelector<HTMLElement>("[data-model-name]")!.click());
    expect(mockRequest).toHaveBeenNthCalledWith(1, "/api/model-options", { agentKey });
    if (chatId) {
      expect(mockRequest).toHaveBeenNthCalledWith(2, "/api/chat/model", chatModelPayload);
      expect(onChange).toHaveBeenCalledWith({ key: "chosen", reasoningEffort: "MEDIUM" });
    } else {
      expect(mockRequest).toHaveBeenNthCalledWith(2, "/api/agent/model-config", config);
      expect(onChange).not.toHaveBeenCalled();
    }
  });

  it.each(["REACT", "CODER"])("restores %s selection from detail despite stale options defaults", async mode => {
    worker.sourceId = "saved-agent";
    worker.raw = {mode, modelKey: "saved-model", reasoningEffort: "HIGH", serviceTier: "STANDARD"};
    mockRequest.mockResolvedValue({data: {models: [{key: "saved-model", name: "Saved Model"}], reasoningEfforts: [{key: "HIGH", label: "HIGH"}], defaultModelKey: "stale-model", defaultReasoningEffort: "MEDIUM"}});
    const onChange = jest.fn();
    await act(async () => root.render(React.createElement(QuerySettingsControls, {
      accessLevel: "ask_for_approval", modelOverride: {}, interactionConfig: interactionDefaults(mode),
      onAccessLevelChange: jest.fn(), onModelOverrideChange: onChange,
    })));
    expect(onChange).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Saved Model");
    expect(container.textContent).toContain("composer.query.reasoning.HIGH");
    expect(container.textContent).not.toContain("composer.query.reasoning.MEDIUM");
    await act(async () => container.querySelector<HTMLButtonElement>(".query-model-btn")!.click());
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    await act(async () => button().click());
    expect(onChange.mock.calls.every(([value]) => value.key === "saved-model" && value.reasoningEffort === "HIGH")).toBe(true);
    expect(container.textContent).toContain("composer.query.reasoning.HIGH");
  });

  it.each(["empty", "failed"])("does not display loading after a %s response", async (status) => {
    worker.sourceId = "example-agent";
    worker.raw = { mode: "REACT" };
    if (status === "empty") mockRequest.mockResolvedValue({data:{models:[],reasoningEfforts:[]}});
    else mockRequest.mockRejectedValue(new Error("unavailable"));
    await act(async () => root.render(React.createElement(QuerySettingsControls, {
      accessLevel:"ask_for_approval", modelOverride:{}, interactionConfig:interactionDefaults("REACT"),
      onAccessLevelChange:jest.fn(), onModelOverrideChange:jest.fn(),
    })));
    expect(container.textContent).not.toContain("composer.query.model.loading");
    expect(container.textContent).toContain(status === "empty" ? "composer.query.model.empty" : "composer.query.model.loadFailed");
    mockRequest.mockResolvedValue(response("recovered"));
    await openMenu();
    expect(mockRequest).toHaveBeenCalledTimes(status === "empty" ? 1 : 2);
    expect(modelNames()).toEqual(status === "empty" ? [] : ["recovered"]);
  });

});
