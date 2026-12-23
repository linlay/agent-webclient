/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { Simulate } from "react-dom/test-utils";
import { PdfDocumentViewer } from "./PdfDocumentViewer";
import { I18nProvider } from "@/shared/i18n";

const mockPageRender = jest.fn(() => ({ promise: Promise.resolve(), cancel: jest.fn() }));
const mockPageTexts = [
  "alpha first",
  "beta second",
  "gamma third",
  "delta target phrase",
  "epsilon fifth",
];

const mockDocumentProxy = {
  numPages: 5,
  getPage: jest.fn(async (pageNumber: number) => ({
    getViewport: ({ scale }: { scale: number }) => ({
      width: 600 * scale,
      height: 800 * scale,
    }),
    render: mockPageRender,
    getTextContent: async () => ({
      items: [{ str: mockPageTexts[pageNumber - 1] ?? "" }],
    }),
  })),
  destroy: jest.fn(async () => undefined),
};

jest.mock("@/features/viewers/lib/pdfWorkerUrl", () => ({
  getPdfWorkerSrc: () => "mock-worker.mjs",
}));

jest.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: jest.fn(() => ({
    promise: Promise.resolve(mockDocumentProxy),
    destroy: jest.fn(async () => undefined),
  })),
}));

async function flushPromises() {
  await act(async () => {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 25));
  });
}

