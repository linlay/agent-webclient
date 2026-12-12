import {
  applyRuntimeAccessLevelChange,
} from "@/features/composer/hooks/useRuntimeAccessLevel";
import { enUSMessages } from "@/shared/i18n/locales/en-US";
import { getChat, type QueryAccessLevel } from "@/shared/data";

jest.mock("@/shared/data", () => ({ ...jest.requireActual("@/shared/data"), getChat: jest.fn() }));

describe("applyRuntimeAccessLevelChange", () => {
  const t = (key: string, params: Record<string, unknown> = {}) =>
    String(enUSMessages[key] || key).replace(/\{([^}]+)\}/g, (_, name) =>
      String(params[name] ?? ""),
    );

  it("keeps the preference and warns when the active run rejects the access level", async () => {
    const setAccessLevel = jest.fn();
    const messageApi = {
      warning: jest.fn(),
      error: jest.fn(),
    };
    const updateAccessLevel = jest.fn().mockResolvedValue({
      data: {
        accepted: false,
        status: "rejected",
        runId: "run_1",
        previousAccessLevel: "default",
        accessLevel: "full_access",
        version: 2,
        detail: "not supported by this run",
      },
    });

    await applyRuntimeAccessLevelChange({
      previousAccessLevel: "default",
      nextAccessLevel: "full_access",
      chatId: "chat_1",
      onConfirmed: jest.fn(),
      activeRunId: "run_1",
      activeRunOwner: { kind: "agent", agentKey: "agent_a" },
      isRunActive: true,
      setAccessLevel,
      messageApi,
      t,
      requestIdFactory: () => "access_1",
      updateAccessLevel,
    });

    expect(setAccessLevel).not.toHaveBeenCalled();
    expect(updateAccessLevel).toHaveBeenCalledWith({
      requestId: "access_1",
      chatId: "chat_1",
      runId: "run_1",
      owner: { kind: "agent", agentKey: "agent_a" },
      accessLevel: "full_access",
      reason: "user toggled permission",
    });
    expect(messageApi.warning).toHaveBeenCalledWith(
      "The current run did not accept the access change (not supported by this run).",
    );
    expect(messageApi.error).not.toHaveBeenCalled();
  });

  it("keeps the preference and shows an English error when the request fails", async () => {
    const setAccessLevel = jest.fn();
    const messageApi = {
      warning: jest.fn(),
      error: jest.fn(),
    };

    await applyRuntimeAccessLevelChange({
      previousAccessLevel: "auto_approve",
      nextAccessLevel: "full_access",
      chatId: "chat_1",
      onConfirmed: jest.fn(),
      activeRunId: "run_1",
      activeRunOwner: { kind: "agent", agentKey: "agent_a" },
      isRunActive: true,
      setAccessLevel,
      messageApi,
      t,
      requestIdFactory: () => "access_1",
      updateAccessLevel: jest.fn().mockRejectedValue(new Error("network down")),
    });

    expect(setAccessLevel).not.toHaveBeenCalled();
    expect(messageApi.error).toHaveBeenCalledWith(
      "Access level update failed: network down",
    );
  });

  it("confirms a lost reply from the matching active Run without resending", async () => {
    const updateAccessLevel = jest.fn().mockRejectedValue(new Error("reply lost"));
    const onConfirmed = jest.fn();
    const setAccessLevel = jest.fn();
    const messageApi = { error: jest.fn(), warning: jest.fn() };
    jest.mocked(getChat).mockResolvedValueOnce({
      status: 200, code: 0, msg: "success", data: { chatId: "chat_1", activeRun: {
        runId: "run_1", accessLevel: "auto_approve", accessLevelVersion: 3,
      } },
    });
    const confirmed = await applyRuntimeAccessLevelChange({
      previousAccessLevel: "ask_for_approval", nextAccessLevel: "auto_approve", chatId: "chat_1",
      activeRunId: "run_1", activeRunOwner: { kind: "agent", agentKey: "agent_a" }, isRunActive: true,
      setAccessLevel, onConfirmed, updateAccessLevel, messageApi, t,
    });
    expect(confirmed).toBe(true);
    expect(onConfirmed).toHaveBeenCalledWith({ runId: "run_1", accessLevel: "auto_approve", version: 3 }, true);
    expect(updateAccessLevel).toHaveBeenCalledTimes(1);
    expect(setAccessLevel).not.toHaveBeenCalled();
    expect(messageApi.error).not.toHaveBeenCalled();
  });

  it("reconciles an uncommitted lost reply without marking it committed", async () => {
    const updateAccessLevel = jest.fn().mockRejectedValue(new Error("reply lost"));
    const onConfirmed = jest.fn();
    const setAccessLevel = jest.fn();
    const messageApi = { error: jest.fn(), warning: jest.fn() };
    jest.mocked(getChat).mockResolvedValueOnce({
      status: 200, code: 0, msg: "success", data: { chatId: "chat_1", activeRun: {
        runId: "run_1", accessLevel: "ask_for_approval", accessLevelVersion: 1,
      } },
    });
    const confirmed = await applyRuntimeAccessLevelChange({
      previousAccessLevel: "ask_for_approval", nextAccessLevel: "full_access", chatId: "chat_1",
      activeRunId: "run_1", activeRunOwner: { kind: "agent", agentKey: "agent_a" }, isRunActive: true,
      setAccessLevel, onConfirmed, updateAccessLevel, messageApi, t,
    });
    expect(confirmed).toBe(false);
    expect(onConfirmed).toHaveBeenCalledWith({ runId: "run_1", accessLevel: "ask_for_approval", version: 1 }, false);
    expect(messageApi.error).toHaveBeenCalledWith("Access level update failed: reply lost");
  });

  it("commits an accepted runtime access change via onConfirmed", async () => {
    const onConfirmed = jest.fn();
    const setAccessLevel = jest.fn();
    const confirmed = await applyRuntimeAccessLevelChange({
      previousAccessLevel: "ask_for_approval", nextAccessLevel: "auto_approve", chatId: "chat_1",
      activeRunId: "run_1", activeRunOwner: { kind: "agent", agentKey: "agent_a" }, isRunActive: true,
      setAccessLevel, onConfirmed,
      updateAccessLevel: jest.fn().mockResolvedValue({
        code: 0, data: { accepted: true, runId: "run_1", accessLevel: "auto_approve", version: 2 },
      }),
      messageApi: { warning: jest.fn(), error: jest.fn() }, t,
    });
    expect(confirmed).toBe(true);
    expect(onConfirmed).toHaveBeenCalledWith({ runId: "run_1", accessLevel: "auto_approve", version: 2 }, true);
    expect(setAccessLevel).not.toHaveBeenCalled();
  });

  it("only updates local state before a run starts", async () => {
    const setAccessLevel = jest.fn();
    const updateAccessLevel = jest.fn();
    const nextAccessLevel: QueryAccessLevel = "auto_approve";

    await applyRuntimeAccessLevelChange({
      previousAccessLevel: "default",
      nextAccessLevel,
      chatId: "chat_1",
      onConfirmed: jest.fn(),
      activeRunId: "",
      activeRunOwner: null,
      isRunActive: false,
      setAccessLevel,
      messageApi: {
        warning: jest.fn(),
        error: jest.fn(),
      },
      t,
      updateAccessLevel,
    });

    expect(setAccessLevel).toHaveBeenCalledWith(nextAccessLevel);
    expect(updateAccessLevel).not.toHaveBeenCalled();
  });

  it("only updates local state when the current run identity is stale", async () => {
    const setAccessLevel = jest.fn();
    const updateAccessLevel = jest.fn();
    const messageApi = {
      warning: jest.fn(),
      error: jest.fn(),
    };

    await applyRuntimeAccessLevelChange({
      previousAccessLevel: "default",
      nextAccessLevel: "full_access",
      chatId: "chat_1",
      onConfirmed: jest.fn(),
      activeRunId: "run_stale",
      activeRunOwner: { kind: "agent", agentKey: "agent_a" },
      isRunActive: false,
      setAccessLevel,
      messageApi,
      t,
      updateAccessLevel,
    });

    expect(setAccessLevel).toHaveBeenCalledWith("full_access");
    expect(updateAccessLevel).not.toHaveBeenCalled();
    expect(messageApi.warning).not.toHaveBeenCalled();
    expect(messageApi.error).not.toHaveBeenCalled();
  });
});
