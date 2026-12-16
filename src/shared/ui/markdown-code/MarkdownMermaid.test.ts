/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import mermaid from "mermaid";
import { I18nProvider } from "@/shared/i18n";
import { ConversationMarkdownCode } from "./ConversationMarkdownCode";
import { MarkdownMermaid } from "./MarkdownMermaid";
import * as mermaidExport from "./mermaidExport";

// 让 mermaid 永远不落地：loading 态可以稳定停留，不依赖真实渲染输出。
// 少了 __esModule，`import mermaid from "mermaid"` 会被 interop 再包一层 default。
jest.mock("mermaid", () => ({
  __esModule: true,
  default: {
    initialize: jest.fn(),
    parse: jest.fn(),
    render: jest.fn(),
    registerLayoutLoaders: jest.fn(),
    mermaidAPI: { getSiteConfig: jest.fn() },
  },
}));

jest.mock(
  "@mermaid-js/layout-elk",
  () => ({
    __esModule: true,
    default: [{ name: "elk", loader: jest.fn() }],
  }),
  { virtual: true },
);

const mockedParse = mermaid.parse as unknown as jest.Mock;
const mockedRender = mermaid.render as unknown as jest.Mock;

let root: Root;
let container: HTMLDivElement;

const mount = async (code: string, streamStatus?: "loading" | "done") => {
  // 必须套 I18nProvider：没有 provider 时 useI18n 每次返回新的 t，
  // 而组件的 effect 依赖里有 t，会陷入 setState 死循环。
  await act(async () => {
    root.render(
      React.createElement(
        I18nProvider,
        { locale: "zh-CN", persistLocale: false },
        React.createElement(MarkdownMermaid, { code, streamStatus }),
      ),
    );
  });
  // 流已结束时渲染延迟为 0，但 mermaid 渲染是在一个新的宏任务里进行的，
  // 要再 flush 一次才会真正出图（流式中 400ms 去抖不受影响，仍在等）。
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

beforeEach(() => {
  (
    globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  // mock 是模块级共享的，必须逐用例重置，否则调用计数会跨用例累积。
  // 默认让 render 永不落地：loading 态可以稳定停留，不依赖真实渲染输出。
  mockedParse.mockReset().mockResolvedValue(true);
  mockedRender.mockReset().mockImplementation(() => new Promise(() => {}));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  jest.restoreAllMocks();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.skin;
  document.documentElement.removeAttribute("style");
});

it("renders the ink placeholder — not the text box — while a chart is loading", async () => {
  await mount("flowchart LR\nA --> B", "loading");

  const busy = container.querySelector(".markdown-mermaid-busy");
  expect(busy).not.toBeNull();
  expect(busy?.getAttribute("data-mermaid-status")).toBe("loading");
  expect(busy?.getAttribute("aria-busy")).toBe("true");
  // BusyInk 的装饰层（aria-hidden）必须真的落在占位盒里，否则只剩一句文案。
  expect(busy?.querySelector('[aria-hidden="true"]')).not.toBeNull();
  expect(container.querySelector(".markdown-mermaid-status")).toBeNull();
});

it("keeps an empty fence as a plain text box and never as ink", async () => {
  await mount("   ", "loading");

  const status = container.querySelector(".markdown-mermaid-status");
  expect(status).not.toBeNull();
  expect(status?.getAttribute("data-mermaid-status")).toBe("empty");
  expect(container.querySelector(".markdown-mermaid-busy")).toBeNull();
  expect(container.querySelector('[aria-hidden="true"]')).toBeNull();
});

it("already resolves an empty fence on the very first frame", () => {
  // renderToStaticMarkup 不跑 effect，直接暴露 useState 初值那一帧：
  // 空的 fence 在这里就必须是 empty 文案盒，否则会先闪一帧墨流盒再被 effect 改掉。
  const html = renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      { locale: "zh-CN", persistLocale: false },
      React.createElement(MarkdownMermaid, { code: "   ", streamStatus: "loading" }),
    ),
  );

  expect(html).toContain("markdown-mermaid-status");
  expect(html).not.toContain("markdown-mermaid-busy");
});

