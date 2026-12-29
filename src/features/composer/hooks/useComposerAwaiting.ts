import { isAgentExecutionBlocked } from "@/features/agents/lib/agentAvailability";
import { useCallback } from "react";
import type { Dispatch } from "react";
import { App as AntdApp } from "antd";
import type { AppAction } from "@/app/state/AppContext";
import type { AIAwaitSubmitPayloadData } from "@/shared/contracts/agentEvents";
import { toWireAwaitingSubmit } from "@/features/tools/lib/protocol";
import type { AppState } from "@/app/state/AppContext";
import type { FormActiveAwaiting } from "@/features/tools/lib/toolsState";
import { ApiError } from "@/shared/data";
import type { RunTransport } from "@/features/transport/contracts/realtimeTransport";
import { useRunTransport } from "@/features/transport/hooks/useRealtimeTransport";
import { resolveRunAgentKey } from "@/features/runs/lib/runAgentIdentity";
import { resolveRunOwner } from "@/features/runs/lib/runOwner";
import { toRunOwner, type RunOwner } from "@/shared/data/runOwner";
import {
  getPlanningModeForPlanDecision,
  readPlanSubmitDecision,
} from "@/features/tools/lib/planDecision";
import {
  clearAwaitingSubmitId,
  rememberAwaitingSubmitId,
} from "@/features/tools/lib/awaitingSubmitTracker";
import { useI18n } from "@/shared/i18n";
import type { TranslateParams } from "@/shared/i18n";
import { createCompactId } from "@/shared/utils/compactId";
import { areConversationInteractionsBlocked } from "@/features/conversation/lib/chatTransition";

type FormActiveAwaitingPatch = Pick<
  FormActiveAwaiting,
  "loading" | "loadError" | "viewHtml"
>;

export type FormActiveAwaitingPatchPayload =
  Partial<FormActiveAwaitingPatch> & {
    pendingSubmitId?: string;
  };

interface UseComposerAwaitingInput {
  activeAwaiting: AppState["activeAwaiting"];
  dispatch: Dispatch<AppAction>;
  state: Pick<
    AppState,
    "currentRunAgentKey" | "runAgentById" | "chatId" | "chatAgentById" | "chats"
  > & Partial<Pick<AppState, "chatSurfaceBlocked" | "agentAvailability" | "workerSelectionKey">>;
  stateRef?: { current: AppState };
}

interface AwaitingSubmitMessageApi {
  info: (content: string) => unknown;
  warning: (content: string) => unknown;
}

type AwaitingSubmitTranslator = (key: string, params?: TranslateParams) => string;

interface SubmitComposerAwaitingInput {
  activeAwaiting: AppState["activeAwaiting"];
  clearActiveAwaiting: () => void;
  dispatch: Dispatch<AppAction>;
  message: AwaitingSubmitMessageApi;
  payload: AIAwaitSubmitPayloadData;
  state: UseComposerAwaitingInput["state"];
  t: AwaitingSubmitTranslator;
  createSubmitId?: () => string;
  submitAwaitingImpl: RunTransport["submitAwaiting"];
  isCurrent?: () => boolean;
}

type AwaitingTerminalSubmitCode =
	| "awaiting_expired"
	| "awaiting_interrupted"
	| "already_resolved"
	| "unknown_awaiting";

function readAwaitingTerminalSubmitCode(
	error: unknown,
): AwaitingTerminalSubmitCode | "" {
	const structuredCode = error instanceof ApiError
		? String(error.platformError?.code || "").trim()
		: "";
	if (
		structuredCode === "awaiting_expired"
		|| structuredCode === "awaiting_interrupted"
		|| structuredCode === "already_resolved"
		|| structuredCode === "unknown_awaiting"
	) {
		return structuredCode;
	}
	if (structuredCode) return "";
	if (
		error instanceof Error
		&& /unknown awaiting|unknown_awaiting|awaiting.*not found/i.test(error.message)
	) {
		return "unknown_awaiting";
	}
	if (error instanceof Error && /awaiting.*expired/i.test(error.message)) {
		return "awaiting_expired";
	}
	return "";
}

function refreshAwaitingChat(chatId: string): void {
	const normalizedChatId = String(chatId || "").trim();
	if (
		!normalizedChatId
		|| typeof window === "undefined"
		|| typeof window.dispatchEvent !== "function"
		|| typeof CustomEvent !== "function"
	) {
		return;
	}
	window.dispatchEvent(new CustomEvent("agent:load-chat", {
		detail: { chatId: normalizedChatId },
	}));
}

