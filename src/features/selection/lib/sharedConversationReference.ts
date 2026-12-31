import type { SharedConversationContext } from "@/shared/contracts/generated/agentWebclientBridge";
import { createSelectedTextFragment, SELECTED_TEXT_MAX_CHARACTERS } from "@/shared/contracts/selectedTextReference";
import type { I18nContextValue } from "@/shared/i18n";

export function sharedConversationReference(context: SharedConversationContext, t: I18nContextValue["t"]) {
  const title = context.title.replace(/\s+/gu, " ").trim();
  const header = t("sharedConversation.from", { title });
  const turns = context.turns.map(turn => turn.filter(m => m.text.trim()).map(m =>
    t(m.role === "user" ? "sharedConversation.user" : "sharedConversation.assistant", { text: m.text }),
  ).join("\n")).filter(Boolean);
  if (!turns.length) return "empty";
  let first = turns.length;
  let size = header.length;
  let notice = "";
  const total = turns.length;
  const complete = turns.reduce((length, turn) => length + turn.length + 2, size) <= SELECTED_TEXT_MAX_CHARACTERS;
  while (first > 0) {
    const next = complete ? "" : t("sharedConversation.recent", { count: total - first + 1, total });
    size += turns[first - 1].length + 2;
    if (size + next.length > SELECTED_TEXT_MAX_CHARACTERS) break;
    notice = next;
    first--;
  }
  if (first === total) return "too_long";
  const fragment = createSelectedTextFragment({
    text: [header + notice, ...turns.slice(first)].join("\n\n"), sourceKind: "message", targetId: "shared-conversation",
  });
  if (!fragment) return "too_long";
  const { reference } = fragment;
  return { ...reference, id: "shared-" + reference.id, meta: { ...reference.meta, sharedTitle: header + notice } };
}