it("keeps the previous chart — not the ink box — while a newer source is rendering", async () => {
  mockedRender.mockResolvedValueOnce({ svg: '<svg data-fake="1"></svg>' });
  await mount("flowchart LR\nA --> B", "done");
  expect(container.querySelector(".markdown-mermaid")).not.toBeNull();
  expect(container.querySelector(".markdown-mermaid-busy")).toBeNull();

  // 新源码到达但仍在 400ms 去抖窗口里：必须继续显示旧图（stale），
  // 不能退回墨流盒，否则就是「图 → 墨流 → 图」那一次闪。
  await mount("flowchart LR\nA --> B\nC --> D", "loading");

  const root = container.querySelector(".markdown-mermaid");
  expect(root).not.toBeNull();
  expect(root?.getAttribute("data-mermaid-status")).toBe("stale");
  expect(container.querySelector(".markdown-mermaid-busy")).toBeNull();
});

it("does not re-render mermaid when only streamStatus changed", async () => {
  mockedRender.mockResolvedValueOnce({ svg: '<svg data-fake="1"></svg>' });

  await mount("flowchart LR\nA --> B", "done");
  expect(mockedRender).toHaveBeenCalledTimes(1);

  // 源码与主题都没变，只有 streamStatus 抖动：指纹命中，不重画也不闪墨流。
  await mount("flowchart LR\nA --> B", "loading");

  expect(mockedRender).toHaveBeenCalledTimes(1);
  expect(container.querySelector(".markdown-mermaid-busy")).toBeNull();
  expect(container.querySelector(".markdown-mermaid")).not.toBeNull();
});

it("shows a localized failure for a genuine syntax error", async () => {
  mockedParse.mockRejectedValueOnce(new Error("Parse error: internal parser diagnostic"));
  await mount("flowchart LR\nA[unclosed", "done");
  expect(container.querySelector('[data-mermaid-status="error"]')).not.toBeNull();
  expect(container.querySelector('[data-mermaid-status="error"]')?.textContent).toBe("Mermaid 图表渲染失败。");
  expect(container.textContent).not.toContain("internal parser diagnostic");
  expect(mockedRender).not.toHaveBeenCalled();
});

it("renders simultaneous embedded diagrams with their own themes", async () => {
  const hostConfig = { theme: "neutral" };
  const initialize = jest.mocked(mermaid.initialize);
  const getSiteConfig = jest.mocked(mermaid.mermaidAPI.getSiteConfig);
  initialize.mockClear();
  getSiteConfig.mockReturnValue(hostConfig as ReturnType<typeof getSiteConfig>);
  let completeFirst!: (value: { svg: string }) => void;
  mockedRender.mockImplementationOnce(() => new Promise(resolve => { completeFirst = resolve; }));
  mockedRender.mockResolvedValueOnce({ svg: '<svg data-fake="dark"></svg>' });

  try {
    await act(async () => root.render(React.createElement(
      I18nProvider,
      { locale: "zh-CN", scope: "instance" },
      React.createElement(MarkdownMermaid, { code: "flowchart LR\nA --> B", diagramTheme: "light" }),
      React.createElement(MarkdownMermaid, { code: "flowchart LR\nC --> D", diagramTheme: "dark" }),
    )));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(initialize.mock.calls.map(([config]) => config?.theme)).toEqual(["base"]);
    expect(initialize.mock.calls[0]?.[0]?.layout).toBe("elk");
    expect((initialize.mock.calls[0]?.[0]?.themeVariables as { darkMode?: boolean } | undefined)?.darkMode).toBe(false);
    expect(mockedRender).toHaveBeenCalledTimes(1);
    await act(async () => completeFirst({ svg: '<svg data-fake="light"></svg>' }));
    expect(initialize.mock.calls.map(([config]) => config?.theme)).toEqual(["base", "neutral", "base", "neutral"]);
    expect(initialize.mock.calls[2]?.[0]?.layout).toBe("elk");
    expect((initialize.mock.calls[2]?.[0]?.themeVariables as { darkMode?: boolean } | undefined)?.darkMode).toBe(true);
    expect(container.querySelectorAll(".markdown-mermaid svg[data-fake]")).toHaveLength(2);
  } finally {
    getSiteConfig.mockReset();
  }
});

