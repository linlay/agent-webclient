import { createInitialComposerModelState, type ComposerChatModelInput, type ComposerModelState } from "./composerModelSelection";
import type { QueryModelOverride, QueryAccessLevel } from "@/shared/data";
import { restoreComposerAccessLevels, type ComposerAccessState, type ComposerAccessTarget } from "./composerAccessLevel";
import type { RunAccessLevelSnapshot } from "@/features/runs/lib/accessLevel";
import type { Agent } from "@/features/agents/lib/agentState";

export interface ComposerRequiredSkill {
  id: string;
  label: string;
  /** UI selection origin only; requests still use the concrete skill ID. */
  selectedViaPackageId?: string;
}

export interface PendingSteer {
  steerId: string;
  message: string;
  requestId: string;
  runId: string;
  createdAt: number;
  status: "queued" | "sending";
  /** A confirmed end survives chat switches. The tail waits for the next query identity. */
  continuation?: "ready" | "claimed";
  submissionError?: string;
  references?: unknown[];
}

export interface PendingSteerTarget {
  steerId: string;
  chatId?: string;
  runId?: string;
}

export type ComposerSteerAction =
  | { type: "SET_RESTORED_STEER_REFERENCES"; chatId: string; references: unknown[] }
  | { type: "MARK_STEER_RUN_FINISHED"; chatId: string; runId: string }
  | { type: "BIND_QUEUED_STEERS"; chatId: string; runId: string }
  | { type: "CLAIM_PENDING_STEER"; chatId: string; runId: string; steerId: string }
  | { type: "ENQUEUE_PENDING_STEER"; steer: PendingSteer; chatId?: string }
  | ({ type: "UPDATE_PENDING_STEER_STATUS"; status: PendingSteer["status"] } & PendingSteerTarget)
  | ({ type: "CONFIRM_PENDING_STEER" } & PendingSteerTarget)
  | { type: "SET_PENDING_STEER_ERROR"; chatId: string; runId: string; steerId: string; error: string }
  | { type: "RESTORE_PENDING_STEER"; chatId: string; runId: string; steerId: string }
  | { type: "CLEAR_PENDING_STEERS" };

export interface SubmissionDraft {
  requestId: string;
  chatId: string;
  agentKey: string;
  message: string;
  references: unknown[];
  uploadChatId?: string;
  schemaVersion: 2;
  literalNewChatDraft?: boolean;
  fromSteerQueue?: boolean;
  version: number;
}

export interface ComposerState extends ComposerAccessState, ComposerModelState {
  engineFork: { chatId: string; agentKey: string; engineId: string; runIds: ReadonlySet<string>; latestOnly: boolean } | null;
  /** Upload shell owned by the shared blank-chat draft, never by the active history Chat. */
  composerUploadChatId: string;
  composerEditVersion: number;
  composerReferences: unknown[];
  submissionDrafts: Record<string, SubmissionDraft>;
  failedSubmissions: SubmissionDraft[];
  skillRejection: { agentKey: string; skillId?: string; message: string } | null;
  editingMode: boolean | undefined;
  mentionOpen: boolean;
  mentionSuggestions: Agent[];
  mentionActiveIndex: number;
  composerDraft: string;
  composerDraftByChatId: Record<string, string>;
  literalNewChatDraft: boolean;
  pendingSteers: Record<string, PendingSteer[]>;
  restoredSteerReferencesByChatId: Record<string, unknown[]>;
}

export type ComposerDraftState = Pick<
  ComposerState,
  "composerDraft" | "composerDraftByChatId" | "composerReferences" | "restoredSteerReferencesByChatId"
>;

export type ComposerInteractionAction =
  | { type: "SET_ENGINE_FORK"; fork: ComposerState["engineFork"] }
  | { type: "SET_COMPOSER_UPLOAD_CHAT_ID"; chatId: string }
  | { type:"SET_COMPOSER_REFERENCES"; references:unknown[] }
  | { type: "SET_EDITING_MODE"; enabled: boolean | undefined }
  | { type: "SET_MENTION_OPEN"; open: boolean }
  | { type: "SET_MENTION_SUGGESTIONS"; agents: Agent[] }
  | { type: "SET_MENTION_ACTIVE_INDEX"; index: number };

