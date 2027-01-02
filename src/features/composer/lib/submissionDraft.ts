import { isSpaceDocumentReference, queryReferences } from "@/shared/contracts/references";
import type { ComposerState, ComposerAction, SubmissionDraft } from "./composerState";
import { resolvePreferredAgentKey } from "./queryRouting";
import { mergeSpaceDocumentReferences } from "./spaceDocument";

// The original and current messages can both refer to files by number. Keep
// the original order and accept a newer pick only in the same numbered slot.
export function resolveSpaceDraftRecovery(draft: SubmissionDraft, references: readonly unknown[], agentKey: string, chatId: string) {
  const current = references.filter(isSpaceDocumentReference);
  if (!current.length && !draft.references.some(isSpaceDocumentReference)) return [];
  if (draft.agentKey !== agentKey || draft.chatId !== chatId) return "composer.failedSubmission.spaceOwner";
  const merged = mergeSpaceDocumentReferences(draft.references, current);
  if (typeof merged === "string")
    return merged === "composer.spaceDocument.limit" ? "composer.failedSubmission.spaceLimit" : merged;
  if (merged.some(ref => ref.meta && (ref.meta.agentKey !== agentKey || ref.meta.chatId !== chatId)))
    return "composer.failedSubmission.spaceOwner";
  if (current.some((ref, index) => ref.id !== merged[index]?.id)) return "composer.failedSubmission.spaceOrder";
  return merged;
}

function restore<S extends ComposerState & { chatId: string }>(state: S, draft: SubmissionDraft, restored = draft.references): S {
  return { ...state,
    ...(!state.chatId ? {
      composerUploadChatId: draft.uploadChatId || state.composerUploadChatId,
      literalNewChatDraft: Boolean(draft.literalNewChatDraft) || state.literalNewChatDraft,
    } : {}),
    composerDraft: draft.message,
    composerDraftByChatId: { ...state.composerDraftByChatId, [state.chatId]: draft.message },
    composerReferences: draft.references,
    restoredSteerReferencesByChatId: { ...state.restoredSteerReferencesByChatId, [state.chatId]: restored } };
}
export function reduceSubmissionDraft<S extends ComposerState & Parameters<typeof resolvePreferredAgentKey>[0]>(state: S, action: ComposerAction): S | null {
  switch (action.type) {
    case "TOUCH_COMPOSER": return { ...state, composerEditVersion: state.composerEditVersion + 1 };
    case "BEGIN_COMPOSER_SUBMISSION": {
      if (action.draft.schemaVersion !== 2) return state;
      // A queued continuation does not own the current input, even in the same chat.
      const version = action.draft.fromSteerQueue ? state.composerEditVersion : state.composerEditVersion + 1;
      return { ...state, composerEditVersion: version, submissionDrafts: { ...state.submissionDrafts, [action.draft.requestId]: { ...action.draft, references: JSON.parse(JSON.stringify(action.draft.references)), version } } };
    }
    case "SETTLE_COMPOSER_SUBMISSION": {
      const draft = state.submissionDrafts[action.requestId];
      if (!draft) return state;
      const drafts = { ...state.submissionDrafts }; delete drafts[action.requestId];
      const next = { ...state, submissionDrafts: drafts };
      if (action.accepted || draft.schemaVersion !== 2) return next;
      return !draft.fromSteerQueue && state.composerEditVersion === draft.version &&
        typeof resolveSpaceDraftRecovery(draft, state.composerReferences, resolvePreferredAgentKey(state), state.chatId) !== "string"
        ? restore(next, draft)
        : { ...next, failedSubmissions: [...state.failedSubmissions, draft] };
    }
    case "DISCARD_FAILED_SUBMISSION": return { ...state, failedSubmissions: state.failedSubmissions.filter(draft => draft.requestId !== action.requestId) };
    case "RESTORE_FAILED_SUBMISSION": {
      const draft = state.failedSubmissions.find(item => item.requestId === action.requestId);
      if (!draft || draft.schemaVersion !== 2) return state;
      const files = resolveSpaceDraftRecovery(draft, state.composerReferences, resolvePreferredAgentKey(state), state.chatId);
      if (typeof files === "string") return state;
      const next = { ...state, failedSubmissions: state.failedSubmissions.filter(item => item !== draft) };
      const other = queryReferences([...state.composerReferences, ...draft.references].filter(ref => !isSpaceDocumentReference(ref)));
      // Live picks already belong to the mounted Composer. Restoring them a
      // second time would produce two cards, possibly with different revisions.
      const currentCount = state.composerReferences.filter(isSpaceDocumentReference).length;
      const previous = (state.restoredSteerReferencesByChatId[state.chatId] || []).filter(isSpaceDocumentReference);
      const restored = files.filter((file, index) => index >= currentCount || previous.some(ref => ref.id === file.id));
      return restore(next, { ...draft,
        message: [state.composerDraft, draft.message].filter(Boolean).join("\n\n"),
        references: [...other, ...files],
      }, [...other, ...restored]);
    }
    case "SET_SKILL_REJECTION": return { ...state, skillRejection: action.rejection };
    default: return null;
  }
}
