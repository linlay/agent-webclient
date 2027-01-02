import { invalidateChatNavigationCache } from "@/shared/data";
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { Dispatch } from "react";
import type { AppAction } from "@/app/state/AppContext";
import { useAppContext } from "@/app/state/AppContext";
import { isAwaitingAnswerPushEvent, isAwaitingAskPushEvent } from "@/shared/contracts/agentEvents";
import type { AgentEvent } from "@/shared/contracts/agentEvents";
import type { AppState } from "@/app/state/AppContext";
import type { Chat } from "@/features/chats/lib/chatState";
import { isGatewayBackendMode } from "@/shared/config/backendMode";
import {
	sameRunOwner,
	toRunOwner,
	type RunOwner,
} from "@/shared/data/runOwner";
import { markDebugEventHidden } from "@/features/events/lib/debugEventDisplay";
import { resolveChatSummaryActiveRun } from "@/features/chats/lib/chatRunState";
import {
	resolveChatCanContinue,
	resolveChatSummaryPendingAwaiting,
	resolveChatSummaryUpdatedAt,
} from "@/features/chats/lib/chatSummaryLive";
import {
	normalizeChatReadState,
	upsertAgentUnreadCount,
} from "@/features/chats/lib/chatReadState";
import {
	hasValidDesktopPushTimeContract,
} from "@/shared/utils/platformTime";
import { readSteerConfirmation } from "@/features/events/lib/eventFields";
import type { AgentEventSink } from "@/features/events/lib/eventSink";
import {
	createWsFrameId,
	type WsPushFrame,
} from "@/features/transport/lib/wsClient";
import { useRunTransport } from "@/features/transport/hooks/useRealtimeTransport";
import { useChatNotificationRuntime } from "@/features/conversation/hooks/useChatNotificationRuntime";
import { useRunSubscriptionRuntime } from "@/features/conversation/hooks/useRunSubscriptionRuntime";
import type { RunTransport } from "@/features/transport/contracts/realtimeTransport";
import {
	createAttachCursorRecovery,
	isAttachCursorExpired,
	type AttachCursorRecovery,
} from "@/features/conversation/lib/attachCursorRecovery";
import {
	AGENT_DETACH_RUN_EVENT,
} from "@/features/runs/lib/runControlEvents";
import { isChatTransitionPending } from "@/features/conversation/lib/chatTransition";
import {
	createLiveQuerySession,
	type LiveQuerySession,
} from "@/features/conversation/lib/conversationSession";
import {
	isRunObservedByLiveQuerySession,
	resolveMainChatRuntime,
} from "@/features/runs/lib/runRuntimeState";
import { dispatchRunStartedPushEvent } from "@/features/runs/lib/mainChatRunActivation";
import { resolveRunOwner } from "@/features/runs/lib/runOwner";
import { resolveRunAgentKey } from "@/features/runs/lib/runAgentIdentity";
import { resolveStorageIdentity } from "@/shared/data/auth/storageIdentity";
import { toConcreteAccessLevel } from "@/features/runs/lib/accessLevel";
import { normalizeModelOptions } from "@/features/runs/lib/modelSelection";
import type { RunSession } from "@/features/runs/lib/runSession";
import { toText } from "@/shared/utils/eventUtils";
import {
	dispatchRunAttachDebugEvent,
	readRunAttachDebugSnapshot,
} from "@/features/runs/lib/runAttachDebugEvents";

function isObjectRecord(value: unknown): value is Record<string, unknown> {
	return value != null && typeof value === "object";
}

function normalizePushType(type: string, status: unknown): string {
	if (type === "run.started") {
		return "run.start";
	}
	if (type === "run.finished") {
		if (status === "failed") return "run.error";
		if (status === "interrupted") return "run.cancel";
		return "run.complete";
	}
	return type;
}

function readPushWireType(frame: {
	type?: string;
	payload?: unknown;
	data?: unknown;
}): string {
	const nestedRecord = isObjectRecord(frame.payload)
		? frame.payload
		: isObjectRecord(frame.data)
			? frame.data
			: {};
	return String(frame.type || nestedRecord.type || "").trim();
}

function hasValidRequiredPushTime(
	wireType: string,
	event: AgentEvent,
	frame: Record<string, unknown>,
): boolean {
	return hasValidDesktopPushTimeContract({
		type: wireType,
		event,
		frame,
	});
}

function toPushEvent(frame: {
	type?: string;
	payload?: unknown;
	data?: unknown;
	[key: string]: unknown;
}): AgentEvent {
	const nestedRecord = isObjectRecord(frame.payload)
		? frame.payload
		: isObjectRecord(frame.data)
			? frame.data
			: {};
	const { frame: _frame, payload: _payload, data: _data, ...topLevel } = frame;
	const event = { ...nestedRecord, ...topLevel };
	return {
		...event,
		type: normalizePushType(String(frame.type || nestedRecord.type || ""), event.status),
	} as AgentEvent;
}

