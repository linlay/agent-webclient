/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nProvider } from "@/shared/i18n";
import { ConversationMarkdownCode } from "./ConversationMarkdownCode";
import { DiagramSaveContext } from "./DiagramSaveContext";
import * as mermaidExport from "./mermaidExport";

const mockSetOption = jest.fn();
const mockDispose = jest.fn();
const mockResize = jest.fn();
const mockSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200"></rect></svg>';
const mockSvgDataUrl = `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(mockSvg)}`;
const mockGetSvgDataURL = jest.fn(() => mockSvgDataUrl);
const mockRenderToSVGString = jest.fn(() => mockSvg);
const mockChart = {
  setOption: mockSetOption,
  dispose: mockDispose,
  resize: mockResize,
  getSvgDataURL: mockGetSvgDataURL,
  renderToSVGString: mockRenderToSVGString,
};
jest.mock("echarts", () => ({
  init: () => mockChart,
}));

Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
});

const ECHARTS_CODE = '{"series":[{"type":"bar","data":[1,2]}]}';
const SVG_CODE = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><text x="0" y="20">chart</text></svg>';

let root: Root;
let container: HTMLDivElement;

const flush = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

const renderCode = async (
  lang: string,
  code: string,
  props: Partial<React.ComponentProps<typeof ConversationMarkdownCode>> = {},
  streamStatus: "loading" | "done" = "done",
) => {
  await act(async () => {
    root.render(
      <I18nProvider locale="zh-CN" persistLocale={false}>
        <ConversationMarkdownCode lang={lang} block streamStatus={streamStatus} {...props}>
          {code}
        </ConversationMarkdownCode>
      </I18nProvider>,
    );
  });
  await flush();
};

