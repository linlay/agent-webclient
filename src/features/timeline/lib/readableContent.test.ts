import { readableContentId } from "./readableContent";
import type { TimelineNode } from "./timelineState";

function content(id: string, text: string): TimelineNode {
  return { id, contentId: id, kind: "content", text, ts: 1 };
}

it("chooses the last root content even if task output follows", () => {
  expect(readableContentId([content("progress", "progress"), content("answer", "[文档](https://example.org)"),
    { ...content("task", "secret"), taskId: "t" }])).toBe("answer");
});
it.each(["", "~~~js\nalert(1)\n~~~", "~~~view key=a/b\n{}\n~~~", "![secret](image.png)",
  "https://example.org", "| A | B |\n|---|---|\n| x | y |"])("doesn't fall back when final content is %s", text => {
  expect(readableContentId([content("early", "progress"), content("final", text)])).toBe("");
});
