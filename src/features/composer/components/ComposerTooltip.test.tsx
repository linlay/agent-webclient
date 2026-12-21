/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ComposerTooltip } from "@/features/composer/components/ComposerTooltip";

jest.mock("antd", () => ({
  Tooltip: ({
    open,
    onOpenChange,
  }: {
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
  }) =>
    React.createElement(
      "span",
      { "data-composer-tooltip": "true", "data-open": String(open) },
      React.createElement("button", {
        "data-tooltip-enter": "true",
        onClick: () => onOpenChange?.(true),
      }),
      React.createElement("button", {
        "data-tooltip-leave": "true",
        onClick: () => onOpenChange?.(false),
      }),
    ),
}));

describe("ComposerTooltip", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const tooltipOpen = () =>
    container.querySelector("[data-composer-tooltip]")?.getAttribute("data-open");
  const clickButton = (selector: string) =>
    act(() => container.querySelector<HTMLButtonElement>(selector)!.click());
  const renderTooltip = (suppressed: boolean) =>
    act(() =>
      root.render(
        <ComposerTooltip title="tip" suppressed={suppressed}>
          trigger
        </ComposerTooltip>,
      ),
    );

  it("hides only this trigger's tooltip while its menu is open and avoids flashing after close", () => {
    renderTooltip(false);
    expect(tooltipOpen()).toBe("false");
    clickButton("[data-tooltip-enter]");
    expect(tooltipOpen()).toBe("true");

    renderTooltip(true);
    expect(tooltipOpen()).toBe("false");

    renderTooltip(false);
    expect(tooltipOpen()).toBe("false");

    clickButton("[data-tooltip-enter]");
    expect(tooltipOpen()).toBe("true");
    clickButton("[data-tooltip-leave]");
    expect(tooltipOpen()).toBe("false");
  });

  it("clears a hover when the Desktop title outside the guest restores compact chat", () => {
    renderTooltip(false);
    clickButton("[data-tooltip-enter]");
    expect(tooltipOpen()).toBe("true");
    act(() => { window.dispatchEvent(new Event("agent:compact-floating-chat")); });
    expect(tooltipOpen()).toBe("false");
    clickButton("[data-tooltip-enter]");
    expect(tooltipOpen()).toBe("true");
  });

  it("keeps a controlled open prop unless suppression is active", () => {
    act(() =>
      root.render(
        <ComposerTooltip title="tip" open>
          trigger
        </ComposerTooltip>,
      ),
    );
    expect(tooltipOpen()).toBe("true");
    act(() =>
      root.render(
        <ComposerTooltip title="tip" open suppressed>
          trigger
        </ComposerTooltip>,
      ),
    );
    expect(tooltipOpen()).toBe("false");
  });
});