const openMoreMenu = async () => {
  const moreButton = container.querySelector<HTMLButtonElement>(
    'button[aria-label="更多操作"]',
  )!;
  expect(moreButton).not.toBeNull();
  await act(async () => {
    moreButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

const findMenuItem = (label: string) =>
  Array.from(
    document.body.querySelectorAll<HTMLElement>(".ant-dropdown-menu-item"),
  ).find((item) => item.textContent?.includes(label));

const clickMenuItem = async (label: string) => {
  await openMoreMenu();
  const item = findMenuItem(label);
  expect(item).toBeDefined();
  await act(async () => {
    item!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

beforeEach(() => {
  mockSetOption.mockReset();
  mockDispose.mockReset();
  mockResize.mockReset();
  mockGetSvgDataURL.mockClear();
  mockRenderToSVGString.mockClear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.querySelectorAll(".ant-dropdown").forEach((node) => node.remove());
  jest.restoreAllMocks();
});

const createActions = () => {
  const fakeBlob = new Blob(["png-bytes"], { type: "image/png" });
  jest.spyOn(mermaidExport, "svgToPngBlob").mockResolvedValue(fakeBlob);
  const copyCode = jest.fn().mockResolvedValue(undefined);
  const copyImage = jest.fn(async (getBlob: () => Promise<Blob>) => {
    await getBlob();
  });
  const saveImage = jest.fn().mockResolvedValue(undefined);
  const openMermaidPreview = jest.fn().mockResolvedValue(true);
  return { fakeBlob, copyCode, copyImage, saveImage, openMermaidPreview };
};

it("uses the app save provider for read-only previews and respects cancellation", async () => {
  const { fakeBlob } = createActions();
  const save = jest.fn().mockResolvedValue({ status: "canceled" });
  await act(async () => {
    root.render(
      <I18nProvider locale="zh-CN" persistLocale={false}>
        <DiagramSaveContext.Provider value={save}>
          <ConversationMarkdownCode lang="echarts" block streamStatus="done">
            {ECHARTS_CODE}
          </ConversationMarkdownCode>
        </DiagramSaveContext.Provider>
      </I18nProvider>,
    );
  });
  await flush();
  await clickMenuItem("下载图像");
  expect(save).toHaveBeenCalledWith(fakeBlob, { filename: "echarts-diagram.png" });
  expect(container.querySelector('[role="status"]')).toBeNull();
});

it("downloads a PNG in an exported document without an app save callback", async () => {
  const { fakeBlob } = createActions();
  const createObjectURL = jest.fn(() => "blob:export-chart");
  const revokeObjectURL = jest.fn();
  const original = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL };
  Object.assign(URL, { createObjectURL, revokeObjectURL });
  const click = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  try {
    await renderCode("echarts", ECHARTS_CODE);
    await clickMenuItem("下载图像");
    await flush();
    expect(createObjectURL).toHaveBeenCalledWith(fakeBlob);
    expect(click).toHaveBeenCalledTimes(1);
    expect(click.mock.instances[0]).toMatchObject({
      download: "echarts-diagram.png", href: "blob:export-chart", isConnected: false,
    });
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:export-chart");
  } finally {
    Object.assign(URL, original);
  }
});

it("keeps echarts header menu and fullscreen without zoom controls", async () => {
  const { fakeBlob, copyCode, copyImage, saveImage, openMermaidPreview } =
    createActions();
  await renderCode("echarts", ECHARTS_CODE, {
    copyCode,
    copyImage,
    saveImage,
    openMermaidPreview,
  });

  const extra = container.querySelector(".ant-collapse-extra")!;
  expect(extra.querySelector(".markdown-mermaid-toolbar-inline")).toBeNull();
  expect(extra.querySelector('button[aria-label="放大图表"]')).toBeNull();
  expect(extra.querySelector('button[aria-label="更多操作"]')).not.toBeNull();
  const fullscreenButton = extra.querySelector<HTMLButtonElement>(
    'button[aria-label="全屏预览图表"]',
  )!;
  expect(fullscreenButton).not.toBeNull();

  await clickMenuItem("复制为代码");
  expect(copyCode).toHaveBeenCalledWith(ECHARTS_CODE);

  await clickMenuItem("复制为图像");
  expect(copyImage).toHaveBeenCalledTimes(1);
  expect(mermaidExport.svgToPngBlob).toHaveBeenCalledWith(
    mockSvg,
    expect.any(String),
  );

  await clickMenuItem("下载图像");
  expect(saveImage).toHaveBeenCalledWith(fakeBlob, "echarts-diagram.png");

  await act(async () => {
    const button = container.querySelector<HTMLButtonElement>(
      'button[aria-label="全屏预览图表"]',
    )!;
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(openMermaidPreview).toHaveBeenCalledWith(
    expect.objectContaining({
      title: "ECharts",
      mimeType: "image/svg+xml",
      width: 320,
      height: 200,
    }),
  );
  expect(container.querySelector(".ant-collapse-item-active")).toBeNull();
});

it("keeps echarts image actions disabled while the chart is still streaming", async () => {
  const copyCode = jest.fn().mockResolvedValue(undefined);
  await renderCode(
    "echarts",
    '{"series":[',
    { copyCode },
    "loading",
  );

  const fullscreenButton = container.querySelector<HTMLButtonElement>(
    'button[aria-label="全屏预览图表"]',
  )!;
  expect(fullscreenButton.disabled).toBe(true);

  await openMoreMenu();
  expect(findMenuItem("复制为代码")?.className).not.toContain(
    "ant-dropdown-menu-item-disabled",
  );
  expect(findMenuItem("复制为图像")?.className).toContain(
    "ant-dropdown-menu-item-disabled",
  );
  expect(findMenuItem("下载图像")?.className).toContain(
    "ant-dropdown-menu-item-disabled",
  );
});

it("aligns svg header actions with mermaid once the preview loads", async () => {
  const { fakeBlob, copyCode, copyImage, saveImage, openMermaidPreview } =
    createActions();
  await renderCode("svg", SVG_CODE, {
    copyCode,
    copyImage,
    saveImage,
    openMermaidPreview,
  });

  const fullscreenButton = container.querySelector<HTMLButtonElement>(
    'button[aria-label="全屏预览图表"]',
  )!;
  expect(fullscreenButton.disabled).toBe(true);

  await openMoreMenu();
  expect(findMenuItem("复制为代码")?.className).not.toContain(
    "ant-dropdown-menu-item-disabled",
  );
  expect(findMenuItem("复制为图像")?.className).toContain(
    "ant-dropdown-menu-item-disabled",
  );
  expect(findMenuItem("下载图像")?.className).toContain(
    "ant-dropdown-menu-item-disabled",
  );
  await act(async () => {
    findMenuItem("复制为代码")!.dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(copyCode).toHaveBeenCalledWith(SVG_CODE);

  const image = container.querySelector<HTMLImageElement>("img")!;
  expect(image.hidden).toBe(true);
  await act(async () => {
    image.dispatchEvent(new Event("load"));
  });

  expect(image.hidden).toBe(false);
  const extra = container.querySelector(".ant-collapse-extra")!;
  expect(extra.querySelector(".markdown-mermaid-toolbar-inline")).not.toBeNull();
  const zoomInButton = extra.querySelector<HTMLButtonElement>(
    'button[aria-label="放大图表"]',
  )!;
  expect(zoomInButton).not.toBeNull();
  expect(
    container.querySelector<HTMLButtonElement>('button[aria-label="全屏预览图表"]')
      ?.disabled,
  ).toBe(false);

  await act(async () => {
    zoomInButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  expect(extra.textContent).toContain("125%");
  expect(image.style.width).toBe("calc(100% * 1.25)");
  expect(image.style.maxWidth).toBe("none");
  expect(
    container.querySelector(".markdown-svg-viewport")?.classList.contains("is-pannable"),
  ).toBe(true);

  await clickMenuItem("复制为图像");
  expect(copyImage).toHaveBeenCalledTimes(1);
  expect(mermaidExport.svgToPngBlob).toHaveBeenCalledWith(
    SVG_CODE,
    expect.any(String),
  );

  await clickMenuItem("下载图像");
  expect(saveImage).toHaveBeenCalledWith(fakeBlob, "svg-diagram.png");

  await act(async () => {
    const button = container.querySelector<HTMLButtonElement>(
      'button[aria-label="全屏预览图表"]',
    )!;
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(openMermaidPreview).toHaveBeenCalledWith(
    expect.objectContaining({
      title: "SVG",
      mimeType: "image/svg+xml",
      width: 100,
      height: 50,
    }),
  );
  expect(container.querySelector(".ant-collapse-item-active")).toBeNull();
});
