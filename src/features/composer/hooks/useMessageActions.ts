import { usesMailboxSend } from "@/features/composer/lib/messageEntry";
import { ApiError } from "@/shared/data/api/http";
import { sendUserMessage } from "@/shared/data/api/routedClient";
import { acceptUserOutbox, isUndeliveredMailStatus, putUserOutbox, updateUserOutbox } from "@/features/mailbox/lib/userOutbox";
import type { SendUserMessageRequest } from "@/shared/data/api/dto/mailbox";
import { hasUrlReference, referenceIds, queryReferences } from "@/shared/contracts/references";
import { loadKBaseOptions, unavailableKbaseIds } from "@/features/kbases/lib/kbaseOptions";
import { MAX_KBASE_REFERENCES } from "@/features/kbases/lib/kbaseSelection";
import { t } from "@/shared/i18n";
import { rejectAgentCheck } from "@/features/agents/lib/agentRefresh";
import { requestSkillsRefresh } from "@/features/skills/lib/skillRefresh";
import { getDataSessionRevision } from "@/shared/data/auth/dataSession";
import { resolveComposerAccessScope, toConcreteAccessLevel } from "@/features/composer/lib/composerAccessLevel";
import { isAgentExecutionBlocked } from "@/features/agents/lib/agentAvailability";
import { canContinueChat, hasQueryHistory, hasSendableQuery } from "@/features/composer/lib/sendEligibility";
import { applyPendingSteerContinuation } from "@/features/composer/lib/pendingSteerContinuation";
import { resolveSidebarChatRuntime } from "@/features/runs/lib/runRuntimeState";
import { useCallback, useEffect } from "react";
import { useAppContext } from "@/app/state/AppContext";
import type { AppAction } from "@/app/state/AppContext";
import type { TimelineAttachment } from "@/features/timeline/lib/timelineState";
import { AIRunEventTypeEnum } from "@/shared/contracts/agentEvents";
import type { AgentEventSink } from "@/features/events/lib/eventSink";
import {
  createRequestId,
  getAgent,
  type QueryAccessLevel,
  type QueryModelOverride,
  setAccessToken,
} from "@/shared/data";
import { normalizeQueryReasoningEffort } from "@/shared/data/api/reasoningEffort";
import { parseLeadingAgentMention } from "@/features/composer/lib/mentionParser";
import { resolveMentionCandidatesFromState } from "@/features/composer/lib/mentionCandidates";
import { useRunTransport } from "@/features/transport/hooks/useRealtimeTransport";
import {
  dispatchDetachRunEvent,
  type DetachRunEventDetail,
} from "@/features/runs/lib/runControlEvents";
import { normalizeTimelineAttachments } from "@/features/events/lib/timelineAttachments";
import { upsertLiveChatSummary as buildLiveChatSummary } from "@/features/chats/lib/chatSummaryLive";
import { formatPlatformErrorForDisplay } from "@/shared/data/errors/platformError";
import {
  createLiveQuerySession,
  snapshotConversationState,
  markSessionSnapshotApplied,
  type LiveQuerySession,
} from "@/features/conversation/lib/conversationSession";
import { readRunAccessLevelEvent } from "@/features/runs/lib/accessLevel";
import { readRunAgentKeyFromEvent } from "@/features/runs/lib/runAgentIdentity";
import {
  resolvePreferredRunOwner,
  resolveRunOwner,
} from "@/features/runs/lib/runOwner";
import { toRunOwner } from "@/shared/data/runOwner";
import type { AgentEvent } from "@/shared/contracts/agentEvents";
import type { AppState } from "@/app/state/AppContext";
import {
  readRequestQueryText,
  readSteerConfirmation,
} from "@/features/events/lib/eventFields";
import { toText } from "@/shared/utils/eventUtils";
import { areConversationInteractionsBlocked } from "@/features/conversation/lib/chatTransition";
import { notifySelectedTextReferencesAccepted } from "@/features/selection/lib/selectedTextReference";

interface SendMessageEventDetail {
  submissionRequestId?: string;
  literalDraft?: boolean;
  planningMode?: boolean;
  message?: unknown;
  references?: unknown;
  attachments?: unknown;
  chatId?: unknown;
  agentKey?: unknown;
  background?: unknown;

  params?: unknown;
  accessLevel?: unknown;
  model?: unknown;
  editingMode?: unknown;
  skillReferenceAgentKey?: unknown;
}

// Upload can allocate a Chat before its first query. Capture the route's nonce
// separately from that Chat ID so acceptance still promotes the original page.
function readPendingAgentChatRoute(): string {
  if (typeof window === "undefined" || !window.location) return "";
  const { pathname, search } = window.location;
  const params = new URLSearchParams(search);
  const nonces = params.getAll("newChat");
  if (!/^\/agent\/[^/]+$/.test(pathname) || params.has("chatId") ||
      nonces.length !== 1 || !/^[1-9]\d{12}$/.test(nonces[0])) return "";
  return `${pathname}\u0000${nonces[0]}`;
}

function notifyNewChatCreated(input: { chatId: string; agentKey: string }): void {
  if (
    typeof window === "undefined" ||
    typeof window.dispatchEvent !== "function" ||
    typeof CustomEvent === "undefined"
  ) {
    return;
  }

  window.dispatchEvent(
    new CustomEvent("agent:new-chat-created", {
      detail: input,
    }),
  );
}

function isTerminalRunEventType(type: string): boolean {
  return (
    type === "run.error" || type === "run.complete" || type === "run.cancel"
  );
}