export function resolveAwaitingSubmitAgentKey(input: {
  activeAwaiting: AppState["activeAwaiting"];
  state: UseComposerAwaitingInput["state"];
  runId: string;
}): string {
  return resolveRunAgentKey({
    runId: input.runId,
    routingAgentKey: input.activeAwaiting?.agentKey,
    currentRunAgentKey: input.state.currentRunAgentKey,
    runAgentById: input.state.runAgentById,
    chatId: input.state.chatId,
    chatAgentById: input.state.chatAgentById,
    chats: input.state.chats,
  });
}

export function resolveAwaitingSubmitOwner(input: {
  activeAwaiting: AppState["activeAwaiting"];
  state: UseComposerAwaitingInput["state"];
  runId: string;
}): RunOwner | null {
  const agentKey = resolveAwaitingSubmitAgentKey(input);
  return resolveRunOwner({
    chatId: input.state.chatId,
    chats: input.state.chats,
    currentRunOwner: input.activeAwaiting?.owner,
    fallbackOwner: toRunOwner({ agentKey }),
  });
}

export function buildPlanDecisionPlanningModeAction(input: {
  activeAwaiting: AppState["activeAwaiting"];
  chatId: string;
  params: unknown;
}): AppAction | null {
  if (input.activeAwaiting?.mode !== "plan") {
    return null;
  }
  const decision = readPlanSubmitDecision(input.params);
  const chatId = String(input.chatId || "").trim();
  if (!decision || !chatId) {
    return null;
  }
  return {
    type: "SET_PLANNING_MODE",
    chatId,
    enabled: getPlanningModeForPlanDecision(decision),
    persist: true,
  };
}

// Persisted submit IDs correlate replies across reloads. Only lock while a request is in flight.
const submittingAwaitings = new Set<string>();

export async function submitComposerAwaiting(
  input: SubmitComposerAwaitingInput,
) {
  const {
    activeAwaiting,
    clearActiveAwaiting,
    dispatch,
    message,
    payload,
    state,
    t,
  } = input;
  if (!activeAwaiting || state.chatSurfaceBlocked || isAgentExecutionBlocked(state) || input.isCurrent?.() === false) return;
  if (activeAwaiting.resolutionReason || activeAwaiting.awaitingId !== payload.awaitingId ||
    activeAwaiting.runId !== payload.runId) return;
  if (activeAwaiting.mode === "approval") {
    // Each decision belongs to a specific tool, independently of the dialog ID.
    const outstanding = new Set(activeAwaiting.approvals.map(item => item.id));
    if (payload.params.some(item => !item.id || !outstanding.delete(item.id))) return;
  }
  const key = `${state.chatId}#${activeAwaiting.key}`;
  if (submittingAwaitings.has(key)) return;
  submittingAwaitings.add(key);
  let trackedRunId = "";
  let trackedAwaitingId = "";
  try {
    const owner = resolveAwaitingSubmitOwner({
      activeAwaiting,
      state,
      runId: payload.runId,
    });
    if (!owner) {
      const error = new Error("run owner is required for awaiting submit");
      dispatch({
        type: "APPEND_DEBUG",
        line: `[awaiting] submit skipped: missing owner (awaitingId=${payload.awaitingId}, runId=${payload.runId})`,
      });
      return error;
    }
    const submitId = input.createSubmitId?.() ?? createCompactId("submit");
    trackedRunId = payload.runId;
    trackedAwaitingId = payload.awaitingId;
    rememberAwaitingSubmitId(trackedRunId, trackedAwaitingId, submitId);
    dispatch({
      type: "PATCH_ACTIVE_AWAITING",
      patch: {
        pendingSubmitId: submitId,
      },
    });
    const response = await input.submitAwaitingImpl({
      chatId: state.chatId,
      runId: payload.runId,
      owner,
      awaitingId: payload.awaitingId,
      submitId,
      ...toWireAwaitingSubmit(activeAwaiting.mode, payload.params),
    });
    const responseData = response.data as Record<string, unknown> | null;
    if (activeAwaiting.mode === "approval" && (
      typeof responseData?.accepted !== "boolean" ||
      (responseData.chatId != null && responseData.chatId !== state.chatId) ||
      (responseData.runId != null && responseData.runId !== payload.runId) ||
      (responseData.awaitingId != null && responseData.awaitingId !== payload.awaitingId) ||
      (responseData.submitId != null && responseData.submitId !== submitId)
    )) throw new Error(t("composer.awaiting.unconfirmed"));
    const accepted = Boolean(responseData?.accepted ?? true);
    const status = String(responseData?.status || "");
    const detail = String(
      responseData?.detail || (accepted ? "accepted" : "unmatched"),
    );

    if (!accepted) {
      if (status === "already_resolved") {
        clearAwaitingSubmitId(trackedRunId, trackedAwaitingId);
        if (input.isCurrent?.() === false) return;
        void message.info(t("composer.awaiting.alreadyResolved"));
        clearActiveAwaiting();
        dispatch({
          type: "SET_AWAITING_RUNTIME",
          activeAwaiting: null,
          pendingAwaitings: [],
        });
        dispatch({ type: "SET_STREAMING", streaming: false });
        dispatch({ type: "SET_ABORT_CONTROLLER", controller: null });
        refreshAwaitingChat(state.chatId);
        return response;
      }
      throw new Error(
        t("composer.awaiting.unmatched", {
          detail,
        }),
      );
    }

    if (input.isCurrent?.() === false) return;
    const planningModeAction = buildPlanDecisionPlanningModeAction({
      activeAwaiting,
      chatId: state.chatId,
      params: payload.params,
    });
    if (planningModeAction) {
      dispatch(planningModeAction);
    }

    clearActiveAwaiting();
    dispatch({
      type: "APPEND_DEBUG",
      line: `[awaiting] submitted awaitingId=${activeAwaiting.awaitingId}, runId=${activeAwaiting.runId}, detail=${detail}`,
    });
    return response;
  } catch (error) {
    if (trackedRunId && trackedAwaitingId) {
      clearAwaitingSubmitId(trackedRunId, trackedAwaitingId);
    }
    if (input.isCurrent?.() === false) return;
    const terminalCode = readAwaitingTerminalSubmitCode(error);
    if (terminalCode) {
      if (terminalCode === "already_resolved") {
        void message.info(t("composer.awaiting.alreadyResolved"));
      } else if (terminalCode === "awaiting_interrupted") {
        void message.warning(t("composer.awaiting.interrupted"));
      } else if (terminalCode === "unknown_awaiting") {
        void message.warning(t("composer.awaiting.unknown"));
      } else {
        void message.warning(t("composer.awaiting.expired"));
      }
      clearActiveAwaiting();
      dispatch({
        type: "SET_AWAITING_RUNTIME",
        activeAwaiting: null,
        pendingAwaitings: [],
      });
      dispatch({ type: "SET_STREAMING", streaming: false });
      dispatch({ type: "SET_ABORT_CONTROLLER", controller: null });
      refreshAwaitingChat(state.chatId);
      return;
    }
    return error;
  } finally {
    submittingAwaitings.delete(key);
  }
}

