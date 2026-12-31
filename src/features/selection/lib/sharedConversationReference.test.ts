import { t } from "@/shared/i18n";
import { draftReferences, queryReferences } from "@/shared/contracts/references";
import { normalizeTimelineAttachments } from "@/features/events/lib/timelineAttachments";
import { selectedTextFragmentFromAttachment, SELECTED_TEXT_MAX_CHARACTERS } from "./selectedTextReference";
import { sharedConversationReference } from "./sharedConversationReference";

const reference = (...turns: string[]) => sharedConversationReference({
  title: "月费",
  turns: turns.map(text => [{ role: "user", text }, { role: "assistant", text: "收到" }]),
}, t);

it("keeps turn order, title and line breaks on restored and replayed selections", () => {
  const result = reference("A 每月 180 元", "B 每月 120 元");
  if (typeof result === "string") throw Error(result);
  expect(result.text).toBe("来自分享《月费》\n\n用户：A 每月 180 元\n助手：收到\n\n用户：B 每月 120 元\n助手：收到");
  const submitted = queryReferences(draftReferences([result]));
  expect(submitted).toMatchObject([{ type: "selection", text: result.text }]);
  for (const item of [result, { ...result, meta: undefined }]) {
    expect(selectedTextFragmentFromAttachment(normalizeTimelineAttachments([item])[0])?.reference.meta.sharedTitle)
      .toBe("来自分享《月费》");
  }
});
it("counts the heading and truncation notice, keeping the newest whole turns", () => {
  const one = reference("x");
  if (typeof one === "string") throw Error(one);
  const exact = "x".repeat(SELECTED_TEXT_MAX_CHARACTERS - one.text.length + 1);
  expect(reference(exact)).toMatchObject({ type: "selection" });
  expect(reference(exact + "x")).toBe("too_long");
  expect(reference()).toBe("empty");
  expect(reference("older", exact + "x")).toBe("too_long");
  expect(reference(exact, "A", "B")).toMatchObject({
    text: "来自分享《月费》（仅引用最近 2 / 3 轮）\n\n用户：A\n助手：收到\n\n用户：B\n助手：收到",
  });
});