export type ComposerAction =
  | { type: "TOUCH_COMPOSER" }
  | { type: "BEGIN_COMPOSER_SUBMISSION"; draft: Omit<SubmissionDraft, "version"> }
  | { type: "SETTLE_COMPOSER_SUBMISSION"; requestId: string; accepted: boolean }
  | { type: "DISCARD_FAILED_SUBMISSION"; requestId: string }
  | { type: "RESTORE_FAILED_SUBMISSION"; requestId: string }
  | { type: "SET_SKILL_REJECTION"; rejection: ComposerState["skillRejection"] }
  | { type: "SYNC_COMPOSER_MODEL"; chatId: string; value: ComposerChatModelInput | undefined; ifUnchanged?: { scope: string; models: ComposerModelState["modelByChatId"] } }
  | { type: "SET_COMPOSER_MODEL"; target: ComposerAccessTarget; value: ComposerChatModelInput | undefined; initializeOnly?: boolean }
  | { type: "SET_PENDING_AGENT_MODEL"; target: ComposerAccessTarget; value: QueryModelOverride | null }
  | { type: "SET_COMPOSER_ACCESS_LEVEL"; target: ComposerAccessTarget; value: QueryAccessLevel | undefined; ifUnchanged?: ComposerAccessState["accessLevelByChatId"] }
  | { type: "SYNC_COMPOSER_ACCESS_LEVEL"; chatId: string; scope?: string; snapshot: RunAccessLevelSnapshot; chatAccessUpdated?: boolean }
  | { type: "SET_COMPOSER_DRAFT"; draft: string; literal?: boolean }
  | ComposerSteerAction
  | ComposerInteractionAction;

export function createInitialComposerState(): ComposerState {
  return {
    ...restoreComposerAccessLevels(),
    ...createInitialComposerModelState(),
    composerUploadChatId: "",
    engineFork: null,
    composerEditVersion: 0,
    composerReferences: [],
    submissionDrafts: {},
    failedSubmissions: [],
    skillRejection: null,
    editingMode: undefined,
    mentionOpen: false,
    mentionSuggestions: [],
    mentionActiveIndex: 0,
    composerDraft: "",
    composerDraftByChatId: {},
    literalNewChatDraft: false,
    pendingSteers: {},
    restoredSteerReferencesByChatId: {},
  };
}

export function reduceComposerInteractionState<S extends ComposerState>(state: S, action: ComposerInteractionAction): S;
export function reduceComposerInteractionState<S extends ComposerState>(state: S, action: { type: string }): S | null;
export function reduceComposerInteractionState<S extends ComposerState>(state: S, input: { type: string }): S | null {
  const action = input as ComposerInteractionAction;
  switch (action.type) {
    case "SET_ENGINE_FORK": return { ...state, engineFork: action.fork };
    case "SET_COMPOSER_UPLOAD_CHAT_ID": return { ...state, composerUploadChatId: action.chatId };
    case "SET_COMPOSER_REFERENCES": return { ...state, composerReferences: action.references };
    case "SET_EDITING_MODE": return { ...state, editingMode: action.enabled };
    case "SET_MENTION_OPEN": return { ...state, mentionOpen: action.open };
    case "SET_MENTION_SUGGESTIONS": return { ...state, mentionSuggestions: action.agents };
    case "SET_MENTION_ACTIVE_INDEX": return { ...state, mentionActiveIndex: action.index };
    default: return null;
  }
}

export function updateComposerDraft(
  state: ComposerDraftState,
  chatId: string,
  draft: string,
): Pick<ComposerDraftState, "composerDraft" | "composerDraftByChatId"> {
  return {
    composerDraft: draft,
    composerDraftByChatId: { ...state.composerDraftByChatId, [chatId]: draft },
  };
}

export function switchComposerChat(
  state: ComposerDraftState,
  sourceChatId: string,
  targetChatId: string,
): ComposerDraftState {
  // The empty chat ID is shared by all new conversations, including across Agents.
  const chatChanged = sourceChatId !== targetChatId;
  const composerDraftByChatId = chatChanged
    ? { ...state.composerDraftByChatId, [sourceChatId]: state.composerDraft }
    : state.composerDraftByChatId;

  return {
    composerDraft: composerDraftByChatId[targetChatId] ?? "",
    composerDraftByChatId,
    composerReferences: chatChanged ? state.restoredSteerReferencesByChatId[targetChatId] ?? [] : state.composerReferences,
    restoredSteerReferencesByChatId: chatChanged ? {...state.restoredSteerReferencesByChatId, [sourceChatId]: state.composerReferences} : state.restoredSteerReferencesByChatId,
  };
}
