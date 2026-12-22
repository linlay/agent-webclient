import { readFileSync } from "node:fs";
import { join } from "node:path";

/** 换行兜底是纯 CSS，DOM 测试看不到层叠结果，这里直接锁定关键规则。 */
const styles = readFileSync(
  join(__dirname, "TimelinePresentation.module.css"),
  "utf8",
).replace(/\s+/g, " ");

describe("awaiting answer detail wraps long unbroken values", () => {
  it("breaks long tokens instead of overflowing the timeline", () => {
    // 回答值里的超长无空格串（英文、管道拼接的 key 列表）必须能在任意位置断开。
    expect(styles).toContain(".awaiting-detail { overflow-wrap: anywhere; }");
  });

  it("keeps pre-wrap so multi-line answers still keep their line breaks", () => {
    expect(styles).toContain(
      ".thinking-detail, .awaiting-detail { color: var(--ink-2); font-size: 11px; line-height: 1.5; white-space: pre-wrap; }",
    );
  });
});
