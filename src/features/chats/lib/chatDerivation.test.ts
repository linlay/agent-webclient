import { deriveChat } from "@/shared/data";
import {
  buildDerivedChatName,
  deriveChatFromRun,
  isDeriveChatActionDisabled,
  MAX_DERIVED_CHAT_NAME_LENGTH,
} from "./chatDerivation";

jest.mock("@/shared/data", () => ({ deriveChat: jest.fn() }));
const mockDeriveChat = deriveChat as jest.Mock;

describe("chat derivation", () => {
  beforeEach(() => mockDeriveChat.mockReset());

  it("builds derived chat names with (2), increments existing (N), and omits blank titles", () => {
    expect(buildDerivedChatName("方案讨论")).toBe("方案讨论(2)");
    expect(buildDerivedChatName("  方案讨论  ")).toBe("方案讨论(2)");
    expect(buildDerivedChatName("方案讨论(2)")).toBe("方案讨论(3)");
    expect(buildDerivedChatName("方案讨论(9)")).toBe("方案讨论(10)");
    expect(buildDerivedChatName("版本(1)")).toBe("版本(1)(2)");
    expect(buildDerivedChatName("记录(02)")).toBe("记录(02)(2)");
    expect(buildDerivedChatName("")).toBeUndefined();
    expect(buildDerivedChatName("   ")).toBeUndefined();
    expect(buildDerivedChatName(undefined)).toBeUndefined();
  });

  it("truncates overly long titles while preserving the suffix and surrogate pairs", () => {
    const longTitle = "a".repeat(MAX_DERIVED_CHAT_NAME_LENGTH);
    const derived = buildDerivedChatName(longTitle)!;
    expect(derived).toBe(`${"a".repeat(MAX_DERIVED_CHAT_NAME_LENGTH - 3)}(2)`);
    expect(derived.length).toBe(MAX_DERIVED_CHAT_NAME_LENGTH);

    const emojiBoundary = `${"a".repeat(MAX_DERIVED_CHAT_NAME_LENGTH - 4)}🎉tail`;
    const emojiDerived = buildDerivedChatName(emojiBoundary)!;
    expect(emojiDerived.endsWith("(2)")).toBe(true);
    expect(emojiDerived.length).toBeLessThanOrEqual(MAX_DERIVED_CHAT_NAME_LENGTH);
    expect(/[\uD800-\uDFFF]/.test(emojiDerived.replace(/🎉/g, ""))).toBe(false);

    const numberedLong = `${"a".repeat(MAX_DERIVED_CHAT_NAME_LENGTH - 4)}(99)`;
    const incremented = buildDerivedChatName(numberedLong)!;
    expect(incremented.endsWith("(100)")).toBe(true);
    expect(incremented.length).toBeLessThanOrEqual(MAX_DERIVED_CHAT_NAME_LENGTH);
  });

  it("allows a run with both IDs", () => {
    expect(isDeriveChatActionDisabled({ chatId: "chat_1", runId: "run_1" })).toBe(false);
  });

  it.each([
    { chatId: "", runId: "run_1" },
    { chatId: "chat_1", runId: "" },
    { chatId: "  ", runId: "run_1" },
    { chatId: "chat_1", runId: "  " },
  ])("disables derivation for %j", (input) => {
    expect(isDeriveChatActionDisabled(input)).toBe(true);
  });

  it("sends normalized source IDs and returns the created chat ID", async () => {
    mockDeriveChat.mockResolvedValue({
      status: 200, code: 0, msg: "ok", data: { chatId: " chat_new " },
    });

    await expect(deriveChatFromRun(" chat_1 ", " run_1 ")).resolves.toEqual({ chatId: "chat_new", unavailableResources: [] });
    expect(mockDeriveChat).toHaveBeenCalledWith({ sourceChatId: "chat_1", sourceRunId: "run_1" });
  });

  it("forwards optional chatName and exposes response agentKey", async () => {
    mockDeriveChat.mockResolvedValue({
      status: 200,
      code: 0,
      msg: "ok",
      data: { chatId: " chat_new ", agentKey: " demo ", unavailableResources: ["file.txt"] },
    });

    await expect(
      deriveChatFromRun(" chat_1 ", " run_1 ", { chatName: " 方案讨论(2) " }),
    ).resolves.toEqual({
      chatId: "chat_new",
      agentKey: "demo",
      unavailableResources: ["file.txt"],
    });
    expect(mockDeriveChat).toHaveBeenCalledWith({
      sourceChatId: "chat_1",
      sourceRunId: "run_1",
      chatName: "方案讨论(2)",
    });
  });

  it("omits blank chatName options from the request", async () => {
    mockDeriveChat.mockResolvedValue({
      status: 200, code: 0, msg: "ok", data: { chatId: "chat_new" },
    });

    await deriveChatFromRun("chat_1", "run_1", { chatName: "   " });
    expect(mockDeriveChat).toHaveBeenCalledWith({ sourceChatId: "chat_1", sourceRunId: "run_1" });
  });

  it.each([undefined, { chatId: "" }, { chatId: "  " }])(
    "rejects a response without a usable chat ID: %j",
    async (data) => {
      mockDeriveChat.mockResolvedValue({ status: 200, code: 0, msg: "ok", data });
      await expect(deriveChatFromRun("chat_1", "run_1")).rejects.toThrow("derive response missing chatId");
    },
  );

  it("preserves request errors for the conversation action to handle", async () => {
    const error = new Error("request failed");
    mockDeriveChat.mockRejectedValue(error);
    await expect(deriveChatFromRun("chat_1", "run_1")).rejects.toBe(error);
  });
});
