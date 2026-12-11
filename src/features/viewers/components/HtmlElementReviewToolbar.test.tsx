/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nProvider } from "@/shared/i18n";
import { HtmlElementReviewToolbar } from "./HtmlElementReviewToolbar";

describe("HtmlElementReviewToolbar", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    document.body.innerHTML = "";
    delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT;
  });

  async function render(input: { count?: number } = {}) {
    await act(async () => {
      root.render(
        React.createElement(
          I18nProvider,
          { locale: "zh-CN", persistLocale: false },
          React.createElement(HtmlElementReviewToolbar, {
            count: input.count ?? 2,
            canHandoff: true,
            handoffBusy: false,
            onClearAll: () => undefined,
            onRefresh: () => undefined,
            onHandoff: () => undefined,
            onExit: () => undefined,
          }),
        ),
      );
    });
  }

  it("keeps drag, delete-all, refresh, handoff and exit in one floating bar", async () => {
    await render();
    expect(container.textContent).toContain("正在批注");
    expect(container.textContent).toContain("2");
    expect(container.textContent).toContain("交给智能体");
    for (const label of ["拖动工具栏", "删除全部", "刷新", "退出批注"]) {
      expect(container.querySelector(`button[aria-label="${label}"]`)).not.toBeNull();
    }
  });

  it("disables delete-all while there is no annotation", async () => {
    await render({ count: 0 });
    expect(
      container.querySelector('button[aria-label="删除全部"]')?.hasAttribute("disabled"),
    ).toBe(true);
  });
});
