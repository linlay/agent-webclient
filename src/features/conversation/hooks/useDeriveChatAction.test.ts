/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { message } from "antd";
import { createInitialState } from "@/app/state/state";
import { deriveChat } from "@/shared/data";
import { dispatchDerivedChatNavigation, useDeriveChatAction } from "./useDeriveChatAction";

let mockState = createInitialState();
const mockDispatch = jest.fn();
jest.mock("@/app/state/AppContext", () => ({
  useAppContext: () => ({
    state: mockState,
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

  it("requires the matching owner detail before deriving and never forks an external or BOT session", async () => {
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