export function useComposerAwaiting(input: UseComposerAwaitingInput) {
  const { activeAwaiting, dispatch, state } = input;
  const { t } = useI18n();
  const runs = useRunTransport();
  const { message } = AntdApp.useApp();
  const isAwaitingActive = !!activeAwaiting;

  const resetEventCache = useCallback(() => {
    window.dispatchEvent(new CustomEvent("agent:reset-event-cache"));
  }, []);

  const clearActiveAwaiting = useCallback(() => {
    dispatch({ type: "CLEAR_ACTIVE_AWAITING" });
    resetEventCache();
  }, [dispatch, resetEventCache]);

  const handleAwaitingSubmit = useCallback(
    async (payload: AIAwaitSubmitPayloadData) => {
      if (input.stateRef?.current && (isAgentExecutionBlocked(input.stateRef.current) ||
        input.stateRef.current.activeAwaiting?.resolutionReason)) return;
      const isCurrent = () => {
        const latest = input.stateRef?.current;
        return !latest || (!areConversationInteractionsBlocked(latest) &&
          latest.chatId === state.chatId && latest.activeAwaiting?.awaitingId === activeAwaiting?.awaitingId &&
          latest.activeAwaiting?.runId === activeAwaiting?.runId);
      };
      return submitComposerAwaiting({
        activeAwaiting,
        clearActiveAwaiting,
        dispatch,
        message,
        payload,
        state,
        submitAwaitingImpl: runs.submitAwaiting,
        isCurrent,
        t,
      });
    },
    [
      activeAwaiting,
      clearActiveAwaiting,
      dispatch,
      message,
      runs,
      state.chatAgentById,
      state.chatId,
      state.chats,
      state.currentRunAgentKey,
      state.chatSurfaceBlocked,
      input.stateRef,
      state.runAgentById,
      t,
    ],
  );

  const handlePatchActiveAwaiting = useCallback(
    (patch: FormActiveAwaitingPatchPayload) => {
      dispatch({ type: "PATCH_ACTIVE_AWAITING", patch });
    },
    [dispatch],
  );

  return {
    clearActiveAwaiting,
    handleAwaitingSubmit,
    handlePatchActiveAwaiting,
    isAwaitingActive,
  };
}
