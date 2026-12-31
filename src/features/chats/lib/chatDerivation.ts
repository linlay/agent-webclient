import { deriveChat } from "@/shared/data";

export const MAX_DERIVED_CHAT_NAME_LENGTH = 120;

const DERIVED_CHAT_SUFFIX_PATTERN = /^(.*)\(([1-9]\d*)\)$/;

export function buildDerivedChatName(sourceChatName?: unknown): string | undefined {
  const trimmed = String(sourceChatName || "").trim();
  if (!trimmed) {
    return undefined;
  }

  let base = trimmed;
  let nextIndex = 2;
  const match = DERIVED_CHAT_SUFFIX_PATTERN.exec(trimmed);
  if (match) {
    const currentIndex = Number(match[2]);
    if (
      Number.isSafeInteger(currentIndex) &&
      currentIndex >= 2 &&
      Number.isSafeInteger(currentIndex + 1)
    ) {
      base = match[1];
      nextIndex = currentIndex + 1;
    }
  }

  const suffix = `(${nextIndex})`;
  if (base.length + suffix.length <= MAX_DERIVED_CHAT_NAME_LENGTH) {
    return `${base}${suffix}`;
  }

  const chars = Array.from(base);
  while (
    chars.length > 0 &&
    chars.join("").length + suffix.length > MAX_DERIVED_CHAT_NAME_LENGTH
  ) {
    chars.pop();
  }
  return `${chars.join("").trimEnd()}${suffix}`;
}

export function isDeriveChatActionDisabled(input: {
  chatId?: unknown;
  runId?: unknown;
}): boolean {
  return (
    !String(input.chatId || "").trim() ||
    !String(input.runId || "").trim()
  );
}

export async function deriveChatFromRun(
  sourceChatId: string,
  sourceRunId: string,
  options?: { chatName?: string; verifySource?: boolean },
): Promise<{ chatId: string; agentKey?: string; unavailableResources: string[] }> {
  const chatName = String(options?.chatName || "").trim();
  const response = await deriveChat({
    sourceChatId: String(sourceChatId || "").trim(),
    sourceRunId: String(sourceRunId || "").trim(),
    ...(chatName ? { chatName } : {}),
  });
  const derivedChatId = String(response.data?.chatId || "").trim();
  if (!derivedChatId) {
    throw new Error("derive response missing chatId");
  }
  if (options?.verifySource && (derivedChatId === sourceChatId || response.data.sourceChatId !== sourceChatId ||
      response.data.sourceRunId !== sourceRunId)) {
    throw new Error("derive response does not match the selected answer");
  }
  const derivedAgentKey = String(response.data?.agentKey || "").trim();
  return {
    chatId: derivedChatId,
    ...(derivedAgentKey ? { agentKey: derivedAgentKey } : {}),
    unavailableResources: response.data?.unavailableResources ?? [],
  };
}
