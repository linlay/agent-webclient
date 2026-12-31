import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { formatTimelineTime, TimelineRow } from "./TimelineRow";
import {
  TimelineInteractionProvider,
  type TimelineInteractionValue,
} from "./TimelineInteractionContext";

jest.mock("@/features/timeline/components/planning", () => ({
  PlanningTimeline: () => null,
}));

const ASK_MAIL = {
  id: "mail",
  kind: "ask" as const,
  fromAgentKey: "worker",
  fromChatId: "child",
};

const interaction: TimelineInteractionValue = {
  renderMailAsk: () => <section data-mail-card="ask" />,
};

const metaRow = <div className="timeline-meta-row" data-testid="meta" />;

function renderRow(
  node: Parameters<typeof TimelineRow>[0]["node"],
  metaNode?: React.ReactNode,
  showTime = false,
) {
  return renderToStaticMarkup(
    <TimelineInteractionProvider value={interaction}>
      <TimelineRow node={node} metaNode={metaNode} showTime={showTime} />
    </TimelineInteractionProvider>,
  );
}

it("drops the meta row on an ask message but keeps the interactive card", () => {
  const html = renderRow(
    { id: "ask", kind: "message", role: "user", ts: 100, text: "内部转交提示", mail: ASK_MAIL },
    metaRow,
  );
  expect(html).toContain('data-mail-card="ask"');
  expect(html).not.toContain("timeline-meta-row");
  expect(html).not.toContain("timeline-row-time");
  // The card header owns the sender line; the row must not duplicate it.
  expect(html).not.toContain('data-mail-kind="ask"');
});

it("left-aligns the ask row instead of the right-aligned user bubble column", () => {
  const html = renderRow(
    { id: "ask", kind: "message", role: "user", ts: 100, text: "内部转交提示", mail: ASK_MAIL },
    metaRow,
  );
  expect(html).toContain("timeline-row-ask");
  expect(html).not.toContain("timeline-row-user");
});

it("keeps an ordinary user message in the right-aligned bubble column", () => {
  const html = renderRow(
    { id: "user", kind: "message", role: "user", ts: 100, text: "你好" },
  );
  expect(html).toContain("timeline-row-user");
  expect(html).not.toContain("timeline-row-ask");
});

it("keeps the meta row on an ordinary user message", () => {
  const html = renderRow(
    { id: "user", kind: "message", role: "user", ts: 100, text: "你好" },
    metaRow,
  );
  expect(html).toContain("timeline-meta-row");
});

it("drops the meta row on an ask steer as well", () => {
  const html = renderRow(
    {
      id: "ask-steer",
      kind: "message",
      role: "user",
      messageVariant: "steer",
      ts: 100,
      text: "内部转交提示",
      mail: ASK_MAIL,
    },
    metaRow,
  );
  expect(html).toContain('data-mail-card="ask"');
  expect(html).not.toContain("timeline-meta-row");
  expect(html).not.toContain("timeline-row-time");
});

it("keeps the timestamp on a non-ask row when there is no meta row", () => {
  const html = renderRow(
    { id: "user", kind: "message", role: "user", ts: Date.now(), text: "你好" },
    undefined,
    true,
  );
  expect(html).toContain("timeline-row-time");
});

it("skips Intl for invisible time, including custom meta and ask rows", () => {
  jest.useFakeTimers().setSystemTime(new Date(2026, 6, 10, 12));
  const node = { id: "u", kind: "message" as const, role: "user" as const, text: "hi", ts: Date.now() };
  const format = jest.spyOn(Intl, "DateTimeFormat");
  try {
    renderRow(node);
    renderRow(node, metaRow, true);
    renderRow({ ...node, mail: ASK_MAIL }, undefined, true);
    expect(format).not.toHaveBeenCalled();
    expect(renderRow(node, undefined, true)).toContain("今天");
    expect(format).toHaveBeenCalled();
  } finally { format.mockRestore(); jest.useRealTimers(); }
});

it.each(["zh-CN", "en-US"] as const)("uses local dates across midnight and the 24-hour cutoff in %s", locale => {
  const ts = new Date(2026, 6, 10, 23, 45).getTime();
  jest.useFakeTimers().setSystemTime(ts);
  try {
    const read = () => formatTimelineTime(ts, locale, { today: "now", yesterday: "prior" });
    const shortTime = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hour12: false }).format(ts);
    const full = read().full;
    expect(read().short).toBe("now " + shortTime);
    jest.setSystemTime(new Date(2026, 6, 11, 0, 5));
    expect(read()).toEqual({ short: "prior " + shortTime, full });
    jest.setSystemTime(ts + 86_400_001);
    expect(read()).toEqual({ short: full, full });
  } finally { jest.useRealTimers(); }
});
