import type { MainChatRuntime } from "@/features/runs/lib/runRuntimeState";
import type { ConfigPreview, ExternalConfigOption } from "@/shared/data/api/dto/agentEngine";

// The timeline can still refer to the previous Run while a new stream connects.
export function matchesLiveEngineRun(runtime: MainChatRuntime, agentKey: string): boolean {
  const live = runtime.streaming ? runtime.session : runtime.activeRun;
  return Boolean(live?.runId && live.runId === runtime.runId && runtime.agentKey === agentKey &&
    (!live.owner || live.owner.agentKey === agentKey));
}

export type SessionSelect = Extract<ExternalConfigOption, { type: "select" }>;

// Keep the same semantic boundary for menus, edits and send-time confirmation.
export function sessionOptions(session?: ConfigPreview | null): SessionSelect[] {
  if (session?.capabilities?.configuration !== true) return [];
  return session.configOptions.filter((option): option is SessionSelect =>
    option.type === "select" &&
    (option.category === "mode" || option.category === "model" || option.category === "thought_level") &&
    option.choices.some((choice) => choice.value === option.currentValue));
}
