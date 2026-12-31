/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nProvider } from "@/shared/i18n";
import type { TimelineNode } from "../lib/timelineState";
import { TimelineInteractionProvider, type TimelineInteractionValue } from "./TimelineInteractionContext";
import { ToolPill } from "./ToolPill";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const base: TimelineNode = {
  id: "tool", kind: "tool", toolName: "file_write", toolId: "call", runId: "r", ts: 1,
  argsText: '{ "input": "test argument" }',
};
const result = { text: '{"hooks":[{"name":"kbase-index","status":"success"}]}', isCode: true };

function mount(interaction: TimelineInteractionValue) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const render = (node: TimelineNode) => act(() => root.render(
    <I18nProvider scope="instance" locale="zh-CN">
      <TimelineInteractionProvider value={interaction}><ToolPill node={node} /></TimelineInteractionProvider>
    </I18nProvider>,
  ));
  const header = () => container.querySelector<HTMLElement>(".ant-collapse-header")!;
  return {
    container, render, toggle: () => act(() => header().click()),
    expanded: () => header().getAttribute("aria-expanded"),
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

it("defers detail parsing until mounted, keeping the view, wrap preference and full copy text", async () => {
  const copyText = jest.fn().mockResolvedValue(undefined);
  const pill = mount({ copyText, renderToolView: () => <span data-view="" /> });
  const parse = jest.spyOn(JSON, "parse");
  try {
    pill.render({ ...base, status: "success", result, view: { source: "builtin", key: "sample" } });
    expect(pill.container.querySelector(".tool-call-body")).toBeNull();
    expect(parse).not.toHaveBeenCalledWith(base.argsText);
    expect(parse).not.toHaveBeenCalledWith(result.text);
    pill.toggle();
    expect(parse).toHaveBeenCalledWith(base.argsText);
    expect(parse).toHaveBeenCalledWith(result.text);
    expect(pill.container.querySelector('[data-kbase-index-status="success"]')).not.toBeNull();
    const view = pill.container.querySelector("[data-view]");
    expect(view).not.toBeNull();
    const code = pill.container.querySelector("code")!;
    expect(code.textContent).toContain("test argument");
    parse.mockClear();
    act(() => pill.container.querySelector<HTMLElement>(".tool-call-copy button")!.click());
    expect(code.style.whiteSpace).toBe("pre-wrap");
    pill.toggle();
    expect(pill.expanded()).toBe("false");
    expect(pill.container.querySelector("[data-view]")).toBe(view);
    pill.toggle();
    expect(pill.container.querySelector("code")).toBe(code);
    expect(code.style.whiteSpace).toBe("pre-wrap");
    await act(async () => pill.container.querySelector<HTMLElement>("[data-copy-state]")!.click());
    expect(copyText).toHaveBeenCalledWith('{"input":"test argument"}\n\n' + result.text);
    expect(parse).not.toHaveBeenCalledWith(base.argsText);
    expect(parse).not.toHaveBeenCalledWith(result.text);
  } finally { parse.mockRestore(); pill.dispose(); }
});

it.each([false, true])("replaces live output in place and respects a manual toggle (%s)", async manual => {
  const copyText = jest.fn().mockResolvedValue(undefined);
  const cleanup = jest.fn();
  function Terminal({ text }: { text: string }) {
    React.useEffect(() => () => { cleanup(); }, []);
    return <span data-terminal="">{text}</span>;
  }
  const pill = mount({
    copyText, conversationActive: true,
    renderToolOutput: output => <Terminal text={output.segments[0].text} />,
  });
  const update = (text: string, index: number) => pill.render({
    ...base, status: "running", toolOutput: {
      lastChunkIndex: index, truncated: false, segments: [{ stream: "stdout", text }],
    },
  });
  try {
    update("", 0);
    expect(pill.expanded()).toBe("false");
    update("first chunk", 1);
    expect(pill.expanded()).toBe("true");
    const terminal = pill.container.querySelector("[data-terminal]");
    expect(terminal).not.toBeNull();
    expect(pill.container.textContent).not.toContain("test argument");
    await act(async () => pill.container.querySelector<HTMLElement>("[data-copy-state]")!.click());
    expect(copyText).toHaveBeenCalledWith("first chunk");
    if (manual) pill.toggle();
    update("second chunk", 2);
    expect(pill.expanded()).toBe(String(!manual));
    expect(pill.container.querySelector("[data-terminal]")).toBe(terminal);
    expect(terminal!.textContent).toBe("second chunk");
    if (manual) pill.toggle();
    pill.render({ ...base, status: "success", result });
    expect(pill.expanded()).toBe(String(manual));
    expect(pill.container.querySelector("[data-terminal]")).toBeNull();
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(pill.container.textContent).toContain(result.text);
    expect(pill.container.textContent).not.toContain("second chunk");
  } finally { pill.dispose(); }
});
