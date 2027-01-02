import { isRemoteModelMode } from "@/features/runs/lib/modelSelection";
import { initializeRemoteChatModel, setPendingAgentModel, updateComposerModel, syncChatModel } from "@/features/composer/lib/composerModelSelection";
import { composerAccessKey, resolveComposerAccessScope, syncRunAccessLevel, updateComposerAccessLevel } from "@/features/composer/lib/composerAccessLevel";
import { switchRightSidebarChat } from "@/features/viewers/lib/viewerState";
import type { AppAction } from "@/app/state/actions";
import type { AppState } from "@/app/state/types";
import {
	switchComposerChat,
	updateComposerDraft,
} from "@/features/composer/lib/composerState";
import { reduceComposerSteerState } from "@/features/composer/lib/pendingSteers";
import { MAX_DEBUG_LINES, MAX_EVENTS } from "@/app/state/constants";
import { bindRunAgentKey } from "@/features/runs/lib/runAgentIdentity";
import { appendVisibleDebugEvent } from "@/features/events/lib/debugEventDisplay";
import {
	addSetValue,
	removeSetValue,
} from "@/app/state/reducerHelpers";

export function reduceConversationState(
	state: AppState,
	action: AppAction,
): AppState | null {
	switch (action.type) {
		case "BEGIN_CHAT_TRANSITION": {
			if (action.transition.seq <= state.chatLoadSeq) {
				return state;
			}
			return {
				...state,
				chatLoadSeq: action.transition.seq,
				chatTransition: action.transition,
			};
		}
		case "SET_CHAT_TRANSITION_DISPLAY_MODE": {
			const transition = state.chatTransition;
			if (
				!transition ||
				transition.phase === "error" ||
				transition.seq !== action.seq ||
				transition.targetChatId !== action.targetChatId ||
				(transition.displayMode === "background" &&
					action.displayMode === "blocking") ||
				transition.displayMode === action.displayMode
			) {
				return state;
			}
			return {
				...state,
				chatTransition: {
					...transition,
					displayMode: action.displayMode,
				},
			};
		}
		case "ADVANCE_CHAT_TRANSITION": {
			const transition = state.chatTransition;
			if (
				!transition ||
				transition.phase === "error" ||
				transition.phase === "ready" ||
				transition.seq !== action.seq ||
				transition.targetChatId !== action.targetChatId
			) {
				return state;
			}
			return {
				...state,
				chatTransition: {
					...transition,
					phase: action.phase,
					error: "",
				},
			};
		}
		case "FAIL_CHAT_TRANSITION": {
			const transition = state.chatTransition;
			if (
				!transition ||
				transition.seq !== action.seq ||
				transition.targetChatId !== action.targetChatId
			) {
				return state;
			}
			return {
				...state,
				chatTransition: {
					...transition,
					phase: "error",
					error: action.error,
				},
			};
		}
		case "CLEAR_CHAT_TRANSITION":
			return state.chatTransition ? { ...state, chatTransition: null } : state;
		case "SET_CHAT_SURFACE_BLOCKED":
			return state.chatSurfaceBlocked === action.blocked
				? state : { ...state, chatSurfaceBlocked: action.blocked };
		case "REQUEST_CONVERSATION_SCROLL": {
			const id = (state.conversationScrollRequest?.id || 0) + 1;
			return {
				...state,
				conversationScrollRequest: {
					id,
					chatId: String(action.chatId || "").trim(),
					target: "bottom",
					reason: action.reason,
				},
			};
		}
		case "SET_CHAT_ID": {
			const restored = state.planningModeByChatId[action.chatId];
			const currentPlanningMode = state.planningMode;
			const isNewChatId = action.chatId !== state.chatId;
			const activeRunPlanningMode =
				restored === undefined
					? (() => {
							const chat = state.chats.find((c) => c.chatId === action.chatId);
							if (
								chat?.activeRun &&
								typeof chat.activeRun === "object" &&
								!Array.isArray(chat.activeRun)
							) {
								return Boolean(
									(chat.activeRun as Record<string, unknown>).planningMode,
								);
							}
							return false;
						})()
					: false;
			const nextPlanningMode =
				restored !== undefined
					? restored
					: activeRunPlanningMode
						? true
						: currentPlanningMode && isNewChatId
							? true
							: false;
			const nextByChatId =
				restored === undefined && currentPlanningMode && isNewChatId
					? { ...state.planningModeByChatId, [action.chatId]: true }
					: state.planningModeByChatId;

			return {
				...state,
				...switchComposerChat(state, state.chatId, action.chatId),
				...switchRightSidebarChat(state, state.chatId, action.chatId),
				chatId: action.chatId,
				currentChatActiveRun: isNewChatId ? null : state.currentChatActiveRun,
				pendingNewChatAgentKey: action.chatId
					? ""
					: state.pendingNewChatAgentKey,
				planningMode: nextPlanningMode,
				planningModeByChatId: nextByChatId,
				editingMode: isNewChatId ? undefined : state.editingMode,
			};
		}
		case "SET_CURRENT_CHAT_ACTIVE_RUN": {
			const activeRun = action.activeRun;
			if (!activeRun) {
				return { ...state, currentChatActiveRun: null };
			}
			const chatId = String(activeRun.chatId || "").trim();
			const runId = String(activeRun.runId || "").trim();
			if (!chatId || !runId) {
				return { ...state, currentChatActiveRun: null };
			}
			if (state.chatId && state.chatId !== chatId) {
				return state;
			}
			return {
				...state,
				currentChatActiveRun: {
					...activeRun,
					chatId,
					runId,
				},
			};
		}
		case "SET_RUN_ID": {
			const runId = String(action.runId || "").trim();
			return {
				...state,
				runId,
				currentRunAgentKey: runId
					? state.runAgentById.get(runId) || ""
					: "",
			};
		}
		case "SET_RUN_AGENT_BY_ID": {
			const runId = String(action.runId || "").trim();
			const agentKey = String(action.agentKey || "").trim();
			if (!runId || !agentKey) {
				return state;
			}
			const runAgentById = bindRunAgentKey(state.runAgentById, runId, agentKey);
			return {
				...state,
				runAgentById,
				currentRunAgentKey:
					state.runId === runId ? agentKey : state.currentRunAgentKey,
			};
		}
		case "SET_CURRENT_RUN_AGENT_KEY":
			return {
				...state,
				currentRunAgentKey: String(action.agentKey || "").trim(),
			};
		case "SET_REQUEST_ID":
			return { ...state, requestId: action.requestId };
		case "SET_STREAMING":
			return {
				...state,
				streaming: action.streaming,
			};
		case "SET_ABORT_CONTROLLER":
			return { ...state, abortController: action.controller };
		case "PUSH_EVENT": {
			const events =
				state.events.length >= MAX_EVENTS
					? [...state.events.slice(-Math.floor(MAX_EVENTS * 0.8)), action.event]
					: [...state.events, action.event];
			const debugEvents = appendVisibleDebugEvent(
				state.debugEvents,
				action.event,
				MAX_EVENTS,
				events,
				{
					contentNodeById: state.contentNodeById,
					reasoningNodeById: state.reasoningNodeById,
					timelineNodes: state.timelineNodes,
					activeReasoningKey: state.activeReasoningKey,
					runId: state.runId,
				},
			);
			const remote = isRemoteModelMode(state.currentAgent?.mode)
				&& (!action.event.chatId || action.event.chatId === state.chatId)
				&& ["request.query", "run.start", "usage.snapshot"].includes(action.event.type);
			return { ...(remote
				? initializeRemoteChatModel(state, resolveComposerAccessScope(state.accessToken), state.chatId, events)
				: state), events, debugEvents };
		}
		case "CLEAR_EVENTS":
			return {
				...state,
				events: [],
				debugEvents: [],
				timelineOrder: [],
				timelineNodes: new Map(),
				timelineCounter: 0,
				contentNodeById: new Map(),
				reasoningNodeById: new Map(),
				toolNodeById: new Map(),
				toolStates: new Map(),
				taskItemsById: new Map(),
				activeTaskIds: new Set(),
				activeReasoningKey: "",
				activeFrontendTool: null,
				activeAwaiting: null,
				pendingAwaitings: [],
			};
		case "APPEND_DEBUG": {
			const debugLines =
				state.debugLines.length >= MAX_DEBUG_LINES
					? [
							...state.debugLines.slice(-Math.floor(MAX_DEBUG_LINES * 0.8)),
							action.line,
						]
					: [...state.debugLines, action.line];
			return { ...state, debugLines };
		}
		case "CLEAR_DEBUG":
			return { ...state, debugLines: [] };
		case "SYNC_COMPOSER_MODEL": {
			const target = { scope: resolveComposerAccessScope(state.accessToken), chatId: action.chatId, agentKey: "" };
			// A push or a confirmed edit may have replaced this Chat's model while detail was loading.
			const expected = action.ifUnchanged;
			if (expected) {
				const key = composerAccessKey(target);
				if (expected.scope !== target.scope || expected.models[key] !== state.modelByChatId[key]) return state;
			}
			return syncChatModel(state, target, action.value);
		}
		case "SET_COMPOSER_MODEL":
			return updateComposerModel(state, action.target, action.value, action.initializeOnly);
		case "SET_PENDING_AGENT_MODEL":
			return setPendingAgentModel(state, action.target, action.value);
		case "SET_COMPOSER_ACCESS_LEVEL": {
			if (action.ifUnchanged) {
				const key = composerAccessKey(action.target);
				if (action.target.scope !== resolveComposerAccessScope(state.accessToken)
					|| action.ifUnchanged[key] !== state.accessLevelByChatId[key]) return state;
			}
			return { ...state, ...updateComposerAccessLevel(state, action.target, action.value) };
		}
		case "SYNC_COMPOSER_ACCESS_LEVEL": {
			const scope = resolveComposerAccessScope(state.accessToken);
			if (action.scope !== undefined && action.scope !== scope) return state;
			return syncRunAccessLevel(state, {
				scope,
				chatId: action.chatId,
				snapshot: action.snapshot,
				chatAccessUpdated: action.chatAccessUpdated,
			});
		}
		case "SET_COMPOSER_DRAFT": {
			return {
				...state,
				...updateComposerDraft(state, state.chatId, action.draft),
				literalNewChatDraft: state.chatId
					? state.literalNewChatDraft
					: action.literal ?? (Boolean(action.draft) && state.literalNewChatDraft),
			};
		}
		case "MARK_STEER_RUN_FINISHED":
		case "BIND_QUEUED_STEERS":
		case "CLAIM_PENDING_STEER":
		case "ENQUEUE_PENDING_STEER":
		case "UPDATE_PENDING_STEER_STATUS":
		case "CONFIRM_PENDING_STEER":
		case "SET_PENDING_STEER_ERROR":
		case "SET_RESTORED_STEER_REFERENCES":
		case "RESTORE_PENDING_STEER":
		case "CLEAR_PENDING_STEERS": {
			const updates = reduceComposerSteerState(state, action, state.chatId || "");
			return updates ? { ...state, ...updates } : state;
		}
		case "SET_RUN_DOWNVOTED":
			return {
				...state,
				downvotedRunKeys: action.downvoted
					? addSetValue(state.downvotedRunKeys, action.runKey)
					: removeSetValue(state.downvotedRunKeys, action.runKey),
			};
		default:
			return null;
	}
}
