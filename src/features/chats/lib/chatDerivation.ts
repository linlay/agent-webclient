import { deriveChat } from "@/shared/data";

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
  verifySource = false,
): Promise<{ chatId: string; unavailableResources: string[] }> {
  const response = await deriveChat({
    sourceChatId: String(sourceChatId || "").trim(),
    sourceRunId: String(sourceRunId || "").trim(),
  });
  const derivedChatId = String(response.data?.chatId || "").trim();
  if (!derivedChatId) {
    throw new Error("derive response missing chatId");
  }
  if (verifySource && (derivedChatId === sourceChatId || response.data.sourceChatId !== sourceChatId ||
      response.data.sourceRunId !== sourceRunId)) {
    throw new Error("derive response does not match the selected answer");
  }
  return { chatId: derivedChatId, unavailableResources: response.data?.unavailableResources ?? [] };
}