function toChatPatchFromPushEvent(
	event: AgentEvent,
): (Partial<Chat> & Pick<Chat, "chatId">) | null {
	const chatId = String(event.chatId || "").trim();
	if (!chatId) {
		return null;
	}

	const raw = event as Record<string, unknown>;
	const chatPatch: Partial<Chat> & Pick<Chat, "chatId"> = {
		chatId,
	};
	if (event.type !== "chat.read") {
		chatPatch.updatedAt = resolveChatSummaryUpdatedAt(event);
	}
	const canContinue = resolveChatCanContinue(event);
	if (canContinue !== undefined) chatPatch.canContinue = canContinue;
	const hasPendingAwaiting = resolveChatSummaryPendingAwaiting(event);
	if (hasPendingAwaiting !== undefined) {
		chatPatch.hasPendingAwaiting = hasPendingAwaiting;
		if (hasPendingAwaiting) {
			const mode = String(raw.mode || '').trim();
			if (mode) {
				chatPatch.awaiting = { mode };
			}
		}
	}

	const chatName = String(raw.chatName || "").trim();
	if (chatName) {
		chatPatch.chatName = chatName;
	}

	const firstAgentName = String(raw.firstAgentName || "").trim();
	if (firstAgentName) {
		chatPatch.firstAgentName = firstAgentName;
	}


	const owner = toRunOwner({

		agentKey: event.agentKey || raw.firstAgentKey,
	});
	const agentKey = owner?.kind === "agent" ? owner.agentKey : "";
	if (agentKey) {
		chatPatch.agentKey = agentKey;
		chatPatch.firstAgentKey = agentKey;
	}

	if (owner) {
		chatPatch.owner = owner;
	}

	const source = String(raw.source || "").trim();
	if (source) {
		chatPatch.source = source;
	}

	const runId = String(event.runId || raw.lastRunId || "").trim();
	if (runId) {
		chatPatch.lastRunId = runId;
	}
	const hasActiveRun = resolveChatSummaryActiveRun(event);
	if (hasActiveRun !== undefined) {
		chatPatch.hasActiveRun = hasActiveRun;
		chatPatch.activeRun = hasActiveRun
		? {
					runId,
					...(agentKey ? { agentKey } : {}),

					...(owner ? { owner } : {}),
				}
			: null;
	}

	if (event.type === "chat.read" || event.type === "chat.unread") {
		const nextReadState = normalizeChatReadState({
			isRead: event.type === "chat.read",
			readAt: raw.readAt,
			readRunId: raw.readRunId,
		});
		if (nextReadState) {
			chatPatch.read = nextReadState;
		}
	}

	const lastRunContent = typeof raw.lastRunContent === "string"
		? raw.lastRunContent
		: typeof event.text === "string"
			? event.text
			: typeof event.message === "string"
				? event.message
				: "";
	if (lastRunContent.trim()) {
		chatPatch.lastRunContent = lastRunContent;
	}

	return chatPatch;
}

type WsTransportDispatch = Dispatch<AppAction>;

interface ConversationPushHandlerOptions {
	dispatch: WsTransportDispatch;
	stateRef: { current: AppState };
	querySessionsRef?: { current: Map<string, LiveQuerySession> };
	activeQuerySessionRequestIdRef?: { current: string };
	activeAttachRef?: { current: ActiveAttachState | null };
	handleEvent: (event: AgentEvent) => void;
	cursorRecovery?: Pick<AttachCursorRecovery, "nudge">;
	requestAwaitingReconcile?: (chatId: string, awaitingId: string) => void;
}

function appendWsDebug(dispatch: WsTransportDispatch, line: string): void {
	dispatch({ type: "APPEND_DEBUG", line });
}

function upsertPushChatSummary(
	dispatch: WsTransportDispatch,
	event: AgentEvent,
): void {
	const chatPatch = toChatPatchFromPushEvent(event);
	if (!chatPatch) {
		return;
	}
	dispatch({ type: "UPSERT_CHAT", chat: chatPatch });
}

function syncAgentUnreadCountFromPush(
	dispatch: WsTransportDispatch,
	stateRef: { current: AppState },
	event: AgentEvent,
): void {
	const raw = event as Record<string, unknown>;
	const agentKey = String(event.agentKey || "").trim();
	const agentUnreadCount = Number(raw.agentUnreadCount);
	if (!agentKey || !Number.isFinite(agentUnreadCount) || agentUnreadCount < 0) {
		return;
	}

	const nextAgents = upsertAgentUnreadCount(
		stateRef.current.agents,
		agentKey,
		agentUnreadCount,
	);
	if (nextAgents === stateRef.current.agents) {
		return;
	}
	dispatch({ type: "SET_AGENTS", agents: nextAgents });
}

function isTerminalPushForSession(
	session: RunSession | null | undefined,
	chatId: string,
	runId: string,
): boolean {
	if (!session) {
		return false;
	}
	const sessionRunId = String(session.runId || "").trim();
	if (sessionRunId !== runId) {
		return false;
	}
	const sessionChatId = String(session.chatId || "").trim();
	return !sessionChatId || sessionChatId === chatId;
}