function installLayoutGeometry(container: HTMLDivElement, pageHeight: number, gap = 16, paddingTop = 16) {
  container.style.paddingTop = `${paddingTop}px`;
  Object.defineProperty(container, "clientHeight", { configurable: true, value: 600 });
  Object.defineProperty(container, "scrollTop", { configurable: true, writable: true, value: 0 });
  container.getBoundingClientRect = () => ({
    top: 0,
    left: 0,
    right: 800,
    bottom: 600,
    width: 800,
    height: 600,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
  for (const el of Array.from(container.querySelectorAll<HTMLDivElement>("[data-pdf-page]"))) {
    const pageNum = Number(el.dataset.pdfPage);
    el.getBoundingClientRect = () => {
      const currentHeight = Number.parseFloat(el.style.height) || pageHeight;
      const top = paddingTop + (pageNum - 1) * (currentHeight + gap) - container.scrollTop;
      return {
        top,
        left: 100,
        right: 100 + (Number.parseFloat(el.style.width) || 600),
        bottom: top + currentHeight,
        width: Number.parseFloat(el.style.width) || 600,
        height: currentHeight,
        x: 100,
        y: top,
        toJSON: () => ({}),
      };
    };
  }
}

describe("PdfDocumentViewer", () => {
  const originalGetContext = HTMLCanvasElement.prototype.getContext;
  const originalRaf = globalThis.requestAnimationFrame;
  const originalCancelRaf = globalThis.cancelAnimationFrame;

  beforeEach(() => {
    jest.clearAllMocks();
    HTMLCanvasElement.prototype.getContext = jest.fn(() => ({} as CanvasRenderingContext2D)) as unknown as typeof HTMLCanvasElement.prototype.getContext;
    globalThis.requestAnimationFrame = ((callback: FrameRequestCallback) =>
      window.setTimeout(() => callback(0), 0)) as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = (id: number) => {
      window.clearTimeout(id);
    };
  });

  afterEach(() => {
    HTMLCanvasElement.prototype.getContext = originalGetContext;
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCancelRaf;
  });

  it("renders continuous placeholders with lazy canvases, scroll sync, navigation, search, and zoom", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const actEnv = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
    actEnv.IS_REACT_ACT_ENVIRONMENT = true;

    try {
      await act(async () => {
        root.render(
          <I18nProvider locale="zh-CN" persistLocale={false}>
            <PdfDocumentViewer url="blob:mock-pdf" title="guide.pdf" />
          </I18nProvider>,
        );
      });
      await flushPromises();

      const scrollContainer = container.querySelector<HTMLDivElement>("[tabindex='0']")!;
      expect(scrollContainer).not.toBeNull();
      installLayoutGeometry(scrollContainer, 1000);

      // 1. All 5 placeholders rendered, only initial window (1..3) has canvases
      expect(container.querySelectorAll("[data-pdf-page]").length).toBe(5);
      expect(container.querySelector("[data-pdf-page='1'] canvas")).not.toBeNull();
      expect(container.querySelector("[data-pdf-page='2'] canvas")).not.toBeNull();
      expect(container.querySelector("[data-pdf-page='3'] canvas")).not.toBeNull();
      expect(container.querySelector("[data-pdf-page='4'] canvas")).toBeNull();
      expect(container.querySelector("[data-pdf-page='5'] canvas")).toBeNull();

      // 2. Scrolling to page 5 updates active page number and shifts render window
      await act(async () => {
        scrollContainer.scrollTop = 16 + 4 * (1000 + 16);
        Simulate.scroll(scrollContainer);
      });
      await flushPromises();
      const pageInput = container.querySelector<HTMLInputElement>("input[role='spinbutton']")!;
      expect(pageInput.value).toBe("5");
      expect(container.querySelector("[data-pdf-page='1'] canvas")).toBeNull();
      expect(container.querySelector("[data-pdf-page='4'] canvas")).not.toBeNull();
      expect(container.querySelector("[data-pdf-page='5'] canvas")).not.toBeNull();

      // 3. Prev button and search jump update active page and scrollTop
      const prevButton = Array.from(container.querySelectorAll("button")).find((btn) => btn.textContent?.includes("上一页"))!;
      const nextButton = Array.from(container.querySelectorAll("button")).find((btn) => btn.textContent?.includes("下一页"))!;
      await act(async () => {
        Simulate.click(prevButton);
      });
      await flushPromises();
      expect(pageInput.value).toBe("4");
      expect(scrollContainer.scrollTop).toBe(3 * (1000 + 16));

      await act(async () => {
        Simulate.click(nextButton);
      });
      await flushPromises();
      expect(pageInput.value).toBe("5");

      // User wheel clears pending programmatic navigation
      await act(async () => {
        Simulate.wheel(scrollContainer);
        scrollContainer.scrollTop = 0;
        Simulate.scroll(scrollContainer);
      });
      await flushPromises();
      expect(pageInput.value).toBe("1");

      // Search jumps to page 4
      const searchInput = container.querySelector<HTMLInputElement>("input[placeholder='搜索 PDF']")!;
      const findButton = Array.from(container.querySelectorAll("button")).find((btn) => btn.textContent?.replace(/\s+/g, "") === "查找")!;
      await act(async () => {
        searchInput.value = "delta target";
        Simulate.change(searchInput);
      });
      await act(async () => {
        Simulate.click(findButton);
      });
      await flushPromises();
      expect(pageInput.value).toBe("4");
      expect(container.textContent).toContain("已在第 4 页找到");

      // 4. Zoom updates percentage indicator and placeholder dimensions
      const zoomInButton = Array.from(container.querySelectorAll("button")).find((btn) => btn.textContent === "+")!;
      const zoomOutButton = Array.from(container.querySelectorAll("button")).find((btn) => btn.textContent === "−")!;
      expect(container.textContent).toContain("125%");
      await act(async () => {
        Simulate.click(zoomInButton);
      });
      await flushPromises();
      expect(container.textContent).toContain("150%");
      expect(container.querySelector<HTMLDivElement>("[data-pdf-page='1']")?.style.width).toBe("900px");
      expect(container.querySelector<HTMLDivElement>("[data-pdf-page='1']")?.style.height).toBe("1200px");

      await act(async () => {
        Simulate.click(zoomOutButton);
      });
      await flushPromises();
      expect(container.textContent).toContain("125%");
      expect(container.querySelector<HTMLDivElement>("[data-pdf-page='1']")?.style.width).toBe("750px");
      expect(container.querySelector<HTMLDivElement>("[data-pdf-page='1']")?.style.height).toBe("1000px");
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
