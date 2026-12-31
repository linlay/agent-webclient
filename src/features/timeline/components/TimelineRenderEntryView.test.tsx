/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nProvider } from "@/shared/i18n";
import type { Agent } from "@/features/agents/lib/agentState";
import { buildRunRenderEntries } from "../lib/timelineDisplay";
import type { TimelineNode } from "../lib/timelineState";
import { TimelineInteractionProvider, type TimelineInteractionValue } from "./TimelineInteractionContext";
import { TimelineRenderEntryView } from "./TimelineRenderEntryView";
import * as row from "./TimelineRow";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("renders only changed leaves, including grouped tools, while context and locale still refresh rows", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const renderRow = jest.spyOn(row, "TimelineRow");
  const agents: Agent[] = [];
  let interaction: TimelineInteractionValue = { detailLevel: "detailed" };
  const nodes: TimelineNode[] = [
    { kind: "thinking", id: "history", ts: 1 },
    { kind: "tool", id: "a", toolName: "read", status: "running", argsText: "a", ts: 2 },
    { kind: "tool", id: "b", toolName: "read", status: "success", argsText: "b", ts: 3 },
    { kind: "thinking", id: "tail", ts: 4, text: "one", expanded: true },
  ];
  const render = (locale: "zh-CN" | "en-US" = "zh-CN") => {
    renderRow.mockClear();
    act(() => root.render(
      <I18nProvider scope="instance" locale={locale}>
        <TimelineInteractionProvider value={interaction}>
          {buildRunRenderEntries(nodes).map(entry => (
            <TimelineRenderEntryView key={entry.key} entry={entry} agents={agents}
              expandedTaskGroups={{}} onToggleTaskGroup={() => undefined} />
          ))}
        </TimelineInteractionProvider>
      </I18nProvider>,
    ));
  };
  try {
    render();
    expect(renderRow).toHaveBeenCalledTimes(3);
    const history = container.querySelector('[data-node-id="history"]');
    nodes[3] = { ...nodes[3], text: "two" };
    render();
    expect(renderRow).toHaveBeenCalledTimes(1);
    expect(renderRow.mock.calls[0][0].node).toBe(nodes[3]);
    expect(container.textContent).toContain("two");
    expect(container.querySelector('[data-node-id="history"]')).toBe(history);
    nodes[2] = { ...nodes[2], status: "failed", result: { text: "error", isCode: false } };
    render();
    expect(renderRow).toHaveBeenCalledTimes(1);
    expect(container.querySelectorAll('.tool-status-dot[data-tool-status="failed"]')).toHaveLength(1);
    nodes.splice(2, 0, { ...nodes[1], id: "c", status: "pending" });
    render();
    [nodes[2], nodes[3]] = [nodes[3], nodes[2]];
    render();
    expect(renderRow).toHaveBeenCalledTimes(1);
    expect(Array.from(container.querySelectorAll<HTMLElement>(".tool-status-dot"), el => el.dataset.toolStatus))
      .toEqual(["running", "failed", "pending"]);
    interaction = { detailLevel: "simple" };
    render();
    expect(container.querySelector(".timeline-marker")).toBeNull();
    expect(container.textContent).toContain("思考过程");
    interaction = { detailLevel: "summary" };
    render();
    expect(container.querySelector(".timeline-marker")).not.toBeNull();
    render("en-US");
    expect(container.textContent).toContain("Thinking process");
  } finally {
    act(() => root.unmount());
    renderRow.mockRestore();
  }
});

it("keeps interleaved tasks in order and refreshes status, error, agent and expansion without replacing nodes", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const nodes: TimelineNode[] = [
    { kind: "tool", toolName: "read", id: "first", ts: 1, taskId: "a" },
    { kind: "thinking", id: "other", ts: 2, taskId: "b" },
    { kind: "tool", toolName: "read", id: "last", ts: 3, taskId: "a" },
  ];
  const agents: Agent[] = [{ key: "sub", name: "Sub" }];
  const render = (failed: boolean, expanded: boolean, onToggle: (key: string) => void) => {
    const entries = buildRunRenderEntries(nodes, new Map([["a", {
      taskId: "a", taskGroupId: "group", taskName: "Task", runId: "r", updatedAt: 3,
      subAgentKey: failed ? "sub" : undefined, status: failed ? "failed" : "running",
      durationMs: failed ? 1000 : undefined, error: failed ? "Interrupted" : "",
    }]]));
    expect(entries.map(entry => entry.key)).toEqual(["task_group_a_first", "task_group_b_other"]);
    expect(entries[0]).toMatchObject({ renderEntries: [{ kind: "tool-group", nodes: [nodes[0], nodes[2]] }] });
    act(() => root.render(<TimelineRenderEntryView entry={entries[0]} agents={agents}
      expandedTaskGroups={{ [entries[0].key]: expanded }} onToggleTaskGroup={onToggle} />));
  };
  try {
    render(false, false, jest.fn());
    expect(container.querySelector("[data-node-id]")).toBeNull();
    const toggle = jest.fn();
    render(true, true, toggle);
    expect(container.textContent).toContain("Interrupted");
    expect(container.textContent).toContain("Sub");
    expect(container.querySelector(".timeline-task-group-duration")).not.toBeNull();
    expect(container.querySelector('[data-node-id="first"]')).not.toBeNull();
    act(() => container.querySelector<HTMLElement>('[aria-expanded="true"]')!.click());
    expect(toggle).toHaveBeenCalledWith("task_group_a_first");
  } finally { act(() => root.unmount()); }
});
