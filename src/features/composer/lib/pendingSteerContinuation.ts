import type { ComposerSteerAction, PendingSteer } from "./composerState";
import { hasQueryHistory, hasSendableContent } from "./sendEligibility";

type PendingSteerContinuationState = {
  chatId: string;
  chats: { chatId: string; lastRunId?: string }[];
  events: { type: string; chatId?: string; lane?: unknown; hidden?: unknown }[];
  pendingSteers: Record<string, PendingSteer[]>;
};

export type PendingSteerContinuation = {
  /** Reference-only entries without confirmed query history went back to the draft. */
  restored: number;
  /** Removed from the queue; the caller owns sending it as a new query. */
  started: PendingSteer | null;
};

/**
 * A finished Run leaves its queued steers to the caller: the first entry with
 * sendable content becomes the next query, while reference-only entries without
 * confirmed history return to that Chat's draft.
 */
export function applyPendingSteerContinuation(input: {
  state: PendingSteerContinuationState;
  chatId: string;
  dispatch: (action: ComposerSteerAction) => void;
  /** Limits the drain to entries staged for the Run that just ended. */
  runId: string;
}): PendingSteerContinuation {
  const { state, chatId, dispatch, runId } = input;
  const queued = (state.pendingSteers[chatId] || []).filter(steer =>
    steer.status === "queued" && steer.continuation !== "claimed" && steer.runId === runId);
  const allowReferenceOnly = hasQueryHistory(state, chatId);
  const needsText = queued.filter(steer => !hasSendableContent(steer.message, steer.references, allowReferenceOnly));
  for (const steer of needsText) {
    dispatch({ type: "RESTORE_PENDING_STEER", chatId, runId: steer.runId, steerId: steer.steerId });
  }
  const started = queued.find(steer => hasSendableContent(steer.message, steer.references, allowReferenceOnly)) ?? null;
  if (started) {
    dispatch({ type: "CLAIM_PENDING_STEER", chatId, runId: started.runId, steerId: started.steerId });
  }
  return { restored: needsText.length, started };
}