export function syncLiveSessionTerminalState(
  session: Pick<LiveQuerySession, "streaming" | "abortController">,
  event: AgentEvent,
): boolean {
  const type = toText(event.type);
  if (!isTerminalRunEventType(type)) {
    return false;
  }

  session.streaming = false;
  session.abortController = null;
  return true;
}

export function canSendToTargetChat(input: {
  currentActiveSession: Pick<
    LiveQuerySession,
    "streaming" | "abortController" | "chatId"
  > | null;
  currentChatActiveRun?: Pick<NonNullable<AppState["currentChatActiveRun"]>, "chatId" | "runId"> | null;
  currentStateChatId?: string;
  targetChatId?: string;
}): boolean {
  const currentSessionChatId = String(
    input.currentActiveSession?.chatId || input.currentStateChatId || "",
  ).trim();
  const targetChatId = String(input.targetChatId || "").trim();
  const isSameChat = !targetChatId || targetChatId === currentSessionChatId;
  const activeRunChatId = String(input.currentChatActiveRun?.chatId || "").trim();
  const activeRunId = String(input.currentChatActiveRun?.runId || "").trim();
  if (
    activeRunChatId &&
    activeRunId &&
    (targetChatId ? targetChatId === activeRunChatId : currentSessionChatId === activeRunChatId)
  ) {
    return false;
  }

  if (!input.currentActiveSession?.streaming || !isSameChat) {
    return true;
  }

  return false;
}

export function canProjectLiveQuerySession(input: {
  session: Pick<LiveQuerySession, "requestId" | "chatId">;
  activeRequestId: string;
  visibleChatId: string;
  sessions: Pick<Map<string, LiveQuerySession>, "has">;
}): boolean {
  const sessionRequestId = toText(input.session.requestId);
  const activeRequestId = toText(input.activeRequestId);
  if (sessionRequestId && activeRequestId === sessionRequestId) {
    return true;
  }

  const sessionChatId = toText(input.session.chatId);
  const visibleChatId = toText(input.visibleChatId);
  if (!sessionChatId || sessionChatId !== visibleChatId) {
    return false;
  }

  // A canonical new-chat route promotion is not a chat switch. Reclaim a
  // missing/stale active pointer for the operation that owns the visible
  // chat, while never displacing another live session.
  return !activeRequestId || !input.sessions.has(activeRequestId);
}

export function resolveDifferentChatDetachRunDetail(input: {
  currentActiveSession: Pick<
    LiveQuerySession,
    "streaming" | "chatId" | "runId" | "agentKey" | "owner"
  > | null;
  currentState: AppState;
  targetChatId?: string;
}): DetachRunEventDetail | null {
  const targetChatId = String(input.targetChatId || "").trim();
  const chatId = String(
    input.currentActiveSession?.chatId || input.currentState.chatId || "",
  ).trim();
  if (!targetChatId || !chatId || targetChatId === chatId) {
    return null;
  }
  if (!input.currentActiveSession?.streaming) {
    return null;
  }

  const runId = String(
    input.currentActiveSession?.runId || input.currentState.runId || "",
  ).trim();
  if (!runId) {
    return null;
  }
  const owner = resolveRunOwner({
    chatId,
    chats: input.currentState.chats,
    sessionOwner: input.currentActiveSession?.owner,
    fallbackOwner: toRunOwner({
      agentKey:
        input.currentActiveSession?.agentKey
        || input.currentState.runAgentById.get(runId)
        || input.currentState.currentRunAgentKey,
    }),
  });

  return {
    chatId,
    runId,
    ...(owner?.kind === "agent" ? { agentKey: owner.agentKey } : {}),
    ...(owner ? { owner } : {}),
    reason: "chat_switch",
  };
}

function normalizeQueryAccessLevel(
  value: unknown,
): QueryAccessLevel | undefined {
  return value === "default" || value === "ask_for_approval" ||
    value === "auto_approve" ||
    value === "full_access"
    ? value
    : undefined;
}

export function normalizeQueryModelOverride(
  value: unknown,
): QueryModelOverride | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const key = String(record.key || "").trim();
  const reasoningEffort = normalizeQueryReasoningEffort(record.reasoningEffort);
  const serviceTier = String(record.serviceTier || "")
    .trim()
    .toUpperCase();
  const model: QueryModelOverride = {};
  if (key) {
    model.key = key;
  }
  if (reasoningEffort) {
    model.reasoningEffort = reasoningEffort;
  }
  if (serviceTier && serviceTier !== "STANDARD") {
    model.serviceTier = serviceTier;
  }
  return model.key || model.reasoningEffort || model.serviceTier
    ? model
    : undefined;
}

/**
 * useMessageActions — handles sending messages and processing the query stream.
 */