function syncCurrentTerminalPushObservation(
	options: Pick<
		ConversationPushHandlerOptions,
		| "dispatch"
		| "stateRef"
		| "querySessionsRef"
		| "activeQuerySessionRequestIdRef"
		| "activeAttachRef"
	>,
	chatId: string,
	runId: string,
): void {
	const currentChatId = String(options.stateRef.current.chatId || "").trim();
	if (!chatId || !runId) return;
	if (currentChatId !== chatId) {
		// A push may be the only terminal signal after leaving a chat. Retire
		// its streaming flag without clearing the visible run or its controller.
		for (const session of options.querySessionsRef?.current.values() ?? []) {
			if (session.chatId === chatId && session.runId === runId) {
				session.streaming = false;
				session.abortController = null;
			}
		}
		return;
	}

	const currentActiveRun = options.stateRef.current.currentChatActiveRun;
	const mainRuntime = resolveMainChatRuntime(
		options.stateRef,
		options.activeQuerySessionRequestIdRef,
		options.querySessionsRef,
	);
	const matchesActiveRun =
		currentActiveRun?.runId === runId &&
		currentActiveRun.chatId === chatId;
	const matchesActiveSession = isTerminalPushForSession(
		mainRuntime.session,
		chatId,
		runId,
	);
	const currentAttach = options.activeAttachRef?.current || null;
	const matchesActiveAttach =
		currentAttach?.runId === runId &&
		currentAttach.chatId === chatId;

	if (
		!matchesActiveRun &&
		!matchesActiveSession &&
		!matchesActiveAttach
	) {
		return;
	}

	// A fast Run can finish before its attach replay reaches this connection.
	// The global Push updates Run facts; the accepted stream owns its remaining
	// events and releases the observation on its own completion.
	if (matchesActiveAttach && mainRuntime.session?.observationSource === "attach" && mainRuntime.session.streaming) {
		return;
	}

	if (options.querySessionsRef) {
		for (const session of options.querySessionsRef.current.values()) {
			if (isTerminalPushForSession(session, chatId, runId)) {
				session.streaming = false;
				session.abortController = null;
			}
		}
	}

	if (matchesActiveAttach && options.activeAttachRef) {
		currentAttach.abort();
		options.activeAttachRef.current = null;
	}

	options.dispatch({ type: "SET_STREAMING", streaming: false });
	options.dispatch({ type: "SET_ABORT_CONTROLLER", controller: null });
	dispatchRunAttachDebugEvent(options.dispatch, {
		stage: "runObservationReleased",
		chatId,
		runId,
		reason: "terminal_push",
		...readRunAttachDebugSnapshot({
			state: options.stateRef.current,
			querySessionsRef: options.querySessionsRef,
			activeQuerySessionRequestIdRef: options.activeQuerySessionRequestIdRef,
			activeAttachRef: options.activeAttachRef,
		}),
	});
}

type ActiveAttachState = {
	requestId: string;
	runId: string;
	chatId: string;
	agentKey: string;
	owner: RunOwner;
	controller: AbortController;
	abort: () => void;
};

type DetachRunDetail = {
	chatId?: unknown;
	runId?: unknown;
	agentKey?: unknown;

	owner?: RunOwner;
	reason?: unknown;
};

interface RequestWsDetachRunOptions {
	dispatch: WsTransportDispatch;
	stateRef: { current: AppState };
	querySessionsRef: { current: Map<string, LiveQuerySession> };
	activeQuerySessionRequestIdRef: { current: string };
	logMissing?: boolean;
	activeAttachRef?: { current: ActiveAttachState | null };
}

function resolveAttachOwner(
	state: AppState,
	chatId: string,
	runId: string,
	detail?: Record<string, unknown>,
): RunOwner | null {
	const runOwner = toRunOwner({
		agentKey: resolveRunAgentKey({
			runId,
			runAgentById: state.runAgentById,
			routingAgentKey: state.currentRunAgentKey,
			chatId,
			chatAgentById: state.chatAgentById,
			chats: state.chats,
		}),
	});
	return resolveRunOwner({
		chatId,
		chats: state.chats,
		currentRunOwner: runOwner,
		eventIdentity: {  agentKey: detail?.agentKey },
	});
}

function resolveDetachRunTarget(
	options: RequestWsDetachRunOptions,
	detail: DetachRunDetail = {},
): { chatId: string; runId: string; owner: RunOwner } | null {
	const state = options.stateRef.current;
	const activeRequestId = toText(options.activeQuerySessionRequestIdRef.current);
	const session = activeRequestId
		? options.querySessionsRef.current.get(activeRequestId) || null
		: null;
	const chatId =
		toText(detail.chatId)
		|| toText(session?.chatId)
		|| toText(state.chatId);
	const runId =
		toText(detail.runId)
		|| toText(session?.runId)
		|| toText(state.runId);
	if (!runId) {
		return null;
	}
	const owner = resolveRunOwner({
		chatId,
		chats: state.chats,
		currentRunOwner: detail.owner || toRunOwner({
			agentKey: resolveRunAgentKey({
				runId,
				runAgentById: state.runAgentById,
				routingAgentKey: state.currentRunAgentKey,
				chatId,
				chatAgentById: state.chatAgentById,
				chats: state.chats,
			}),
		}),
		sessionOwner: session?.owner,
		eventIdentity: {  agentKey: detail.agentKey || session?.agentKey },
	});
	if (!owner) {
		return null;
	}
	return {
		chatId,
		runId,
		owner,
	};
}

function requestWsDetachRun(
	options: RequestWsDetachRunOptions,
	detail: DetachRunDetail = {},
): void {
	const target = resolveDetachRunTarget(options, detail);
	if (!target) {
		if (options.logMissing) {
			appendWsDebug(
				options.dispatch,
			`[ws detach] skipped: missing runId or owner (chatId=${toText(detail.chatId) || "-"})`,
			);
		}
		return;
	}
	let detached = false;
	for (const session of options.querySessionsRef.current.values()) {
		if (
			String(session.runId || "").trim() === target.runId
			&& (!target.chatId || String(session.chatId || "").trim() === target.chatId)
		) {
			session.abortController?.abort();
			session.streaming = false;
			session.abortController = null;
			if (options.activeQuerySessionRequestIdRef.current === session.requestId) {
				options.activeQuerySessionRequestIdRef.current = "";
				options.dispatch({ type: "SET_STREAMING", streaming: false });
				options.dispatch({ type: "SET_ABORT_CONTROLLER", controller: null });
			}
			detached = true;
		}
	}
	const activeAttach = options.activeAttachRef?.current;
	if (
		activeAttach?.runId === target.runId
		&& (!target.chatId || activeAttach.chatId === target.chatId)
	) {
		activeAttach.abort();
		// Release local ownership synchronously; remote detach can finish after
		// the next snapshot/attach. Its completion must not retire the new one.
		if (options.activeAttachRef) options.activeAttachRef.current = null;
		detached = true;
	}
	if (!detached && options.logMissing) {
		appendWsDebug(
			options.dispatch,
			`[run detach] skipped: no local execution (runId=${target.runId})`,
		);
	}
}

