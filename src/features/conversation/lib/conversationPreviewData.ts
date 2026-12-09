import type { ChatDetailResponse } from "@/shared/data";
import type { ChatReplayProjection } from "./chatReplayProjection";
import { collectRunTerminals } from "@/features/timeline/lib/timelineDisplay";
import type { ConversationPreviewProps } from "../components/ConversationPreview";

/** Adapts live or loaded replay state at the application boundary. */
export function conversationPreviewDataFromReplay(
  chat: Pick<ChatDetailResponse, "chatId" | "activeRun"> | undefined,
  { state }: Pick<ChatReplayProjection, "state">,
): ConversationPreviewProps["data"] {
  const terminals = collectRunTerminals(state.events);
  return {
    chatId: String(chat?.chatId || state.chatId || ""),
    nodes: state.timelineOrder.flatMap((id) => {
      const node = state.timelineNodes.get(id);
      return node ? [node] : [];
    }),
    terminals,
    tasks: state.taskItemsById,
    hasActiveRun: chat
      ? Boolean(chat.activeRun?.runId)
      : Boolean(state.runId && !terminals.some((item) => item.runId === state.runId)),
  };
}
