import { useState, useRef, type Dispatch } from "react";
import { useAppContext } from "@/app/state/AppContext";
import { resolveStorageIdentity } from "@/shared/data/auth/storageIdentity";
import { useAppMessage } from "@/shared/ui/useAppMessage";
import type { Chat } from "../lib/chatState";
import type { AppAction } from "@/app/state/actions";
import {
  archiveChats,
  markChatUnread,
  deleteChat,
  downloadChatExport,
  downloadConversationHtmlExport,
  renameChat,
} from "@/shared/data";

interface RemoveResult {
  chatId: string;
  success: boolean;
  code?: string;
}

// 单条删除在 HTTP 与 WS 两条通道上分别用 message/status 和 type/code 表达运行中冲突。
function isActiveRunConflict(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    type?: unknown;
    code?: unknown;
    message?: unknown;
    platformError?: { code?: unknown; message?: unknown } | null;
  };
  const markers = [
    candidate.type,
    candidate.code,
    candidate.message,
    candidate.platformError?.code,
    candidate.platformError?.message,
  ];
  return markers.some(
    (marker) =>
      typeof marker === "string" &&
      ["active_run", "active run"].some((text) =>
        marker.toLowerCase().includes(text),
      ),
  );
}

export function useChatUnreadAction(t: (key: string) => string) {
  const { state, stateRef, dispatch } = useAppContext();
  const message = useAppMessage();
  const identity = resolveStorageIdentity(state.accessToken);
  const canMarkUnread = (chat?: Chat) => Boolean(
    chat?.read?.isRead && chat.lastRunId?.trim() && !state.pendingUnreadIds.includes(chat.chatId),
  );

  async function markUnread(chat?: Chat, botKey?: string) {
    if (!chat || !canMarkUnread(chat)) return;
    const { chatId } = chat;
    const current = stateRef.current;
    const sameAccount = () => identity === resolveStorageIdentity(stateRef.current.accessToken);
    const findTarget = () => {
      const { agents, chats } = stateRef.current;
      const primary = botKey ? agents.find(agent => agent.key === botKey)?.primaryChat : undefined;
      if (botKey && primary?.chatId !== chatId) return;
      return chats.find(row => row.chatId === chatId) ?? primary;
    };
    const latest = findTarget();
    if (!sameAccount() || current.pendingUnreadIds.includes(chatId) ||
        !latest?.read?.isRead || latest.lastRunId !== chat.lastRunId) return;
    dispatch({ type: "SET_CHAT_UNREAD_PENDING", chatId, pending: true });
    try {
      const { data } = await markChatUnread(chatId);
      if (!sameAccount()) return;
      if (data?.chatId !== chatId || data.read?.isRead !== false) throw new Error("Invalid unread response");
      if (!data.changed || stateRef.current.wsStatus !== "connected") {
        // A retry may have no push. Only clear the cursor observed before this request.
        const row = findTarget();
        if (row?.read?.isRead && row.read.readAt === latest.read.readAt &&
            row.lastRunId === latest.lastRunId && data.lastRunId === latest.lastRunId) {
          dispatch({
            type: "UPSERT_CHAT",
            chat: { chatId, lastRunId: data.lastRunId, read: { isRead: false, manualUnreadAt: latest.read.readAt ?? 0 } },
          });
        }
        window.dispatchEvent(new CustomEvent("agent:refresh-worker-data"));
      }
    } catch {
      if (sameAccount()) message.error(t("chatActions.markUnread.failed"));
    } finally {
      dispatch({ type: "SET_CHAT_UNREAD_PENDING", chatId, pending: false });
    }
  }
  return { canMarkUnread, markUnread };
}

// Confirmation dialogs and notifications belong to each entry point.
export function useChatOperations(
  activeChatId: string,
  dispatch: Dispatch<AppAction>,
  t: (key: string) => string,
) {
  const [pending, setPending] = useState(false);

  const busy = useRef(false);
  const run = async <T,>(label: string, operation: () => Promise<T>): Promise<T> => {
    if (busy.current) throw new Error("operation_pending");
    busy.current = true;
    setPending(true);
    try {
      return await operation();
    } catch (error) {
      dispatch({
        type: "APPEND_DEBUG",
        line: `[${label} error] ${(error as Error).message}`,
      });
      throw error;
    } finally {
      busy.current = false;
      setPending(false);
    }
  };

  const clearActiveChatIfNeeded = (chatId: string) => {
    if (String(activeChatId || "") !== chatId) return;
    dispatch({ type: "CLEAR_CHAT_TRANSITION" });
    dispatch({ type: "SET_CHAT_ID", chatId: "" });
    dispatch({ type: "SET_RUN_ID", runId: "" });
    dispatch({ type: "RESET_ACTIVE_CONVERSATION" });
    window.dispatchEvent(new CustomEvent("agent:reset-event-cache"));
  };

  const archive = (chatId: string, onArchived?: (chatId: string) => void) =>
    run("archive chat", async () => {
      const response = await archiveChats({ chatIds: [chatId] });
      const result = response.data?.results?.[0];
      if (!result?.success) {
        throw new Error(result?.error || t("chatActions.archive.failed"));
      }
      dispatch({ type: "CHAT_ARCHIVED", chatId });
      onArchived?.(chatId);
      clearActiveChatIfNeeded(chatId);
    });

  const remove = (chatId: string, onDeleted?: (chatId: string) => void) =>
    run("delete chat", async () => {
      await deleteChat({ chatId });
      dispatch({ type: "CHAT_DELETED", chatId });
      onDeleted?.(chatId);
      clearActiveChatIfNeeded(chatId);
    });

  const removeMany = (chatIds: string[], onDeleted?: (chatId: string) => void) =>
    run("delete chats", async () => {
      const outcomes = await Promise.allSettled(
        chatIds.map((chatId) => deleteChat({ chatId })),
      );
      return outcomes.map((outcome, index): RemoveResult => {
        const chatId = chatIds[index];
        if (outcome.status === "fulfilled") {
          dispatch({ type: "CHAT_DELETED", chatId });
          onDeleted?.(chatId);
          clearActiveChatIfNeeded(chatId);
          return { chatId, success: true };
        }
        return {
          chatId,
          success: false,
          code: isActiveRunConflict(outcome.reason) ? "active_run" : "failed",
        };
      });
    });

  const rename = (chatId: string, chatName: string) =>
    run("rename chat", async () => {
      const response = await renameChat({ chatId, chatName });
      dispatch({
        type: "CHAT_RENAMED",
        chatId,
        chatName: String(response.data?.chatName || "").trim() || chatName,
      });
    });

  const exportChat = (chatId: string, format: "markdown" | "html") =>
    run(`export chat ${format}`, async () => {
      if (format === "html") {
        return downloadConversationHtmlExport(chatId);
      } else {
        return downloadChatExport(chatId);
      }
    });

  return { pending, archive, remove, removeMany, rename, exportChat };
}
