/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { message } from "antd";
import { AIRunEventTypeEnum } from "@/shared/contracts/agentEvents";
import { createInitialState } from "@/app/state/state";
import { deriveChat } from "@/shared/data";
import { ApiError, createPlatformApiError } from "@/shared/data/api/http";
import { dispatchDerivedChatNavigation, useDeriveChatAction } from "./useDeriveChatAction";

let mockState = createInitialState();
const mockDispatch = jest.fn();
jest.mock("@/app/state/AppContext", () => ({
  useAppContext: () => ({
    state: mockState,
    stateRef: { get current() { return mockState; } },
    dispatch: mockDispatch,
  }),
}));
jest.mock("@/shared/data", () => ({ deriveChat: jest.fn() }));
jest.mock("@/shared/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock("antd", () => ({ message: { success: jest.fn(), error: jest.fn(), warning: jest.fn() } }));
const mockDeriveChat = deriveChat as jest.Mock;

function readAction() {
  let action!: ReturnType<typeof useDeriveChatAction>;
  function Probe() {
    action = useDeriveChatAction();
    return null;
  }
  renderToStaticMarkup(React.createElement(Probe));
  return action;
}

describe("derive chat conversation action", () => {
  let dispatchEvent: jest.SpyInstance;
  beforeEach(() => {
    jest.clearAllMocks();
    mockState = { ...createInitialState(), chatId: "chat_1" };
    mockState.chatAgentById.set("chat_1", "native");
    mockState.currentAgent = { key: "native", name: "Native", mode: "GENERAL", engine: "native" };
    mockDeriveChat.mockReset();
    mockDeriveChat.mockResolvedValue({ status: 200, code: 0, msg: "ok", data: { chatId: "chat_new" } });
    dispatchEvent = jest.spyOn(window, "dispatchEvent");
  });
  afterEach(() => dispatchEvent.mockRestore());

  function externalHistory() {
    mockDeriveChat.mockResolvedValue({ data: { chatId: "chat_new", sourceChatId: "chat_1", sourceRunId: "B" } });
    mockState.currentAgent = { key: "project", name: "Project", engine: "acp", meta: { engineId: "example" } };
    mockState.chats = [{ chatId: "chat_1", agentKey: "project", lastRunId: "C" }];
    mockState.events = ["A", "B", "C"].map(runId => ({ type: AIRunEventTypeEnum.Complete, runId }));
    mockState.engineFork = { chatId: "chat_1", engineId: "example", agentKey: "project", runIds: new Set(["B", "C"]), latestOnly: false };
  }

  it("derives a supported historical answer using only its public source Chat and Run", async () => {
    externalHistory();
    const action = readAction();
    expect(action.isDisabled("A")).toBe(true);
    await action.execute("A");
    expect(action.isDisabled("B")).toBe(false);
    await action.execute("B");
    expect(mockDeriveChat).toHaveBeenCalledTimes(1);
    expect(mockDeriveChat).toHaveBeenCalledWith({ sourceChatId: "chat_1", sourceRunId: "B" });
    expect(dispatchEvent).toHaveBeenLastCalledWith(expect.objectContaining({
      type: "agent:load-chat", detail: expect.objectContaining({ chatId: "chat_new" }),
    }));
  });

  it("only opens the latest turn for a latest-only session and never guesses a missing point", async () => {
    externalHistory();
    mockState.engineFork!.latestOnly = true;
    const action = readAction();
    expect(action.isDisabled("C")).toBe(false);
    await action.execute("B");
    expect(mockDeriveChat).not.toHaveBeenCalled();
    mockState.chats[0].lastRunId = "D";
    expect(readAction().isDisabled("C")).toBe(true);
  });

  it("rechecks the source when a Run starts or the user changes Chats before clicking", async () => {
    externalHistory();
    const previousAction = readAction();
    mockState = { ...mockState, currentChatActiveRun: { chatId: "chat_1", runId: "D" } };
    expect(readAction().isDisabled("B")).toBe(true);
    await previousAction.execute("B");
    mockState = { ...mockState, currentChatActiveRun: null, chatId: "chat_2" };
    await previousAction.execute("B");
    expect(mockDeriveChat).not.toHaveBeenCalled();
  });

  it("does not follow a delayed branch response after leaving the source Chat", async () => {
    externalHistory();
    const pending = readAction().execute("B");
    mockState = { ...mockState, chatId: "other" };
    await pending;
    expect(dispatchEvent).not.toHaveBeenCalled();
    expect(message.success).not.toHaveBeenCalled();
  });

  it.each([
    ["fork_point_unavailable", "timeline.run.deriveChatPointUnavailable"],
    ["capability_unsupported", "timeline.run.deriveChatUnsupported"],
    ["engine_busy", "acp.busy"],
  ])("explains %s without opening a partial Chat", async (code, key) => {
    externalHistory();
    mockDeriveChat.mockRejectedValue(new ApiError("failed", { code }));
    await readAction().execute("B");
    expect(message.error).toHaveBeenCalledWith(key);
    expect(dispatchEvent).not.toHaveBeenCalled();
  });

  it("explains HTTP failures with a numeric status and the code in msg", async () => {
    externalHistory();
    mockDeriveChat.mockRejectedValue(createPlatformApiError({ code: 409, msg: "engine_busy", data: {} }, { status: 409, code: 409 }));
    await readAction().execute("B");
    expect(message.error).toHaveBeenCalledWith("acp.busy");
    expect(dispatchEvent).not.toHaveBeenCalled();
  });

  it("does not fork another answer while an external derivation is in flight", async () => {
    externalHistory();
    const action = readAction();
    await Promise.all([action.execute("B"), action.execute("C")]);
    expect(mockDeriveChat).toHaveBeenCalledTimes(1);
    expect(mockDeriveChat).toHaveBeenCalledWith({ sourceChatId: "chat_1", sourceRunId: "B" });
  });

  it.each([{ hasActiveRun: true }, { hasPendingAwaiting: true }])("respects server busy flags %j before attaching", async busy => {
    externalHistory();
    Object.assign(mockState.chats[0], busy);
    const action = readAction();
    expect(action.isDisabled("B")).toBe(true);
    await action.execute("B");
    expect(mockDeriveChat).not.toHaveBeenCalled();
  });

  it("does not reuse a captured fork after the same Agent switches engines", async () => {
    externalHistory();
    const action = readAction();
    mockState = { ...mockState, currentAgent: { ...mockState.currentAgent!, meta: { engineId: "new/engine" } } };
    await action.execute("B");
    expect(mockDeriveChat).not.toHaveBeenCalled();
  });

  it("blocks mismatched owners, unprepared external sessions and BOT chats", async () => {
    mockState.chatAgentById.set("chat_1", "external");
    mockState.agents = [{ key: "external", name: "Stale", engine: "native" }];
    await readAction().execute("run_1");
    mockState.currentAgent = null;
    await readAction().execute("run_1");
    mockState.currentAgent = { key: "external", name: "Project", mode: "", engine: "acp" };
    const action = readAction();
    expect(action.isDisabled("run_1")).toBe(true);
    await action.execute("run_1");
    mockState.chatAgentById.set("chat_1", "bot_agent");
    mockState.currentAgent = { key: "bot_agent", name: "Bot", mode: "BOT", engine: "native" };
    const botAction = readAction();
    expect(botAction.isDisabled("run_1")).toBe(true);
    await botAction.execute("run_1");
    expect(mockDeriveChat).not.toHaveBeenCalled();
    mockState.chatAgentById.set("chat_1", "other");
    expect(readAction().isDisabled("run_1")).toBe(true);
    mockState.currentAgent = { key: "other", name: "Other", mode: "GENERAL" };
    expect(readAction().isDisabled("run_1")).toBe(false);
  });

  it("refreshes the directory then opens the created chat with owner fallback agentKey and composer focus", async () => {
    await readAction().execute("run_1");

    expect(mockDeriveChat).toHaveBeenCalledWith({ sourceChatId: "chat_1", sourceRunId: "run_1" });
    expect(dispatchEvent).toHaveBeenCalledTimes(2);
    expect(dispatchEvent).toHaveBeenNthCalledWith(1, expect.objectContaining({ type: "agent:refresh-chats" }));
    expect(dispatchEvent).toHaveBeenNthCalledWith(2, expect.objectContaining({
      type: "agent:load-chat",
      detail: { chatId: "chat_new", agentKey: "native", focusComposerOnComplete: true },
    }));
    expect(message.success).toHaveBeenCalledWith("timeline.run.deriveChatSuccess");
    expect(message.error).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it("sends derived chatName from state.chats and prefers response agentKey for navigation", async () => {
    mockState.chats = [{ chatId: "chat_1", agentKey: "native", chatName: "方案讨论" }];
    mockDeriveChat.mockResolvedValue({
      status: 200,
      code: 0,
      msg: "ok",
      data: { chatId: "chat_new", agentKey: "derived_agent", chatName: "方案讨论(2)" },
    });

    await readAction().execute("run_1");

    expect(mockDeriveChat).toHaveBeenCalledWith({
      sourceChatId: "chat_1",
      sourceRunId: "run_1",
      chatName: "方案讨论(2)",
    });
    expect(dispatchEvent).toHaveBeenNthCalledWith(2, expect.objectContaining({
      type: "agent:load-chat",
      detail: { chatId: "chat_new", agentKey: "derived_agent", focusComposerOnComplete: true },
    }));
  });

  it.each(["missing chat", "missing run"])(
    "blocks both availability and direct execution when %s",
    async (condition) => {
      let runId = "run_1";
      if (condition === "missing chat") mockState.chatId = " ";
      if (condition === "missing run") runId = " ";
      const action = readAction();

      expect(action.isDisabled(runId)).toBe(true);
      await action.execute(runId);

      expect(mockDeriveChat).not.toHaveBeenCalled();
      expect(dispatchEvent).not.toHaveBeenCalled();
      expect(message.success).not.toHaveBeenCalled();
      expect(message.error).not.toHaveBeenCalled();
    },
  );

  it("navigates and reports unavailable resources when a historical file changed", async () => {
    mockDeriveChat.mockResolvedValue({ data: { chatId: "chat_new", unavailableResources: ["overwritten.txt"] } });

    await readAction().execute("run_1");

    expect(dispatchEvent).toHaveBeenCalledTimes(2);
    expect(message.warning).toHaveBeenCalledWith("timeline.run.deriveChatResourcesUnavailable");
    expect(message.error).not.toHaveBeenCalled();
  });

  it.each([new Error("request failed"), "plain failure", "missing chatId"])(
    "reports %s without navigating or rejecting the UI action",
    async (error) => {
      if (error === "missing chatId") {
        mockDeriveChat.mockResolvedValue({ status: 200, code: 0, msg: "ok", data: { chatId: " " } });
      } else {
        mockDeriveChat.mockRejectedValue(error);
      }

      await expect(readAction().execute("run_1")).resolves.toBeUndefined();

      expect(dispatchEvent).not.toHaveBeenCalled();
      expect(message.success).not.toHaveBeenCalled();
      expect(message.error).toHaveBeenCalledWith("timeline.run.deriveChatFailed");
      expect(mockDispatch).toHaveBeenCalledWith({
        type: "APPEND_DEBUG",
        line: `[deriveChat error] ${error === "missing chatId" ? "derive response missing chatId" : error instanceof Error ? error.message : error}`,
      });
    },
  );

  it("ignores blank navigation targets and omits blank agentKey", () => {
    dispatchDerivedChatNavigation(" ");
    expect(dispatchEvent).not.toHaveBeenCalled();

    dispatchDerivedChatNavigation(" chat_2 ", "   ");
    expect(dispatchEvent).toHaveBeenNthCalledWith(2, expect.objectContaining({
      type: "agent:load-chat",
      detail: { chatId: "chat_2", focusComposerOnComplete: true },
    }));
  });
});
