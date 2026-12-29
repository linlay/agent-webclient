import { useCallback, useMemo, useRef } from "react";
import { areConversationInteractionsBlocked } from "../lib/chatTransition";
import { resolveMainChatRuntime } from "@/features/runs/lib/runRuntimeState";
import { confirmedIdleRunId } from "../lib/conversationPayload";
import { isChatActiveRun } from "@/features/chats/lib/chatRunState";
import { useAppContext } from "@/app/state/AppContext";
import {
  deriveChatFromRun,
  isDeriveChatActionDisabled,
} from "@/features/chats/lib/chatDerivation";
import { ApiError } from "@/shared/data/api/http";
import { useI18n } from "@/shared/i18n";
import { useAppMessage } from "@/shared/ui/useAppMessage";

function deriveFailureKey(error: unknown) {
  if (error instanceof ApiError) {
    const code = error.platformError?.code || (typeof error.code === "string" ? error.code : error.platformError?.message);
    switch (code) {
      case "capability_unsupported": return "timeline.run.deriveChatUnsupported";
      case "fork_point_unavailable": return "timeline.run.deriveChatPointUnavailable";
      case "engine_busy": return "acp.busy";
    }
  }
  return "timeline.run.deriveChatFailed";
}

export function dispatchDerivedChatNavigation(chatId: string): void {
  const normalizedChatId = String(chatId || "").trim();
  if (
    !normalizedChatId ||
    typeof window === "undefined" ||
    typeof window.dispatchEvent !== "function"
  ) {
    return;
  }

  window.dispatchEvent(new CustomEvent("agent:refresh-chats"));
  window.dispatchEvent(
    new CustomEvent("agent:load-chat", {
      detail: {
        chatId: normalizedChatId,
        focusComposerOnComplete: true,
      },
    }),
  );
}

export function useDeriveChatAction() {
  const { state, stateRef, dispatch, activeQuerySessionRequestIdRef, querySessionsRef } = useAppContext();
  const { chatId, chatLoadSeq } = state;
  const forkingChat = useRef("");
  // The directory advertises a ceiling. Only a prepared Chat can confirm its fork points.
  const chat = state.chats.find(item => item.chatId === chatId);
  const ownerKey = chat?.agentKey || chat?.firstAgentKey || state.chatAgentById.get(chatId);
  const { currentAgent, engineFork } = state;
  const matchingOwner = ownerKey && currentAgent?.key === ownerKey;
  const fork = currentAgent?.engine === "acp" && engineFork?.chatId === chatId && engineFork.agentKey === ownerKey &&
    engineFork.engineId === currentAgent.meta?.engineId && !isChatActiveRun(chat) && !chat?.hasPendingAwaiting
    ? engineFork : null;
  const lastRunId = fork?.latestOnly ? confirmedIdleRunId(chatId, chat ?? {}, state.events) : "";
  const { t } = useI18n();
  const message = useAppMessage();

  const sourceChanged = useCallback(() => {
    const latest = stateRef.current;
    return latest.chatId !== chatId || latest.chatLoadSeq !== chatLoadSeq ||
      latest.currentAgent?.key !== ownerKey || latest.currentAgent?.engine !== currentAgent?.engine ||
      latest.currentAgent?.meta?.engineId !== currentAgent?.meta?.engineId || areConversationInteractionsBlocked(latest);
  }, [stateRef, chatId, chatLoadSeq, ownerKey, currentAgent]);

  const isDisabled = useCallback(
    (runId: string) => {
      if (!matchingOwner || sourceChanged() || isDeriveChatActionDisabled({ chatId, runId })) return true;
      if (currentAgent?.engine !== "acp") return false;
      const latest = stateRef.current;
      return forkingChat.current === chatId || !fork?.runIds.has(runId) || latest.engineFork !== fork || (fork.latestOnly && runId !== lastRunId) ||
        !!latest.activeAwaiting || resolveMainChatRuntime(latest, activeQuerySessionRequestIdRef, querySessionsRef).running;
    },
    [chatId, matchingOwner, currentAgent, fork, lastRunId, sourceChanged, stateRef, activeQuerySessionRequestIdRef, querySessionsRef],
  );

  const execute = useCallback(
    async (runId: string) => {
      if (isDisabled(runId)) return;
      if (fork) forkingChat.current = chatId;
      try {
        const derived = await deriveChatFromRun(chatId, runId, !!fork);
        if (sourceChanged()) return;
        dispatchDerivedChatNavigation(derived.chatId);
        if (derived.unavailableResources.length > 0) {
          message.warning(t("timeline.run.deriveChatResourcesUnavailable", {
            count: derived.unavailableResources.length,
          }));
        } else {
          message.success(t("timeline.run.deriveChatSuccess"));
        }
      } catch (error) {
        if (sourceChanged()) return;
        const errorMessage = (error as Error)?.message || String(error);
        message.error(t(deriveFailureKey(error)));
        dispatch({
          type: "APPEND_DEBUG",
          line: `[deriveChat error] ${errorMessage}`,
        });
      } finally {
        if (forkingChat.current === chatId) forkingChat.current = "";
      }
    },
    [dispatch, isDisabled, message, chatId, sourceChanged, fork, t],
  );

  return useMemo(() => ({ isDisabled, execute }), [isDisabled, execute]);
}
