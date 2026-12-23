import { readFileSync } from "node:fs";
import { join } from "node:path";

/** 档位收敛是纯 CSS，DOM 测试看不到层叠结果，这里直接锁定关键规则。 */
const styles = readFileSync(join(__dirname, "Timeline.module.css"), "utf8").replace(/\s+/g, " ");
const SIMPLE = ':global(.conversation-stage-virtuoso[data-detail-level="simple"])';

describe("simple detail level renders icons inline instead of a column", () => {
  it("collapses every flow row to a single column", () => {
    // 没有图标列，正文与展开体才能共用同一条左边缘。
    expect(styles).toContain(`${SIMPLE} :global(.timeline-row-flow) { grid-template-columns: minmax(0, 1fr); }`);
  });

  it("keeps a marker fallback that cannot orphan an empty column", () => {
    // 上下文未注入 detailLevel 时行内图标不出现；此时撤掉图标列仍然是单列，不会塌成 18px。
    expect(styles).toContain(`${SIMPLE} :global(.timeline-marker) { display: none; }`);
  });

  it("styles the inline icon and inline row slots", () => {
    expect(styles).toContain(":global(.timeline-inline-icon)");
    expect(styles).toContain("width: 18px; height: 18px;");
    expect(styles).toContain(":global(.timeline-inline-row)");
    expect(styles).toContain(":global(.timeline-label-with-icon)");
    // 活动头像按 32px 绘制，行内活动行的图标-文案间距要单独放宽。
    expect(styles).toContain(":global(.timeline-inline-row-activity) { gap: 16px; }");
  });

  it("no longer needs negative-margin compensation", () => {
    // 图标进了头部，展开体天然从 0 开始；负边距会在折叠动画的 overflow 下被裁剪。
    expect(styles).not.toContain("timeline-body-outdent");
    expect(styles).not.toContain("margin-left: calc(-1 *");
  });
});

describe("wait rows center the marker on the taller card", () => {
  it("restarts the connector below the centered icon", () => {
    // 图标随卡片中线居中，连线不能从行首 20px 起穿过图标。
    expect(styles).toContain(":global(.timeline-row-wait) :global(.timeline-marker)::after { top: calc(50% + 9px); }");
    // simple 档的图标在行内槽位里，也要随卡片中线居中。
    expect(styles).toContain(":global(.timeline-inline-row.timeline-inline-row-center) { align-items: center; }");
  });
});

describe("activity slot keeps a fixed height while toggling visibility", () => {
  it("reserves 28px and hides inactive slots without collapsing layout", () => {
    expect(styles).toContain(":global(.timeline-activity-slot) { height: 28px;");
    expect(styles).toContain(':global(.timeline-activity-slot)[data-activity-visible="false"] { opacity: 0; pointer-events: none; }');
  });
});

describe("timeline marker connector alignment and termination", () => {
  it("centers connectors and matches each container spacing", () => {
    expect(styles).toContain("left: 50%; transform: translateX(-50%); width: 1px; top: 20px; bottom: var(--timeline-connector-bottom, -12px);");
    expect(styles).toContain(":global(.timeline-run-group) { position: relative; display: flex; flex-direction: column; gap: 8px; --timeline-connector-bottom: -8px; }");
    expect(styles).toContain(":global(.timeline-run-items) { --timeline-connector-bottom: -12px; }");
    expect(styles).toContain(":global(.timeline-task-group-body) { --timeline-connector-bottom: -8px; }");
  });

  it("terminates connectors only on truly trailing rows and preserves connectors across collapses and run-meta", () => {
    const collapsedTail = ':not([data-kind="content"]):not(:has(.ant-collapse-item-active))';
    const expandedTail = ':is([data-kind="content"], :has(.ant-collapse-item-active))';
    // 折叠过程区内的最后一行后面还有正文或 run-meta，不能无条件隐藏。
    expect(styles).not.toContain(`:global(.timeline-run-items) > :global(.timeline-row-flow)${collapsedTail}:last-child`);
    expect(styles).not.toContain(':global(.timeline-run-items) > :global(.timeline-row-flow):last-child');
    expect(styles).toContain(":global(.timeline-activity-slot) > :global(.timeline-row-flow) > :global(.timeline-marker)::after");
    expect(styles).toContain(`:global(.timeline-run-items) > :global(.timeline-row-flow${collapsedTail}:has(+ .timeline-activity-slot[data-activity-visible="false"])) > :global(.timeline-marker)::after`);
    expect(styles).toContain(`:global(.timeline-run-block:not(:has(> .timeline-run-meta))) > :global(.timeline-run-group) > :global(.timeline-row-flow${collapsedTail}):last-child > :global(.timeline-marker)::after`);
    expect(styles).toContain(`:global(.timeline-run-block:not(:has(> .timeline-run-meta))) > :global(.timeline-run-group) > :global(.timeline-run-items) > :global(.timeline-row-flow${collapsedTail}):last-child > :global(.timeline-marker)::after`);
    expect(styles).toContain(`:global(.timeline-run-block:not(:has(> .timeline-run-meta))) > :global(.timeline-run-items) > :global(.timeline-row-flow${collapsedTail}):last-child > :global(.timeline-marker)::after`);
    expect(styles).toContain(`:global(.timeline-task-group-body) > :global(.timeline-row-flow${collapsedTail}):last-child > :global(.timeline-marker)::after`);
    expect(styles).toContain(`:global(.conversation-stage-item) > :global(.timeline-row-flow${collapsedTail}):last-child > :global(.timeline-marker)::after`);
    expect(styles).toContain(`:global(.timeline-run-items) > :global(.timeline-row-flow${expandedTail}:has(+ .timeline-activity-slot[data-activity-visible="false"])) > :global(.timeline-marker)::after`);
    expect(styles).toContain(`:global(.timeline-run-block:not(:has(> .timeline-run-meta))) > :global(.timeline-run-group) > :global(.timeline-row-flow${expandedTail}):last-child > :global(.timeline-marker)::after`);
    expect(styles).toContain(`:global(.timeline-task-group-body) > :global(.timeline-row-flow${expandedTail}):last-child > :global(.timeline-marker)::after`);
    expect(styles).toContain("{ bottom: 0; }");
  });
});