export function useMessageActions(options: { onAgentEvent: AgentEventSink }) {
  const {
    state,
    dispatch,
    stateRef,
    querySessionsRef,
    chatQuerySessionIndexRef,
    activeQuerySessionRequestIdRef,
  } = useAppContext();
  const runs = useRunTransport();
  const handleEvent = options.onAgentEvent;

  /**
   * A Run that ends while its Chat is not visible still owes its queued steers
   * a follow-up query. The visible Chat keeps its own continuation, so this only
   * covers background sessions and never touches the current conversation.
   */
  const drainBackgroundSteers = useCallback((chatId: string, runId: string) => {
    const current = stateRef.current;
    const target = toText(chatId);
    const endedRunId = toText(runId);
    if (!target || !endedRunId || target === toText(current.chatId)) return;
    if (!current.chats.some(chat => toText(chat.chatId) === target)) return;
    const owner = resolvePreferredRunOwner(current, { chatId: target });
    if (owner?.kind !== "agent") return;
    if (areConversationInteractionsBlocked(current) || isAgentExecutionBlocked(current, owner.agentKey)) return;
    if (current.currentAgent?.key === owner.agentKey && current.currentAgent.engine === "acp") return;
    const queuedForChat = (current.pendingSteers[target] || []).filter(steer => steer.status === "queued");
    // Entries staged for the Run that just ended always continue. Entries left
    // from earlier Runs only continue once nothing else is running in that Chat.
    const runIdFilter = resolveSidebarChatRuntime(target, current.chats, querySessionsRef.current).running
      ? endedRunId
      : undefined;
    const queued = queuedForChat.filter(steer => !runIdFilter || steer.runId === runIdFilter);
    // URL references are only accepted by a new Chat, so sending would drop them.
    if (!queued.length || queued.some(steer => hasUrlReference(steer.references || []))) return;
    const continuation = applyPendingSteerContinuation({ state: current, chatId: target, dispatch, runId: runIdFilter });
    const started = continuation.started;
    if (!started) return;
    window.dispatchEvent(new CustomEvent("agent:send-message", {
      detail: {
        message: started.message,
        chatId: target,
        agentKey: owner.agentKey,
        background: true,
        ...(started.references?.length ? { references: started.references, attachments: normalizeTimelineAttachments(started.references) } : {}),
      },
    }));
  }, [dispatch, querySessionsRef, stateRef]);

  /* Apply access token on mount and change */
  useEffect(() => {
    setAccessToken(state.accessToken);
  }, [state.accessToken]);

  const sendMessage = useCallback(
    async (
      inputMessage: string,
      references: unknown[] = [],
      attachments: TimelineAttachment[] = [],
      params: Record<string, unknown> = {},
      accessLevel?: QueryAccessLevel,
      model?: QueryModelOverride,
      preferredChatId = "",
      preferredAgentKey = "",
      editingMode: boolean | undefined = undefined,
      skillReferenceAgentKey = "",
      submissionRequestId = "",
      planningModeOverride: boolean | undefined = undefined,
      literalDraft = false,
      options: { background?: boolean } = {},
    ) => {
      const submissionSession = getDataSessionRevision();
      // A background continuation starts a query for a Chat the person is not
      // looking at: it must not detach, project into, or reorder the visible one.
      const background = options.background === true;
      const rawMessage = String(inputMessage ?? "").trim();
      const normalizedReferences = queryReferences(references);
      const includesUrl = hasUrlReference(normalizedReferences);
      if (includesUrl && stateRef.current.chatId && !readPendingAgentChatRoute()) return;
      // Keep display metadata before queryReferences strips resource names for the wire payload.
      const referenceAttachments = normalizeTimelineAttachments(references);
      const timelineAttachments = referenceAttachments.length ? referenceAttachments : attachments;
      const skillReferenceIds = referenceIds(normalizedReferences,"skill");
      if (!hasSendableQuery(rawMessage, normalizedReferences, hasQueryHistory(stateRef.current, preferredChatId || stateRef.current.chatId), canContinueChat(stateRef.current, preferredChatId || stateRef.current.chatId))) return;
      if (
        areConversationInteractionsBlocked(stateRef.current) || isAgentExecutionBlocked(stateRef.current, preferredAgentKey || undefined)
      ) {
        return;
      }

      // BOT Chats queue messages through /api/send; other Agents keep query/steer.
      const mailboxMessage = (Boolean(rawMessage) || normalizedReferences.length > 0) && Object.keys(params).length === 0;
      const guardOwner = resolvePreferredRunOwner(stateRef.current, { chatId: preferredChatId || stateRef.current.chatId, explicitAgentKey: preferredAgentKey });
      let mailboxSend = mailboxMessage && usesMailboxSend(guardOwner?.kind === "agent" ? (stateRef.current.currentAgent?.key === guardOwner.agentKey ? stateRef.current.currentAgent : stateRef.current.agents.find(agent => agent.key === guardOwner.agentKey))?.mode : undefined);
      /* ── Parallel-query guard ── */
      const currentActiveReqId = String(
        activeQuerySessionRequestIdRef.current || "",
      ).trim();
      const currentActiveSession = currentActiveReqId
        ? (querySessionsRef.current.get(currentActiveReqId) ?? null)
        : null;
      const targetChatId = String(preferredChatId || "").trim();
      const canSend = canSendToTargetChat({
        currentActiveSession,
        currentChatActiveRun: stateRef.current.currentChatActiveRun,
        currentStateChatId: String(stateRef.current.chatId || "").trim(),
        targetChatId,
      });

      if (!mailboxSend && !canSend) {
        // Same chat is already streaming — block duplicate submit
        return;
      }

      const currentSessionChatId =
        currentActiveSession?.chatId ||
        String(stateRef.current.chatId || "").trim();
      const isSameChat = !targetChatId || targetChatId === currentSessionChatId;

      if (!background && currentActiveSession?.streaming && !isSameChat) {
        // Different chat requested while current is streaming — detach current session
        const detachDetail = resolveDifferentChatDetachRunDetail({
          currentActiveSession,
          currentState: stateRef.current,
          targetChatId,
        });
        if (detachDetail) {
          dispatchDetachRunEvent(detachDetail);
        } else {
          dispatch({
            type: "APPEND_DEBUG",
            line: `[detach] skipped: missing runId or agentKey (chatId=${currentSessionChatId || "-"})`,
          });
        }
        if (currentActiveSession) {
          currentActiveSession.snapshot = snapshotConversationState(
            stateRef.current,
          );
          currentActiveSession.chatId =
            currentActiveSession.chatId || currentSessionChatId;
          currentActiveSession.runId =
            currentActiveSession.runId ||
            String(stateRef.current.runId || "").trim();
          currentActiveSession.streaming = true;
          currentActiveSession.abortController =
            stateRef.current.abortController;
          markSessionSnapshotApplied(currentActiveSession);
        }
        activeQuerySessionRequestIdRef.current = "";
        dispatch({ type: "RESET_ACTIVE_CONVERSATION" });
        window.dispatchEvent(new CustomEvent("agent:reset-event-cache"));
      }

      /* Parse @mention */
      const mentionAgents = resolveMentionCandidatesFromState(stateRef.current);
      const mentionEnabled =
        !literalDraft && !includesUrl && !background && mentionAgents.length > 0;
      const mention = mentionEnabled
        ? parseLeadingAgentMention(rawMessage, mentionAgents)
        : {
            cleanMessage: rawMessage.trim(),
            mentionAgentKey: "",
            mentionToken: "",
            error: "",
            hasMention: false,
          };
      if (mention.error) {
        dispatch({
          type: "APPEND_DEBUG",
          line: `[mention] ${mention.error}`,
        });
        return;
      }

      const accessScope = resolveComposerAccessScope(stateRef.current.accessToken);
      const isNewChatQuery = !stateRef.current.chatId || Boolean(readPendingAgentChatRoute());
      const chatId = String(
        preferredChatId || stateRef.current.chatId || "",
      ).trim();
      let selectedOwner = resolvePreferredRunOwner(stateRef.current, {
        chatId,
        explicitAgentKey: preferredAgentKey,
      });

      if (mention.mentionAgentKey) {
        selectedOwner = { kind: "agent", agentKey: mention.mentionAgentKey };
      }

      const selectedAgentKey = selectedOwner?.kind === "agent" ? selectedOwner.agentKey : "";
      const kbaseReferenceIds = referenceIds(normalizedReferences,"kbase");
      const validationChatId = stateRef.current.chatId;
      const validationTransitionSeq = stateRef.current.chatTransition?.seq;
      // A background continuation targets a fixed Chat, so the visible
      // conversation changing mid-flight must not abort it.
      const visibleChatChanged = () => !background && stateRef.current.chatId !== validationChatId;
      const visibleTransitionChanged = () => !background && (
        stateRef.current.chatId !== validationChatId ||
        stateRef.current.chatTransition?.seq !== validationTransitionSeq
      );
      let planningMode = planningModeOverride ?? Boolean(stateRef.current.planningMode);
      if (kbaseReferenceIds.length > 0) {
        try {
          if (kbaseReferenceIds.length > MAX_KBASE_REFERENCES) throw new Error(t("kbase.selectionLimit", {count: MAX_KBASE_REFERENCES}));
          const catalog = await loadKBaseOptions(selectedAgentKey);
          if (unavailableKbaseIds(catalog, kbaseReferenceIds).length) throw new Error("kbase.selectionUnavailable");
          if (getDataSessionRevision() !== submissionSession) return;
        } catch (error) {
          if (getDataSessionRevision() !== submissionSession || visibleChatChanged()) return;
          const reason = String((error as Error).message || error);
          const nodeId = `kbase_error_${Date.now()}`;
          dispatch({type: "SET_TIMELINE_NODE", id: nodeId, node: {id: nodeId, kind: "message", role: "system", systemMessageLevel: "error", ts: Date.now(), text: reason.startsWith("kbase.") ? t(reason) : reason}});
          dispatch({type: "APPEND_TIMELINE_ORDER", id: nodeId});
          return;
        }
        if (visibleTransitionChanged()) return;
        const activeRequestId = activeQuerySessionRequestIdRef.current;
        if (!mailboxSend && !canSendToTargetChat({
          currentActiveSession: activeRequestId ? querySessionsRef.current.get(activeRequestId) ?? null : null,
          currentChatActiveRun: stateRef.current.currentChatActiveRun,
          currentStateChatId: stateRef.current.chatId,
          targetChatId,
        })) return;
      }
      const cleanMessage = (mention.cleanMessage || rawMessage);

      let selectedAgent = stateRef.current.currentAgent?.key === selectedAgentKey
        ? stateRef.current.currentAgent : null;
      if (!selectedAgent && selectedAgentKey) {
        try {
          const { data } = await getAgent(selectedAgentKey);
          if (getDataSessionRevision() !== submissionSession || visibleTransitionChanged()) return;
          if (data.key !== selectedAgentKey) throw new Error("Agent identity mismatch");
          selectedAgent = data as unknown as import("@/features/agents/lib/agentState").Agent;
        } catch (error) {
          dispatch({ type: "APPEND_DEBUG", line: `[send] Agent detail unavailable: ${(error as Error).message}` });
          return;
        }
      }
      const interaction = selectedAgent?.interactionConfig as import("@/shared/contracts/interaction").InteractionConfig | undefined;
      const isExternalEngine = selectedAgent?.engine === "acp";
      if (isExternalEngine) {
        if (!cleanMessage.trim() || normalizedReferences.length || timelineAttachments.length) {
          if (submissionRequestId) dispatch({ type: "SETTLE_COMPOSER_SUBMISSION", requestId: submissionRequestId, accepted: false });
          return;
        }
        // The external session owns all settings, including access and model.
        accessLevel = undefined;
        model = undefined;
      }
      const bot = String(selectedAgent?.mode || "").toUpperCase() === "BOT";
      // A leading @mention can change the target Agent, and with it the entry.
      mailboxSend = mailboxMessage && usesMailboxSend(selectedAgent?.mode);
      if (includesUrl && bot) return;
      const botMain = bot && (isNewChatQuery || selectedAgent?.primaryChat?.chatId === chatId || stateRef.current.chats.some(item => item.chatId === chatId && item.primary));
      if (bot) planningMode = false;
      if (botMain) model = undefined;
      if (interaction?.model === false) model = undefined;
      if (interaction?.accessLevel === false) accessLevel = undefined;

      if (!hasSendableQuery(cleanMessage, normalizedReferences, hasQueryHistory(stateRef.current, chatId), canContinueChat(stateRef.current, chatId))) return;
      if (!selectedOwner) {
        dispatch({
          type: "APPEND_DEBUG",
          line: "[send] skipped: missing run owner",
        });
        return;
      }
      if (
        skillReferenceIds.length > 0 &&
        skillReferenceAgentKey &&
        selectedAgentKey !== skillReferenceAgentKey
      ) {
        dispatch({
          type: "APPEND_DEBUG",
          line: `[send] skipped: skill reference agent mismatch (expected=${skillReferenceAgentKey || "-"}, resolved=${selectedAgentKey || "-"})`,
        });
        return;
      }

      if (!background) {
        if (
          selectedAgentKey &&
          selectedAgentKey ===
            String(stateRef.current.temporaryPinnedAgentKey || "").trim()
        ) {
          dispatch({ type: "SET_TEMPORARY_PINNED_AGENT_KEY", agentKey: "" });
        }

        dispatch({
          type: "SET_WORKER_PRIORITY_KEY",
          workerKey: selectedAgentKey ? `agent:${selectedAgentKey}` : "",
        });
      }

      if (mention.mentionAgentKey && selectedOwner?.kind === "agent") {
        if (chatId) {
          dispatch({
            type: "SET_CHAT_AGENT_BY_ID",
            chatId,
            agentKey: mention.mentionAgentKey,
          });
        } else {
          dispatch({
            type: "SET_PENDING_NEW_CHAT_AGENT_KEY",
            agentKey: mention.mentionAgentKey,
          });
        }
      }

      if (mailboxSend) {
        const requestId = submissionRequestId || createRequestId("req");
        const request: SendUserMessageRequest = {
          requestId, message: cleanMessage, chatId: bot && isNewChatQuery && !normalizedReferences.some(ref => ref && typeof ref === "object" && (ref as { type?: unknown }).type === "file") ? undefined : chatId || undefined, agentKey: selectedAgentKey,
          references: normalizedReferences.length ? normalizedReferences : undefined,
          ...(planningMode ? { planningMode: true } : {}), editingMode, accessLevel,
          model: model ? { key: model.key, reasoningEffort: model.reasoningEffort, serviceTier: model.serviceTier } : undefined,
        };
        const pendingRoute = readPendingAgentChatRoute();
        putUserOutbox({ scope: accessScope, request, createdAt: Date.now(), newChat: isNewChatQuery });
        dispatch({ type: "REQUEST_CONVERSATION_SCROLL", chatId, reason: "local-send" });
        try {
          const { data: receipt } = await sendUserMessage(request);
          if (getDataSessionRevision() !== submissionSession) return;
          acceptUserOutbox(accessScope, requestId, receipt);
          if (isUndeliveredMailStatus(receipt.status)) {
            // Accepted, then failed on the spot: there is no Run to attach.
            updateUserOutbox(accessScope, requestId, { undelivered: true, error: receipt.error?.message || receipt.status });
            dispatch({ type: "SETTLE_COMPOSER_SUBMISSION", requestId, accepted: true });
            return;
          }
          dispatch({ type: "SETTLE_COMPOSER_SUBMISSION", requestId, accepted: true });
          notifySelectedTextReferencesAccepted(normalizedReferences);
          const stillCurrent = stateRef.current.chatId === validationChatId && stateRef.current.chatTransition?.seq === validationTransitionSeq;
          if (!stillCurrent) return;
          if (receipt.ignoredOptions?.length) {
            const id = `ignored_${requestId}`;
            dispatch({ type: "SET_TIMELINE_NODE", id, node: { id, kind: "message", role: "system", ts: Date.now(), text: t("mailbox.outbox.ignored", { options: receipt.ignoredOptions.join(", ") }) } });
            dispatch({ type: "APPEND_TIMELINE_ORDER", id });
          }
          dispatch({ type: "SET_CHAT_ID", chatId: receipt.chatId });
          dispatch({ type: "SET_CHAT_AGENT_BY_ID", chatId: receipt.chatId, agentKey: selectedAgentKey });
          const concreteAccessLevel = toConcreteAccessLevel(accessLevel);
          if (isNewChatQuery && concreteAccessLevel) dispatch({ type: "SET_COMPOSER_ACCESS_LEVEL", target: { scope: accessScope, chatId: receipt.chatId, agentKey: "" }, value: concreteAccessLevel, initializeOnly: true });
          if (isNewChatQuery && model?.key) dispatch({ type: "SET_COMPOSER_MODEL", target: { scope: accessScope, chatId: receipt.chatId, agentKey: "" }, value: model, initializeOnly: true });
          if (isNewChatQuery && (!pendingRoute || pendingRoute === readPendingAgentChatRoute())) notifyNewChatCreated({ chatId: receipt.chatId, agentKey: selectedAgentKey });
          if (typeof window !== "undefined" && receipt.runId && receipt.runId !== stateRef.current.currentChatActiveRun?.runId) {
            window.dispatchEvent(new CustomEvent("agent:attach-run", { detail: { chatId: receipt.chatId, runId: receipt.runId, agentKey: selectedAgentKey, owner: selectedOwner, lastSeq: 0 } }));
          }
        } catch (error) {
          if (getDataSessionRevision() !== submissionSession) return;
          const rejected = error instanceof ApiError && error.status !== null && error.status >= 400 && error.status < 500;
          updateUserOutbox(accessScope, requestId, {
            undelivered: rejected, uncertain: !rejected,
            error: error instanceof Error ? error.message : String(error),
          });
          dispatch({ type: "SETTLE_COMPOSER_SUBMISSION", requestId, accepted: true });
        }
        return;
      }

      /* Add user message to timeline (mention prefix is routing metadata, not message body) */
      const requestId = submissionRequestId || createRequestId("req");
      // The stream echoes request.query as user_<requestId>; share that node.
      const userNodeId = `user_${requestId}`;
      if (!background) {
        if (cleanMessage || timelineAttachments.length > 0) {
          dispatch({
            type: "SET_TIMELINE_NODE",
            id: userNodeId,
            node: {
              id: userNodeId,
              kind: "message",
              role: "user",
              text: cleanMessage,
              attachments: timelineAttachments.length ? timelineAttachments : undefined,
              references: JSON.parse(JSON.stringify(normalizedReferences)),
              ts: Date.now(),
            },
          });
          dispatch({ type: "APPEND_TIMELINE_ORDER", id: userNodeId });
        }
        dispatch({
          type: "REQUEST_CONVERSATION_SCROLL",
          chatId,
          reason: "local-send",
        });
      }


      /* Start streaming */
      const abortController = new AbortController();
      if (chatId && selectedOwner?.kind === "agent") {
        dispatch({
          type: "SET_CHAT_AGENT_BY_ID",
          chatId,
          agentKey: selectedAgentKey,
        });
      }
      const session = createLiveQuerySession({
        requestId,
        observationSource: "query",
        chatId,
        agentKey: selectedAgentKey,

        owner: selectedOwner || undefined,
      });
      querySessionsRef.current.set(requestId, session);
      if (chatId) {
        chatQuerySessionIndexRef.current.set(chatId, requestId);
      }
      if (!background) {
        activeQuerySessionRequestIdRef.current = requestId;
      }
      const pendingNewChatRoute = readPendingAgentChatRoute();
      let newChatRouteNotified = false;
      let queryAccepted = false;

      const isSessionActive = () => {
        const activeRequestId = toText(
          activeQuerySessionRequestIdRef.current,
        );
        const active = canProjectLiveQuerySession({
          session,
          activeRequestId,
          visibleChatId: stateRef.current.chatId,
          sessions: querySessionsRef.current,
        });
        if (active && activeRequestId !== session.requestId) {
          activeQuerySessionRequestIdRef.current = session.requestId;
        }
        return active;
      };
      const promoteCanonicalNewChat = (nextChatId: string) => {
        const normalizedChatId = toText(nextChatId);
        if (
          (chatId && (!pendingNewChatRoute || chatId !== normalizedChatId)) ||
          (pendingNewChatRoute && readPendingAgentChatRoute() !== pendingNewChatRoute) ||
          !normalizedChatId ||
          newChatRouteNotified ||
          !isSessionActive() ||
          session.owner?.kind !== "agent"
        ) {
          return;
        }
        newChatRouteNotified = true;
        notifyNewChatCreated({
          chatId: normalizedChatId,
          agentKey: session.owner.agentKey,
        });
      };
      const initializeChatAccess = (nextChatId: string) => {
        const concreteAccessLevel = toConcreteAccessLevel(accessLevel);
        if (!isNewChatQuery || !nextChatId || !concreteAccessLevel) return;
        dispatch({
          type: "SET_COMPOSER_ACCESS_LEVEL",
          target: { scope: accessScope, chatId: nextChatId, agentKey: "" },
          value: concreteAccessLevel,
          initializeOnly: true,
        });
      };
      const bindSessionIdentity = (event: AgentEvent) => {
        const nextChatId = toText(event.chatId);
        if (nextChatId) {
          initializeChatAccess(nextChatId);
          if (model?.key) {
            dispatch({ type: "SET_COMPOSER_MODEL",
              target: { scope: accessScope, chatId: nextChatId, agentKey: "" },
              value: model, initializeOnly: true });
          }
          session.chatId = nextChatId;
          chatQuerySessionIndexRef.current.set(nextChatId, session.requestId);
          if (session.snapshot && !session.snapshot.chatId) {
            session.snapshot.chatId = nextChatId;
          }
        }
        const nextRunId = toText(event.runId);
        if (nextRunId) {
          session.runId = nextRunId;
          if (session.snapshot && !session.snapshot.runId) {
            session.snapshot.runId = nextRunId;
          }
        }
        const nextAgentKey = toText(event.agentKey);
        if (nextAgentKey) {
          session.agentKey = nextAgentKey;
        }
        const binding = readRunAgentKeyFromEvent(event);
        if (binding) {
          dispatch({
            type: "SET_RUN_AGENT_BY_ID",
            runId: binding.runId,
            agentKey: binding.agentKey,
          });
          if (
            !stateRef.current.runId ||
            stateRef.current.runId === binding.runId
          ) {
            dispatch({
              type: "SET_CURRENT_RUN_AGENT_KEY",
              agentKey: binding.agentKey,
            });
          }
        }


      };
      const upsertBackgroundChatSummary = (
        event: AgentEvent,
        lastRunContent?: string,
      ) => {
        const next = buildLiveChatSummary({
          event,
          cache: {
            chatId: session.chatId,
            runId: session.runId,
            agentKey: session.agentKey,

          },
          state: stateRef.current,
          selectedContext: {
            agentKey: "",

          },
          lastRunContent,
        });
        if (!next) {
          return;
        }

        session.chatId = next.resolved.chatId;
        session.runId = next.resolved.runId;
        session.agentKey = (next.resolved.agentKey);

        chatQuerySessionIndexRef.current.set(
          next.resolved.chatId,
          session.requestId,
        );
        if (session.snapshot && !session.snapshot.chatId) {
          session.snapshot.chatId = next.resolved.chatId;
        }
        dispatch({ type: "UPSERT_CHAT", chat: next.chat });
        if (next.resolved.chatId && next.resolved.agentKey) {
          dispatch({
            type: "SET_CHAT_AGENT_BY_ID",
            chatId: next.resolved.chatId,
            agentKey: next.resolved.agentKey,
          });
        }
      };
      const sessionDispatch = (action: AppAction) => {
        switch (action.type) {
          case "SET_REQUEST_ID":
            session.requestId = action.requestId;
            if (isSessionActive()) {
              dispatch(action);
            }
            return;
          case "SET_STREAMING":
            session.streaming = action.streaming;
            if (isSessionActive()) {
              dispatch(action);
            }
            return;
          case "SET_ABORT_CONTROLLER":
            session.abortController = action.controller;
            if (isSessionActive()) {
              dispatch(action);
            }
            return;
          case "APPEND_DEBUG":
            session.bufferedDebugLines.push(action.line);
            if (isSessionActive()) {
              dispatch(action);
            }
            return;
          default:
            if (isSessionActive()) {
              dispatch(action);
            }
        }
      };
      const sessionHandleEvent = (event: AgentEvent) => {
        session.bufferedEvents.push(event);
        bindSessionIdentity(event);
        syncLiveSessionTerminalState(session, event);

        if (isSessionActive()) {
          handleEvent(event);
          return;
        }

        const type = toText(event.type);
        const incomingAccessLevel = readRunAccessLevelEvent(event);
        const backgroundChatId = toText(event.chatId) || session.chatId;
        if (
          incomingAccessLevel &&
          backgroundChatId &&
          (type !== "run.access_level.changed" || !session.runId || session.runId === incomingAccessLevel.runId)
        ) {
          dispatch({
            type: "SYNC_COMPOSER_ACCESS_LEVEL",
            scope: accessScope,
            chatId: backgroundChatId,
            snapshot: incomingAccessLevel,
            mode: type === "run.access_level.changed" ? "commit" : "active",
          });
        }
        const steerConfirmation = readSteerConfirmation(event);
        if (steerConfirmation) {
          dispatch({ type: "CONFIRM_PENDING_STEER", ...steerConfirmation });
          return;
        }
        if (type === "request.query") {
          upsertBackgroundChatSummary(
            event,
            event?.taskId
              ? undefined
              : readRequestQueryText(event) || undefined,
          );
          return;
        }
        if (type === "run.start" || isTerminalRunEventType(type)) {
          upsertBackgroundChatSummary(event);
          if (isTerminalRunEventType(type)) {
            drainBackgroundSteers(backgroundChatId, toText(event.runId) || toText(session.runId));
          }
          return;
        }
        if (
          (type === "content.end" || type === "content.snapshot") &&
          event.contentId
        ) {
          upsertBackgroundChatSummary(event);
        }
      };

      try {
        sessionDispatch({ type: "SET_REQUEST_ID", requestId });
        sessionDispatch({ type: "SET_STREAMING", streaming: true });
        sessionDispatch({
          type: "SET_ABORT_CONTROLLER",
          controller: abortController,
        });

        const execution = runs.startQuery({
          requestId,
          message: cleanMessage,
          owner: selectedOwner,
          chatId: chatId || undefined,
          ...(isExternalEngine ? {} : {
            references: normalizedReferences.length ? normalizedReferences : undefined,
            accessLevel,
            model,
            params: Object.keys(params).length ? params : undefined,
            planningMode,
            editingMode,
          }),
          signal: abortController.signal,
          onEvent: sessionHandleEvent,
        });
        const identity = await execution.identity;
        initializeChatAccess(identity.chatId);
        queryAccepted = true;
        dispatch({ type: "SETTLE_COMPOSER_SUBMISSION", requestId, accepted: true });
        notifySelectedTextReferencesAccepted(normalizedReferences);
        session.chatId = identity.chatId;
        session.runId = identity.runId;
        session.owner = identity.owner;
        chatQuerySessionIndexRef.current.set(
          identity.chatId,
          session.requestId,
        );
        if (session.snapshot && !session.snapshot.chatId) {
          session.snapshot.chatId = identity.chatId;
        }
        if (session.snapshot && !session.snapshot.runId) {
          session.snapshot.runId = identity.runId;
        }
        if (isSessionActive()) {
          // The first canonical stream identity is the URL promotion boundary.
          // Later stream events may legitimately omit chatId/runId, so the
          // visible conversation must not depend on those fields being
          // repeated by individual events.
          dispatch({ type: "SET_CHAT_ID", chatId: identity.chatId });
          dispatch({ type: "SET_RUN_ID", runId: identity.runId });
          if (identity.owner.kind === "agent") {
            dispatch({
              type: "SET_CHAT_AGENT_BY_ID",
              chatId: identity.chatId,
              agentKey: identity.owner.agentKey,
            });
          }
          promoteCanonicalNewChat(identity.chatId);
        }
        const completion = await execution.completion;
        if (completion.error) {
          throw completion.error;
        }
      } catch (error) {
        const err = error as Error;
        if (err.name !== "AbortError") {
          const display = formatPlatformErrorForDisplay(err);
          if (!queryAccepted && submissionSession === getDataSessionRevision()) {
            const status = display.code === "agent_not_found" || display.code === "agent_configuration_invalid" ? "unavailable"
              : display.status === 403 ? "forbidden"
              : display.status === 401 && !(isExternalEngine && display.code === "auth_required")
                ? "authentication_required" : null;
            if (status && selectedAgentKey) {
              rejectAgentCheck(stateRef, selectedAgentKey);
              dispatch({ type: "SET_AGENT_AVAILABILITY", agentKey: selectedAgentKey, status });
            }
            if (display.code === "interaction_disabled") {
              window.dispatchEvent(new CustomEvent("agent:availability-refresh", { detail: { agentKey: selectedAgentKey } }));
            }
            if (display.code === "skill_reference_unavailable") {
              requestSkillsRefresh(selectedAgentKey);
              dispatch({ type: "SET_SKILL_REJECTION", rejection: { agentKey: selectedAgentKey, message: display.message,
                ...(display.error.skillId ? { skillId: display.error.skillId } : {}) } });
            }
          }
          if (!queryAccepted && submissionRequestId) dispatch({ type: "SETTLE_COMPOSER_SUBMISSION", requestId, accepted: false });
          if (isSessionActive()) {
            if (!queryAccepted && !submissionRequestId) {
              dispatch({ type: "SET_COMPOSER_DRAFT", draft: cleanMessage });
            }
            dispatch({
              type: "APPEND_DEBUG",
              line: `[send error] ${err.message}`,
            });
            const errNodeId = `sys_${Date.now()}`;
            dispatch({
              type: "SET_TIMELINE_NODE",
              id: errNodeId,
              node: {
                id: errNodeId,
                kind: "message",
                role: "system",
                text: display.message,
                errorDetail: display.error,
                ts: Date.now(),
              },
            });
            dispatch({ type: "APPEND_TIMELINE_ORDER", id: errNodeId });
          } else {
            const syntheticErrorEvent: AgentEvent = {
              type: AIRunEventTypeEnum.Error,
              chatId: session.chatId || undefined,
              runId: session.runId || undefined,
              requestId: session.requestId,
              error: display.error,
              timestamp: Date.now(),
            };
            session.bufferedDebugLines.push(`[send error] ${err.message}`);
            session.bufferedEvents.push(syntheticErrorEvent);
            upsertBackgroundChatSummary(syntheticErrorEvent);
          }
        }
      } finally {
        sessionDispatch({ type: "SET_STREAMING", streaming: false });
        sessionDispatch({ type: "SET_ABORT_CONTROLLER", controller: null });
      }
    },
    [
      activeQuerySessionRequestIdRef,
      chatQuerySessionIndexRef,
      dispatch,
      drainBackgroundSteers,
      handleEvent,
      querySessionsRef,
      runs,
      stateRef,
    ],
  );

  const abortStream = useCallback(() => {
    stateRef.current.abortController?.abort();
    dispatch({ type: "SET_STREAMING", streaming: false });
    dispatch({ type: "SET_ABORT_CONTROLLER", controller: null });
  }, [dispatch, stateRef]);

  /* Listen for custom send-message events from ComposerArea */
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = ((e as CustomEvent).detail ||
        {}) as SendMessageEventDetail;
      const message = String(detail.message || "").trim();
      const references = Array.isArray(detail.references)
        ? detail.references
        : [];
      const attachments = normalizeTimelineAttachments(detail.attachments);
      const params =
        detail.params &&
        typeof detail.params === "object" &&
        !Array.isArray(detail.params)
          ? (detail.params as Record<string, unknown>)
          : {};
      const accessLevel = normalizeQueryAccessLevel(detail.accessLevel);
      const model = normalizeQueryModelOverride(detail.model);
      const chatId = String(detail.chatId || "").trim();
      const agentKey = String(detail.agentKey || "").trim();

      const editingMode = typeof detail.editingMode === "boolean" ? detail.editingMode : undefined;
      const skillReferenceAgentKey = String(
        detail.skillReferenceAgentKey || "",
      ).trim();
      if (hasSendableComposerMessage(message, references, hasQueryHistory(stateRef.current, chatId || stateRef.current.chatId), canContinueChat(stateRef.current, chatId || stateRef.current.chatId))) {
        void sendMessage(
          message,
          references,
          attachments,
          params,
          accessLevel,
          model,
          chatId,
          agentKey,
          editingMode,
          skillReferenceAgentKey,
          detail.submissionRequestId,
          typeof detail.planningMode === "boolean" ? detail.planningMode : undefined,
          detail.literalDraft === true,
          { background: detail.background === true },
        ).finally(() => {
          if (detail.submissionRequestId) dispatch({ type: "SETTLE_COMPOSER_SUBMISSION", requestId: detail.submissionRequestId, accepted: false });
        });
      }
    };
    window.addEventListener("agent:send-message", handler);
    return () => window.removeEventListener("agent:send-message", handler);
  }, [sendMessage]);

  return { sendMessage, abortStream };
}

export function hasSendableComposerMessage(
  message: unknown,
  references: unknown,
  hasHistory = false,
  canContinue = false,
) {
  return hasSendableQuery(message, references, hasHistory, canContinue);
}