interface RegisterAttachRunListenerOptions {
	dispatch: WsTransportDispatch;
	stateRef: { current: AppState };
	handleEvent: (event: AgentEvent) => void;
	activeAttachRef: { current: ActiveAttachState | null };
	querySessionsRef: { current: Map<string, LiveQuerySession> };
	chatQuerySessionIndexRef: { current: Map<string, string> };
	activeQuerySessionRequestIdRef: { current: string };
	runs: RunTransport;
	cursorRecovery?: Pick<AttachCursorRecovery, "expired">;
}

function isAttachTerminalRunEventType(type: string): boolean {
	return type === "run.error" || type === "run.complete" || type === "run.cancel";
}

function bindAttachSessionIdentity(session: LiveQuerySession, event: AgentEvent): void {
	const nextChatId = toText(event.chatId);
	if (nextChatId) {
		session.chatId = nextChatId;
	}
	const nextRunId = toText(event.runId);
	if (nextRunId) {
		session.runId = nextRunId;
	}
	const nextAgentKey = toText(event.agentKey);
	if (nextAgentKey) {
		session.agentKey = nextAgentKey;
	}


}

export function registerAttachRunListener(
	options: RegisterAttachRunListenerOptions,
): () => void {

	const cleanupActiveAttach = (requestId: string) => {
		if (options.activeAttachRef.current?.requestId !== requestId) {
			return;
		}
		const session = options.querySessionsRef.current.get(requestId);
		if (session) {
			session.streaming = false;
			session.abortController = null;
		}
		if (options.activeQuerySessionRequestIdRef.current === requestId) {
			options.activeQuerySessionRequestIdRef.current = "";
			options.dispatch({ type: "SET_STREAMING", streaming: false });
			options.dispatch({ type: "SET_ABORT_CONTROLLER", controller: null });
		}
		options.activeAttachRef.current = null;
	};

	const handler = (event: Event) => {
		const detail = (event as CustomEvent).detail as Record<string, unknown> | undefined;
		const runId = String(detail?.runId || "").trim();
		const chatId = String(detail?.chatId || "").trim();
		const owner = resolveAttachOwner(options.stateRef.current, chatId, runId, detail);
		const agentKey = owner?.kind === "agent" ? owner.agentKey : "";
		const lastSeqRaw = Number(detail?.lastSeq ?? 0);
		const lastSeq = Number.isFinite(lastSeqRaw) && lastSeqRaw >= 0 ? lastSeqRaw : 0;
		if (!runId || !chatId) {
			dispatchRunAttachDebugEvent(options.dispatch, {
				stage: "attachRunIgnored",
				chatId,
				runId,
				agentKey,
				reason: "missing_identity",
				...readRunAttachDebugSnapshot({
					state: options.stateRef.current,
					querySessionsRef: options.querySessionsRef,
					activeQuerySessionRequestIdRef: options.activeQuerySessionRequestIdRef,
					activeAttachRef: options.activeAttachRef,
				}),
			});
			return;
		}
		if (!owner) {
			options.dispatch({
				type: "APPEND_DEBUG",
				line: `[ws attach] skipped: missing owner (chatId=${chatId}, runId=${runId})`,
			});
			dispatchRunAttachDebugEvent(options.dispatch, {
				stage: "attachRunIgnored",
				chatId,
				runId,
				agentKey,
				reason: "missing_owner",
				...readRunAttachDebugSnapshot({
					state: options.stateRef.current,
					querySessionsRef: options.querySessionsRef,
					activeQuerySessionRequestIdRef: options.activeQuerySessionRequestIdRef,
					activeAttachRef: options.activeAttachRef,
				}),
			});
			return;
		}
		if (isRunObservedByLiveQuerySession({
			chatId,
			runId,
			owner,
			querySessions: options.querySessionsRef,
		})) {
			dispatchRunAttachDebugEvent(options.dispatch, {
				stage: "attachRunIgnored",
				chatId,
				runId,
				agentKey,
				reason: "live_query_observing",
				...readRunAttachDebugSnapshot({
					state: options.stateRef.current,
					querySessionsRef: options.querySessionsRef,
					activeQuerySessionRequestIdRef: options.activeQuerySessionRequestIdRef,
					activeAttachRef: options.activeAttachRef,
				}),
			});
			return;
		}
		const current = options.activeAttachRef.current;
		if (current && current.runId === runId && current.chatId === chatId && sameRunOwner(current.owner, owner)) {
			dispatchRunAttachDebugEvent(options.dispatch, {
				stage: "attachRunIgnored",
				chatId,
				runId,
				agentKey,
				reason: "duplicate_observe_local",
				...readRunAttachDebugSnapshot({
					state: options.stateRef.current,
					querySessionsRef: options.querySessionsRef,
					activeQuerySessionRequestIdRef: options.activeQuerySessionRequestIdRef,
					activeAttachRef: options.activeAttachRef,
				}),
			});
			return;
		}

		current?.abort();

		const controller = new AbortController();
		let session: LiveQuerySession | null = null;
		const attachHandleEvent = (attachedEvent: AgentEvent) => {
			if (attachedEvent.type === "request.steer" && (attachedEvent.chatId !== chatId || attachedEvent.runId !== runId)) return;
			if (session) {
				session.bufferedEvents.push(attachedEvent);
				bindAttachSessionIdentity(session, attachedEvent);
				if (isAttachTerminalRunEventType(toText(attachedEvent.type))) {
					options.dispatch({ type: "MARK_STEER_RUN_FINISHED", chatId: session.chatId, runId: session.runId });
					session.streaming = false;
					session.abortController = null;
				}
				if (session.chatId) {
					options.chatQuerySessionIndexRef.current.set(
						session.chatId,
						session.requestId,
					);
				}
			}
			// A retained attach may outlive its visible chat, including a switch
			// to a blank composer where the event sink has no chatId filter.
			if (options.activeQuerySessionRequestIdRef.current !== requestId) {
				const backgroundEvent = { ...attachedEvent, chatId, runId };
				const confirmation = readSteerConfirmation(backgroundEvent);
				if (confirmation) options.dispatch({ type: "CONFIRM_PENDING_STEER", ...confirmation });
				if (isAttachTerminalRunEventType(toText(attachedEvent.type))) {
					upsertPushChatSummary(options.dispatch, backgroundEvent);
				}
				return;
			}
			options.handleEvent(attachedEvent);
		};
		const requestId = createWsFrameId("wsstream");
		session = createLiveQuerySession({
			requestId,
			observationSource: "attach",
			chatId,
			owner,
		});
		session.runId = runId;
		session.agentKey = agentKey;

		session.streaming = true;
		session.abortController = controller;

		dispatchRunAttachDebugEvent(options.dispatch, {
			stage: "attachRunRequested",
			chatId,
			runId,
			agentKey,
			...readRunAttachDebugSnapshot({
				state: options.stateRef.current,
				querySessionsRef: options.querySessionsRef,
				activeQuerySessionRequestIdRef: options.activeQuerySessionRequestIdRef,
				activeAttachRef: options.activeAttachRef,
			}),
			activeRequestId: requestId,
			activeSessionRunId: runId,
			activeSessionStreaming: true,
			activeAttachRunId: runId,
		});
		const execution = options.runs.subscribe({
			requestId,
			chatId,
			runId,
			owner,
			lastSeq,
			signal: controller.signal,
			onEvent: attachHandleEvent,
		});
		void execution.identity.catch(() => cleanupActiveAttach(requestId));
		void execution.completion.then((completion) => {
			// identity.catch may already have cleared this attach; only a newer one supersedes it.
			const active = options.activeAttachRef.current;
			const superseded = Boolean(active && active.requestId !== requestId);
			cleanupActiveAttach(requestId);
			// Platform no longer retains the cursor; the Run itself keeps going.
			if (!superseded && completion.reason === "error" && isAttachCursorExpired(completion.error)) {
				options.cursorRecovery?.expired(chatId, runId);
			}
		});

		options.querySessionsRef.current.set(requestId, session);
		options.chatQuerySessionIndexRef.current.set(chatId, requestId);
		options.activeQuerySessionRequestIdRef.current = requestId;
		options.activeAttachRef.current = {
			requestId,
			runId,
			chatId,
			agentKey,
			owner,
			controller,
			abort: () => {
				void execution.detach();
				controller.abort();
			},
		};
		options.dispatch({ type: "SET_RUN_ID", runId });
		if (owner.kind === "agent") {
			options.dispatch({ type: "SET_RUN_AGENT_BY_ID", runId, agentKey });
			options.dispatch({ type: "SET_CURRENT_RUN_AGENT_KEY", agentKey });
		}
		options.dispatch({ type: "SET_REQUEST_ID", requestId });
		options.dispatch({ type: "SET_STREAMING", streaming: true });
		options.dispatch({ type: "SET_ABORT_CONTROLLER", controller });
	};

	if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
		window.addEventListener("agent:attach-run", handler);
	}

	return () => {
		if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
			window.removeEventListener("agent:attach-run", handler);
		}
		options.activeAttachRef.current?.abort();
		options.activeAttachRef.current = null;
	};
}

