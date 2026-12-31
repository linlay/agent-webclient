import type { ConfigPreview, ExternalConfigOption } from "@/shared/data/api/dto/agentEngine";

export type SessionSelect = Extract<ExternalConfigOption, { type: "select" }>;

// Keep the same semantic boundary for menus, edits and send-time confirmation.
export function sessionOptions(session?: ConfigPreview | null): SessionSelect[] {
  if (session?.capabilities?.configuration !== true) return [];
  return session.configOptions.filter((option): option is SessionSelect =>
    option.type === "select" &&
    (option.category === "mode" || option.category === "model" || option.category === "thought_level") &&
    option.choices.some((choice) => choice.value === option.currentValue));
}
