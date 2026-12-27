import { marked, type Token } from "marked";
import { stripSpecialBlocksFromText } from "@/features/events/lib/contentSegments";
import type { TimelineNode } from "./timelineState";

// Only decide whether to show the button. The server reads the saved text.
function hasWords(tokens: Token[]): boolean {
  return tokens.some(token => {
    switch (token.type) {
      case "code": case "html": case "image": case "table": case "def":
        return false;
      case "list":
        return token.items.some((item: { tokens: Token[] }) => hasWords(item.tokens));
      case "link":
        if (token.text === token.href || token.href === "mailto:" + token.text ||
            token.href === "http://" + token.text) return false;
    }
    return "tokens" in token && token.tokens ? hasWords(token.tokens) :
      (token.type === "text" || token.type === "codespan") && /[\p{L}\p{N}]/u.test(token.text);
  });
}

export function readableContentId(nodes: readonly TimelineNode[]): string {
  const answer = nodes.findLast(node => node.kind === "content" && !node.taskId);
  if (!answer?.contentId || answer.status === "failed" || !answer.text) return "";
  const text = stripSpecialBlocksFromText(answer.text);
  return text && hasWords(marked.lexer(text)) ? answer.contentId : "";
}