export function registerDetachRunListener(
	options: RequestWsDetachRunOptions,
): () => void {
	const handler = (event: Event) => {
		const detail = (event as CustomEvent).detail as DetachRunDetail | undefined;
		requestWsDetachRun(options, detail || {});
	};

	if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
		window.addEventListener(AGENT_DETACH_RUN_EVENT, handler);
	}

	return () => {
		if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
			window.removeEventListener(AGENT_DETACH_RUN_EVENT, handler);
		}
	};
}

/**
 * A chat-level `awaiting.asking` Push never builds the Composer card by itself:
 * the run stream owns the actionable state. When the current Chat is not
 * attached to the asking Run (or an earlier attach missed the ask), reload the
 * authoritative Chat so replay + reconciliation can restore the card.
 */
function requestAwaitingReconcileForPush(
	options: ConversationPushHandlerOptions,
	event: AgentEvent,
	eventChatId: string,
): void {
	const awaitingId = toText((event as Record<string, unknown>).awaitingId);
	if (!awaitingId || !options.requestAwaitingReconcile) {
		return;
	}
	const state = options.stateRef.current;
	if (toText(state.chatId) !== eventChatId || isChatTransitionPending(state.chatTransition)) {
		return;
	}
	const runId = toText(event.runId);
	const hasAwaiting = (Boolean(state.activeAwaiting)
		&& (state.activeAwaiting?.awaitingId === awaitingId
			|| Boolean(runId) && state.activeAwaiting?.runId === runId))
		|| (state.pendingAwaitings ?? []).some((item) => item.awaitingId === awaitingId);
	if (hasAwaiting) {
		return;
	}
	const attach = options.activeAttachRef?.current;
	if (attach?.chatId === eventChatId && (!runId || attach.runId === runId)) {
		return;
	}
	options.requestAwaitingReconcile(eventChatId, awaitingId);
}