it("re-renders with updated skin-tinted palette when data-skin or --accent changes", async () => {
  const initialize = jest.mocked(mermaid.initialize);
  initialize.mockClear();
  document.documentElement.dataset.theme = "light";
  document.documentElement.dataset.skin = "mist";
  document.documentElement.style.setProperty("--bg-base", "#EDF3ED");
  document.documentElement.style.setProperty("--ink", "#233C33");
  document.documentElement.style.setProperty("--accent", "#287653");

  mockedRender.mockResolvedValue({ svg: '<svg data-fake="1"></svg>' });
  await mount("flowchart LR\nA --> B", "done");

  const firstPrimary = (
    initialize.mock.calls[0]?.[0]?.themeVariables as { primaryColor?: string } | undefined
  )?.primaryColor;
  expect(firstPrimary).toBeTruthy();

  await act(async () => {
    document.documentElement.dataset.skin = "gold";
    document.documentElement.style.setProperty("--bg-base", "#F5F2EB");
    document.documentElement.style.setProperty("--ink", "#3F3620");
    document.documentElement.style.setProperty("--accent", "#946400");
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  const secondPrimary = (
    initialize.mock.calls[initialize.mock.calls.length - 1]?.[0]?.themeVariables as
      | { primaryColor?: string }
      | undefined
  )?.primaryColor;
  expect(secondPrimary).toBeTruthy();
  expect(secondPrimary).not.toBe(firstPrimary);
});

it("places the mermaid toolbar in the code block header to the left of the more menu without toggling collapse", async () => {
  mockedRender.mockResolvedValueOnce({ svg: '<svg data-fake="inline-toolbar"></svg>' });

  await act(async () => {
    root.render(
      React.createElement(
        I18nProvider,
        { locale: "zh-CN", persistLocale: false },
        React.createElement(
          ConversationMarkdownCode,
          { lang: "mermaid", block: true, streamStatus: "done" },
          "flowchart LR\nA --> B",
        ),
      ),
    );
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  expect(container.querySelector(".markdown-mermaid .markdown-mermaid-toolbar")).toBeNull();
  const extra = container.querySelector(".ant-collapse-extra");
  expect(extra).not.toBeNull();

  const inlineToolbar = extra?.querySelector(".markdown-mermaid-toolbar-inline");
  expect(inlineToolbar).not.toBeNull();
  expect(extra?.querySelector('[data-material-icon="content_copy"]')).toBeNull();
  const moreButton = extra?.querySelector<HTMLButtonElement>(
    'button[aria-label="更多操作"]',
  );
  expect(moreButton).not.toBeNull();
  expect(
    inlineToolbar!.compareDocumentPosition(moreButton!) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  const fullscreenButton = extra?.querySelector<HTMLButtonElement>(
    'button[aria-label="全屏预览 Mermaid 图"]',
  );
  expect(fullscreenButton).not.toBeNull();
  expect(
    fullscreenButton?.querySelector('[data-material-icon="expand_content"]'),
  ).not.toBeNull();
  expect(
    moreButton!.compareDocumentPosition(fullscreenButton!) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

  const zoomInButton = inlineToolbar?.querySelector<HTMLButtonElement>(
    'button[aria-label="放大 Mermaid 图"]',
  );
  expect(zoomInButton).not.toBeNull();
  await act(async () => {
    zoomInButton!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });

  expect(inlineToolbar?.querySelector(".markdown-mermaid-zoom")?.textContent).toBe("125%");
  expect(
    container
      .querySelector<HTMLElement>(".markdown-mermaid-svg")
      ?.style.getPropertyValue("--mermaid-zoom"),
  ).toBe("1.25");
  expect(container.querySelector(".ant-collapse-item-active")).toBeNull();
});

it("triggers copy-code, copy-image, and download-image from the mermaid more menu", async () => {
  mockedRender.mockResolvedValueOnce({
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"></svg>',
  });
  const fakeBlob = new Blob(["png-bytes"], { type: "image/png" });
  jest.spyOn(mermaidExport, "svgToPngBlob").mockResolvedValue(fakeBlob);

  const copyCode = jest.fn().mockResolvedValue(undefined);
  const copyImage = jest.fn(async (getBlob: () => Promise<Blob>) => {
    await getBlob();
  });
  const saveImage = jest.fn().mockResolvedValue(undefined);

  await act(async () => {
    root.render(
      React.createElement(
        I18nProvider,
        { locale: "zh-CN", persistLocale: false },
        React.createElement(
          ConversationMarkdownCode,
          {
            lang: "mermaid",
            block: true,
            streamStatus: "done",
            copyCode,
            copyImage,
            saveImage,
          },
          "flowchart LR\nA --> B",
        ),
      ),
    );
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  const moreButton = container.querySelector<HTMLButtonElement>(
    'button[aria-label="更多操作"]',
  );
  expect(moreButton).not.toBeNull();

  const clickMenuItem = async (label: string, expectedIcon: string) => {
    await act(async () => {
      moreButton!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const menuItems = Array.from(
      document.body.querySelectorAll<HTMLElement>(".ant-dropdown-menu-item"),
    );
    const target = menuItems.find((item) => item.textContent?.includes(label));
    expect(target).toBeDefined();
    expect(
      target?.querySelector(`[data-material-icon="${expectedIcon}"]`),
    ).not.toBeNull();
    await act(async () => {
      target!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };

  await clickMenuItem("复制为代码", "content_copy");
  expect(copyCode).toHaveBeenCalledWith("flowchart LR\nA --> B");

  await clickMenuItem("复制为图像", "content_copy");
  expect(copyImage).toHaveBeenCalledTimes(1);

  await clickMenuItem("下载图像", "download");
  expect(saveImage).toHaveBeenCalledWith(fakeBlob, "mermaid-diagram.png");
  expect(container.querySelector(".ant-collapse-item-active")).toBeNull();
});

it("keeps the standalone copy button for non-mermaid code blocks", async () => {
  await act(async () => {
    root.render(
      React.createElement(
        I18nProvider,
        { locale: "zh-CN", persistLocale: false },
        React.createElement(
          ConversationMarkdownCode,
          { lang: "ts", block: true, streamStatus: "done" },
          "const x = 1;",
        ),
      ),
    );
  });

  const extra = container.querySelector(".ant-collapse-extra");
  expect(extra?.querySelector('[data-material-icon="content_copy"]')).not.toBeNull();
  expect(extra?.querySelector('button[aria-label="更多操作"]')).toBeNull();
  expect(extra?.querySelector('button[aria-label="全屏预览 Mermaid 图"]')).toBeNull();
});

it("delegates fullscreen preview to openMermaidPreview when handled by host", async () => {
  mockedRender.mockResolvedValueOnce({
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 120"></svg>',
  });
  const openMermaidPreview = jest.fn().mockResolvedValue(true);

  await act(async () => {
    root.render(
      React.createElement(
        I18nProvider,
        { locale: "zh-CN", persistLocale: false },
        React.createElement(
          ConversationMarkdownCode,
          {
            lang: "mermaid",
            block: true,
            streamStatus: "done",
            openMermaidPreview,
          },
          "flowchart LR\nA --> B",
        ),
      ),
    );
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  const fullscreenButton = container.querySelector<HTMLButtonElement>(
    'button[aria-label="全屏预览 Mermaid 图"]',
  )!;
  await act(async () => {
    fullscreenButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  expect(openMermaidPreview).toHaveBeenCalledTimes(1);
  expect(openMermaidPreview.mock.calls[0][0]).toMatchObject({
    mimeType: "image/svg+xml",
    width: 240,
    height: 120,
  });
  expect(document.body.querySelector('[role="dialog"][aria-modal="true"]')).toBeNull();
  expect(container.querySelector(".ant-collapse-item-active")).toBeNull();
});

it("opens web fallback fullscreen lightbox without copy/download buttons when not handled by host", async () => {
  mockedRender.mockResolvedValueOnce({
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 150"></svg>',
  });
  const openMermaidPreview = jest.fn().mockResolvedValue(false);

  await act(async () => {
    root.render(
      React.createElement(
        I18nProvider,
        { locale: "zh-CN", persistLocale: false },
        React.createElement(
          ConversationMarkdownCode,
          {
            lang: "mermaid",
            block: true,
            streamStatus: "done",
            openMermaidPreview,
          },
          "flowchart LR\nA --> B",
        ),
      ),
    );
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  const fullscreenButton = container.querySelector<HTMLButtonElement>(
    'button[aria-label="全屏预览 Mermaid 图"]',
  )!;
  await act(async () => {
    fullscreenButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  const dialog = document.body.querySelector<HTMLElement>(
    '[role="dialog"][aria-modal="true"]',
  );
  expect(dialog).not.toBeNull();
  expect(dialog?.querySelector("img")?.getAttribute("src")).toContain(
    "data:image/svg+xml;charset=utf-8,",
  );
  expect(dialog?.querySelector('[data-material-icon="content_copy"]')).toBeNull();
  expect(dialog?.querySelector('[data-material-icon="download"]')).toBeNull();

  const zoomInButton = dialog?.querySelector<HTMLButtonElement>(
    'button[aria-label="放大 Mermaid 图"]',
  )!;
  await act(async () => {
    zoomInButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  expect(dialog?.textContent).toContain("125%");

  await act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  });
  expect(document.body.querySelector('[role="dialog"][aria-modal="true"]')).toBeNull();
  expect(container.querySelector(".ant-collapse-item-active")).toBeNull();
});

it("disables click/keyboard zoom and allows drag-to-pan only when zoomed in", async () => {
  mockedRender.mockResolvedValueOnce({ svg: '<svg data-fake="pan"></svg>' });

  await act(async () => {
    root.render(
      React.createElement(
        I18nProvider,
        { locale: "zh-CN", persistLocale: false },
        React.createElement(MarkdownMermaid, {
          code: "flowchart LR\nA --> B",
          streamStatus: "done",
        }),
      ),
    );
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  const viewport = container.querySelector<HTMLDivElement>(
    ".markdown-mermaid-viewport",
  )!;
  expect(viewport).not.toBeNull();
  viewport.setPointerCapture = jest.fn();
  viewport.releasePointerCapture = jest.fn();

  const dispatchPointer = (
    type: string,
    coords: { clientX: number; clientY: number },
  ) => {
    const ev = new MouseEvent(type, {
      bubbles: true,
      button: 0,
      clientX: coords.clientX,
      clientY: coords.clientY,
    });
    Object.defineProperty(ev, "pointerId", { value: 1 });
    viewport.dispatchEvent(ev);
  };

  // Default 100%: not pannable, no button role/tabindex, clicks and keys do not zoom, drag does not pan.
  expect(viewport.classList.contains("is-pannable")).toBe(false);
  expect(viewport.getAttribute("role")).toBeNull();
  expect(viewport.getAttribute("tabindex")).toBeNull();

  await act(async () => {
    dispatchPointer("pointerdown", { clientX: 50, clientY: 50 });
    dispatchPointer("pointerup", { clientX: 50, clientY: 50 });
    viewport.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    viewport.dispatchEvent(
      new KeyboardEvent("keydown", { key: " ", bubbles: true }),
    );
  });
  expect(container.querySelector(".markdown-mermaid-zoom")?.textContent).toBe(
    "100%",
  );

  await act(async () => {
    dispatchPointer("pointerdown", { clientX: 100, clientY: 100 });
    dispatchPointer("pointermove", { clientX: 60, clientY: 80 });
  });
  expect(viewport.classList.contains("is-dragging")).toBe(false);
  expect(viewport.scrollLeft).toBe(0);

  // Zoom in via toolbar -> > 100% -> becomes pannable, click still doesn't zoom, drag pans.
  const zoomInButton = container.querySelector<HTMLButtonElement>(
    'button[aria-label="放大 Mermaid 图"]',
  )!;
  await act(async () => {
    zoomInButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  expect(container.querySelector(".markdown-mermaid-zoom")?.textContent).toBe(
    "125%",
  );
  expect(viewport.classList.contains("is-pannable")).toBe(true);

  await act(async () => {
    dispatchPointer("pointerdown", { clientX: 100, clientY: 100 });
    dispatchPointer("pointerup", { clientX: 100, clientY: 100 });
  });
  expect(container.querySelector(".markdown-mermaid-zoom")?.textContent).toBe(
    "125%",
  );

  viewport.scrollLeft = 20;
  viewport.scrollTop = 10;
  await act(async () => {
    dispatchPointer("pointerdown", { clientX: 100, clientY: 100 });
    dispatchPointer("pointermove", { clientX: 70, clientY: 85 });
  });
  expect(viewport.classList.contains("is-dragging")).toBe(true);
  expect(viewport.scrollLeft).toBe(50);
  expect(viewport.scrollTop).toBe(25);

  await act(async () => {
    dispatchPointer("pointerup", { clientX: 70, clientY: 85 });
  });
  expect(viewport.classList.contains("is-dragging")).toBe(false);
  expect(container.querySelector(".markdown-mermaid-zoom")?.textContent).toBe(
    "125%",
  );
});

it("sets --mermaid-natural-width and strips inline max-width so zoom scales the SVG", async () => {
  mockedRender.mockResolvedValueOnce({
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" width="100%" style="max-width: 640px;"></svg>',
  });

  await act(async () => {
    root.render(
      React.createElement(
        I18nProvider,
        { locale: "zh-CN", persistLocale: false },
        React.createElement(MarkdownMermaid, {
          code: "flowchart LR\nA --> B",
          streamStatus: "done",
        }),
      ),
    );
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  const wrapper = container.querySelector<HTMLElement>(".markdown-mermaid-svg")!;
  const svg = wrapper.querySelector<SVGElement>("svg")!;
  expect(wrapper.style.getPropertyValue("--mermaid-natural-width")).toBe("640px");
  expect(svg.style.maxWidth).toBe("");
});

it("locks viewport height to its 100% height when zoomed in or out", async () => {
  mockedRender.mockResolvedValueOnce({
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 300"></svg>',
  });
  const rectSpy = jest
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains("markdown-mermaid-viewport")) {
        return {
          width: 600,
          height: 320,
          top: 0,
          left: 0,
          bottom: 320,
          right: 600,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        } as DOMRect;
      }
      return {
        width: 0,
        height: 0,
        top: 0,
        left: 0,
        bottom: 0,
        right: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      } as DOMRect;
    });

  try {
    await act(async () => {
      root.render(
        React.createElement(
          I18nProvider,
          { locale: "zh-CN", persistLocale: false },
          React.createElement(MarkdownMermaid, {
            code: "flowchart LR\nA --> B",
            streamStatus: "done",
          }),
        ),
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const viewport = container.querySelector<HTMLDivElement>(
      ".markdown-mermaid-viewport",
    )!;
    expect(viewport.style.height).toBe("");

    const zoomInButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="放大 Mermaid 图"]',
    )!;
    const zoomOutButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="缩小 Mermaid 图"]',
    )!;
    const resetButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="重置 Mermaid 图缩放"]',
    )!;

    await act(async () => {
      zoomInButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(viewport.style.height).toBe("320px");

    await act(async () => {
      zoomOutButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      zoomOutButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(viewport.style.height).toBe("320px");

    await act(async () => {
      resetButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(viewport.style.height).toBe("");
  } finally {
    rectSpy.mockRestore();
  }
});