export function createConversationPushHandler(
	options: ConversationPushHandlerOptions,
): (frame: WsPushFrame) => void {
	return (frame) => {
		const wireType = readPushWireType(frame);
		if (wireType === "group.changed" || wireType === "group.reply_failed") {
			if (typeof window !== "undefined") {
				const name = wireType === "group.changed" ? "agent:group-changed" : "agent:group-reply-failed";
				window.dispatchEvent(new CustomEvent(name, { detail: frame.data }));
			}
			return;
		}
		if (wireType === "chat.awaiting" || wireType === "group.session") {
			return;
		}
		const liveEvent = toPushEvent(frame);

		if (!hasValidRequiredPushTime(wireType, liveEvent, frame)) {
			appendWsDebug(
				options.dispatch,
				`[time_contract_violation] ignored WebSocket push ${wireType || String(liveEvent.type || "unknown")} without valid epoch_ms_int64 time`,
			);
			if (
				typeof window !== "undefined" &&
				typeof window.dispatchEvent === "function" &&
				typeof CustomEvent === "function"
			) {
				window.dispatchEvent(new CustomEvent("agent:refresh-worker-data"));
			}
			return;
		}
		markDebugEventHidden(liveEvent);
		const type = String(liveEvent.type || "");
		const currentChatId = String(options.stateRef.current.chatId || "").trim();
		const eventChatId = String(liveEvent.chatId || "").trim();
		const current = type === "chat.read" || type === "chat.unread"
			? options.stateRef.current.chats.find(chat => chat.chatId === eventChatId)
				?? options.stateRef.current.agents.find(agent => agent.primaryChat?.chatId === eventChatId)?.primaryChat
			: undefined;
		if (type === "chat.unread" && liveEvent.manual === true) {
			const manualUnreadAt = Number(liveEvent.createdAt);
			const lastRunId = String(liveEvent.lastRunId || "");
			if (!eventChatId || !lastRunId || !manualUnreadAt || liveEvent.readRunId !== "" ||
				(current?.lastRunId && current.lastRunId !== lastRunId) ||
				(current?.read?.readAt ?? 0) > manualUnreadAt ||
				(current?.read?.manualUnreadAt ?? 0) >= manualUnreadAt) return;
			options.dispatch({ type: "UPSERT_CHAT", chat: {
				chatId: eventChatId, lastRunId, agentKey: liveEvent.agentKey,
				read: { isRead: false, manualUnreadAt },
			} });
			syncAgentUnreadCountFromPush(options.dispatch, options.stateRef, liveEvent);
			return;
		}
		if (type === "chat.read" && current?.read && (
			Number(liveEvent.readAt) <= (current.read.manualUnreadAt ?? 0) ||
			Number(liveEvent.readAt) < (current.read.readAt ?? 0)
		)) return;
		// A Link peer can first publish a Chat on rename, run start or a read
		// update. Apply its public row before the usual incremental handler.
		const row = liveEvent.summary;
		if (type !== "archive.restored" && typeof liveEvent.deviceId === "string" &&
			eventChatId.startsWith(`~${liveEvent.deviceId}~`) && isObjectRecord(row) && row.chatId === eventChatId) {
			options.dispatch({ type: "UPSERT_CHAT", chat: { ...row, chatId: eventChatId } });
		}

		if (type === "heartbeat") {
			return;
		}

		if (type === "live.connected") {
			appendWsDebug(
				options.dispatch,
				"[live] Connected to relay live stream via WebSocket push",
			);
			return;
		}

		if (type === "agents.changed" || type === "chats.order.changed" || type === "chat.primary.changed") {
			invalidateChatNavigationCache();
			if (typeof window !== "undefined") {
				window.dispatchEvent(new CustomEvent("agent:refresh-worker-data"));
			}
			return;
		}

		if (type === "chat.created") {
			upsertPushChatSummary(options.dispatch, liveEvent);
			return;
		}

		if (type === "chat.renamed") {
			const chatId = String(liveEvent.chatId || "").trim();
			const chatName = String(liveEvent.chatName || "").trim();
			if (chatId && chatName) {
				options.dispatch({ type: "CHAT_RENAMED", chatId, chatName });
			}
			return;
		}

		if (type === "chat.read" || type === "chat.unread") {
			upsertPushChatSummary(options.dispatch, liveEvent);
			syncAgentUnreadCountFromPush(options.dispatch, options.stateRef, liveEvent);
			return;
		}

		if (type === "chat.read_all") {
			const agentKey = String(liveEvent.agentKey || "").trim();
			if (agentKey) {
				options.dispatch({ type: "MARK_AGENT_CHATS_READ", agentKey });
			}
			return;
		}

		if (type === "chat.deleted") {
			if (typeof window !== "undefined") {
				window.dispatchEvent(new CustomEvent("agent:refresh-worker-data"));
			}
			const deletedChatId = String(liveEvent.chatId || "").trim();
			if (deletedChatId) {
				options.dispatch({ type: "CHAT_DELETED", chatId: deletedChatId });
				if (deletedChatId === currentChatId) {
					options.dispatch({ type: "SET_CHAT_ID", chatId: "" });
					options.dispatch({ type: "SET_RUN_ID", runId: "" });
					options.dispatch({ type: "RESET_ACTIVE_CONVERSATION" });
					window.dispatchEvent(new CustomEvent("agent:reset-event-cache"));
				}
			}
			return;
		}

		if (type === "chat.archived") {
			if (typeof window !== "undefined") {
				window.dispatchEvent(new CustomEvent("agent:refresh-worker-data"));
			}
			const archivedChatId = String(liveEvent.chatId || "").trim();
			if (archivedChatId) {
				options.dispatch({ type: "CHAT_ARCHIVED", chatId: archivedChatId });
				if (archivedChatId === currentChatId) {
					options.dispatch({ type: "SET_CHAT_ID", chatId: "" });
					options.dispatch({ type: "SET_RUN_ID", runId: "" });
					options.dispatch({ type: "RESET_ACTIVE_CONVERSATION" });
					window.dispatchEvent(new CustomEvent("agent:reset-event-cache"));
				}
			}
			return;
		}

		if (type === "archive.restored") {
			const summary = isObjectRecord(liveEvent.summary)
				? (liveEvent.summary as Partial<Chat> & Pick<Chat, "chatId">)
				: null;
			if (summary?.chatId) {
				options.dispatch({ type: "UPSERT_CHAT", chat: summary });
				window.dispatchEvent(new CustomEvent("agent:refresh-worker-data"));
			}
			return;
		}

		if (type === "mail.updated") {
			window.dispatchEvent(new CustomEvent("agent:mail-updated", { detail: liveEvent }));
			return;
		}

		if (type === "chat.updated") {
			const model = liveEvent.model;
			const accessLevel = toConcreteAccessLevel(liveEvent.accessLevel);
			if (eventChatId && accessLevel) {
				options.dispatch({
					type: "SET_COMPOSER_ACCESS_LEVEL",
					target: { scope: resolveStorageIdentity(options.stateRef.current.accessToken), chatId: eventChatId, agentKey: "" },
					value: accessLevel,
				});
			}
			if (eventChatId && isObjectRecord(model)) {
				const { key, reasoningEffort } = normalizeModelOptions(model);
				if (key && reasoningEffort && (model.keyLocked === undefined || typeof model.keyLocked === "boolean")) {
					options.dispatch({
						type: "SYNC_COMPOSER_MODEL",
						chatId: eventChatId,
						value: { key, reasoningEffort, keyLocked: model.keyLocked === true },
					});
				}
			}
			// Preference updates may arrive together or separately, without a new message.
			if ((model !== undefined || liveEvent.accessLevel !== undefined)
				&& !liveEvent.lastRunId && liveEvent.lastRunContent === undefined) return;
			upsertPushChatSummary(options.dispatch, liveEvent);
			syncAgentUnreadCountFromPush(options.dispatch, options.stateRef, liveEvent);
			return;
		}

		if (type === "run.start") {
			upsertPushChatSummary(options.dispatch, liveEvent);
			const runId = String(liveEvent.runId || "").trim();
			const owner = resolveRunOwner({
				chatId: eventChatId,
				chats: options.stateRef.current.chats,
				eventIdentity: {

					agentKey: liveEvent.agentKey,
				},
			});
			const agentKey = owner?.kind === "agent" ? owner.agentKey : "";
			dispatchRunAttachDebugEvent(options.dispatch, {
				stage: "runStartedCandidate",
				chatId: eventChatId,
				runId,
				agentKey,
				...readRunAttachDebugSnapshot({
					state: options.stateRef.current,
					querySessionsRef: options.querySessionsRef,
					activeQuerySessionRequestIdRef: options.activeQuerySessionRequestIdRef,
					activeAttachRef: options.activeAttachRef,
				}),
			});
			if (owner) {
				dispatchRunStartedPushEvent({
					chatId: eventChatId,
					runId,
					agentKey,
					owner,
					lastSeq: 0,
				});
			}
			return;
		}

		if (type === "run.complete" || type === "run.error" || type === "run.cancel") {
			// 将仍处于 running 状态的 PlanRuntime 标记为 completed
			for (const [taskId, runtime] of options.stateRef.current.planRuntimeByTaskId) {
				if (runtime.status === "running") {
					options.dispatch({
						type: "SET_PLAN_RUNTIME",
						taskId,
						runtime: {
							status: "completed",
							updatedAt: liveEvent.timestamp ?? Date.now(),
							error: "",
						},
					});
				}
			}

			upsertPushChatSummary(options.dispatch, liveEvent);
			const currentActiveRun = options.stateRef.current.currentChatActiveRun;
			const runId = String(liveEvent.runId || "").trim();
			if (eventChatId && runId) {
				options.dispatch({ type: "MARK_STEER_RUN_FINISHED", chatId: eventChatId, runId });
			}
			syncCurrentTerminalPushObservation(
				{
					dispatch: options.dispatch,
					stateRef: options.stateRef,
					querySessionsRef: options.querySessionsRef,
					activeQuerySessionRequestIdRef: options.activeQuerySessionRequestIdRef,
					activeAttachRef: options.activeAttachRef,
				},
				eventChatId,
				runId,
			);
			if (
				currentActiveRun?.runId &&
				currentActiveRun.runId === runId &&
				currentActiveRun.chatId === eventChatId
			) {
				options.dispatch({ type: "SET_CURRENT_CHAT_ACTIVE_RUN", activeRun: null });
			}
			return;
		}

		const isAwaitingPushEvent =
			isAwaitingAskPushEvent(type) || isAwaitingAnswerPushEvent(type);
		if (isAwaitingPushEvent) {
			upsertPushChatSummary(options.dispatch, liveEvent);
			if (isAwaitingAskPushEvent(type) && eventChatId) {
				// The Run asking means its earlier steps are persisted, so a pending
				// cursor recovery can now load a cursor Platform still retains.
				options.cursorRecovery?.nudge(eventChatId);
				requestAwaitingReconcileForPush(options, liveEvent, eventChatId);
			}
			return;
		}

		const mainRuntime = resolveMainChatRuntime(
			options.stateRef,
			options.activeQuerySessionRequestIdRef,
			options.querySessionsRef,
		);
		if (mainRuntime.streaming) {
			return;
		}

		if (currentChatId && eventChatId && eventChatId !== currentChatId) {
			return;
		}

		options.handleEvent(liveEvent);
	};
}

export function refreshCurrentChatAfterWsReconnect(state: AppState): void {
	// A Chat whose load failed while disconnected is retried like its retry button.
	const failedTargetChatId = state.chatTransition?.phase === "error"
		? String(state.chatTransition.targetChatId || "").trim()
		: "";
	const chatId = failedTargetChatId || String(state.chatId || "").trim();
	// Idle Chats also need to drop stale preferences after a Platform restart.
	if (
		!chatId
		|| typeof window === "undefined"
		|| typeof window.dispatchEvent !== "function"
		|| typeof CustomEvent !== "function"
	) {
		return;
	}
	window.dispatchEvent(new CustomEvent("agent:load-chat", {
		detail: { chatId, backgroundRefresh: true },
	}));
}

export function useConversationWsRuntime(options: {
	onAgentEvent: AgentEventSink;
}): void {
	const {
		dispatch,
		stateRef,
		querySessionsRef,
		chatQuerySessionIndexRef,
		activeQuerySessionRequestIdRef,
	} = useAppContext();
	const handleEventRef = useRef(options.onAgentEvent);
	const activeAttachRef = useRef<ActiveAttachState | null>(null);
	const runs = useRunTransport();

	useEffect(() => {
		handleEventRef.current = options.onAgentEvent;
	}, [options.onAgentEvent]);

	const stableHandleEvent = useCallback((event: AgentEvent) => {
		handleEventRef.current(event);
	}, []);

	const cursorRecovery = useMemo(() => createAttachCursorRecovery({
		reload: (chatId) => window.dispatchEvent(new CustomEvent("agent:load-chat", {
			detail: { chatId, forceReload: true, focusComposerOnComplete: false },
		})),
		isCurrentChat: (chatId) => String(stateRef.current.chatId || "").trim() === chatId,
	}), [stateRef]);
	useEffect(() => () => cursorRecovery.cancel(), [cursorRecovery]);

	const awaitingReconcileRequestedRef = useRef<Set<string>>(new Set());
	const requestAwaitingReconcile = useCallback((chatId: string, awaitingId: string) => {
		const key = `${chatId}#${awaitingId}`;
		if (awaitingReconcileRequestedRef.current.has(key)) return;
		awaitingReconcileRequestedRef.current.add(key);
		window.dispatchEvent(new CustomEvent("agent:load-chat", {
			detail: { chatId, forceReload: true, focusComposerOnComplete: false },
		}));
	}, []);

	const handlePush = useMemo(() => createConversationPushHandler({
		dispatch,
		stateRef,
		querySessionsRef,
		activeQuerySessionRequestIdRef,
		activeAttachRef,
		handleEvent: stableHandleEvent,
		cursorRecovery,
		requestAwaitingReconcile,
	}), [
		activeQuerySessionRequestIdRef,
		cursorRecovery,
		dispatch,
		querySessionsRef,
		requestAwaitingReconcile,
		stableHandleEvent,
		stateRef,
	]);

	const handleReconnect = useCallback((currentState: AppState) => {
		invalidateChatNavigationCache();
		window.dispatchEvent(new CustomEvent("agent:refresh-worker-data"));
		refreshCurrentChatAfterWsReconnect(currentState);
	}, []);
	useChatNotificationRuntime({
		dispatch,
		stateRef,
		onPush: handlePush,
		onReconnect: handleReconnect,
	});

	const registerAttach = useCallback(() => registerAttachRunListener({
			dispatch,
			stateRef,
			handleEvent: stableHandleEvent,
			activeAttachRef,
			querySessionsRef,
			chatQuerySessionIndexRef,
			activeQuerySessionRequestIdRef,
			runs,
			cursorRecovery,
		}), [
		activeQuerySessionRequestIdRef,
		chatQuerySessionIndexRef,
		cursorRecovery,
		dispatch,
		querySessionsRef,
		runs,
		stableHandleEvent,
		stateRef,
	]);

	const registerDetach = useCallback(() => registerDetachRunListener({
		dispatch,
		stateRef,
		querySessionsRef,
		activeQuerySessionRequestIdRef,
		activeAttachRef,
		logMissing: true,
	}), [
		activeQuerySessionRequestIdRef,
		dispatch,
		querySessionsRef,
		stateRef,
	]);

	const detachOnPageHide = useCallback(() => {
		requestWsDetachRun(
			{
				dispatch,
				stateRef,
				querySessionsRef,
				activeQuerySessionRequestIdRef,
				activeAttachRef,
			},
			{ reason: "page_leave" },
		);
	}, [
		activeQuerySessionRequestIdRef,
		dispatch,
		querySessionsRef,
		stateRef,
	]);

	const cleanup = useCallback(() => {
			requestWsDetachRun(
				{
					dispatch,
					stateRef,
					querySessionsRef,
					activeQuerySessionRequestIdRef,
					activeAttachRef,
				},
				{ reason: "transport_cleanup" },
			);
			activeAttachRef.current?.abort();
			activeAttachRef.current = null;
			dispatch({ type: "SET_WS_ERROR_MESSAGE", message: "" });
			dispatch({ type: "SET_WS_STATUS", status: "disconnected" });
	}, [
		dispatch,
		activeQuerySessionRequestIdRef,
		querySessionsRef,
		stateRef,
	]);

	useRunSubscriptionRuntime({
		registerAttach,
		registerDetach,
		detachOnPageHide,
		cleanup,
	});
}
