import { bindCssModuleClasses } from "@/shared/utils/cssModuleClasses";
import sharedPresentation from "@/shared/ui/Presentation.module.css";
import React from "react";
import { Button, Input, InputNumber, Space } from "antd";
import {
  GlobalWorkerOptions,
  getDocument,
  type PDFDocumentProxy,
  type RenderTask,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import { getPdfWorkerSrc } from "@/features/viewers/lib/pdfWorkerUrl";
import {
  clampPdfPage,
  computePdfCanvasOutputScale,
  computePdfRestoredScrollTop,
  computePdfViewportState,
  computePdfZoomAnchor,
  type PdfPageBounds,
  type PdfPageSize,
  type PdfRenderRange,
  type PdfZoomAnchor,
} from "@/features/viewers/lib/pdfViewerLayout";
import { t } from "@/shared/i18n";
const presentationClasses = bindCssModuleClasses({ ...sharedPresentation });


GlobalWorkerOptions.workerSrc = getPdfWorkerSrc();

const DEFAULT_PAGE_SIZE: PdfPageSize = { width: 612, height: 792 };
const RENDER_OVERSCAN = 2;
const MIN_SCALE = 0.5;
const MAX_SCALE = 3;
const SCALE_STEP = 0.25;

const PdfPageCanvas: React.FC<{
  documentProxy: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  width: number;
  height: number;
  shouldRender: boolean;
  onMeasured: (pageNumber: number, width: number, height: number) => void;
  onRenderError: () => void;
  registerElement: (pageNumber: number, element: HTMLDivElement | null) => void;
}> = React.memo(({
  documentProxy,
  pageNumber,
  scale,
  width,
  height,
  shouldRender,
  onMeasured,
  onRenderError,
  registerElement,
}) => {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const setWrapperRef = React.useCallback((element: HTMLDivElement | null) => {
    registerElement(pageNumber, element);
  }, [pageNumber, registerElement]);

  React.useEffect(() => {
    if (!shouldRender) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;
    let renderTask: RenderTask | null = null;
    void documentProxy.getPage(pageNumber).then((page) => {
      if (disposed) return;
      const baseViewport = page.getViewport({ scale: 1 });
      onMeasured(pageNumber, baseViewport.width, baseViewport.height);
      const viewport = page.getViewport({ scale });
      const outputScale = computePdfCanvasOutputScale(
        viewport.width,
        viewport.height,
        globalThis.devicePixelRatio,
      );
      const context = canvas.getContext("2d");
      if (!context) return;
      canvas.width = Math.max(1, Math.floor(viewport.width * outputScale));
      canvas.height = Math.max(1, Math.floor(viewport.height * outputScale));
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;
      renderTask = page.render({
        canvas,
        canvasContext: context,
        viewport,
        transform: outputScale === 1 ? undefined : [outputScale, 0, 0, outputScale, 0, 0],
      });
      return renderTask.promise;
    }).catch((reason: unknown) => {
      if (!disposed && String(reason).toLowerCase().includes("cancel") === false) {
        onRenderError();
      }
    });
    return () => {
      disposed = true;
      renderTask?.cancel();
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [documentProxy, pageNumber, scale, shouldRender, onMeasured, onRenderError]);

  return (
    <div
      ref={setWrapperRef}
      data-pdf-page={pageNumber}
      style={{ width: Math.max(1, Math.floor(width)), height: Math.max(1, Math.floor(height)) }}
      className="tw:relative tw:shrink-0 tw:bg-white tw:shadow-lg"
    >
      {shouldRender ? <canvas key={scale} ref={canvasRef} className="tw:block" /> : null}
    </div>
  );
});

PdfPageCanvas.displayName = "PdfPageCanvas";

export const PdfDocumentViewer: React.FC<{
  url: string;
  title: string;
}> = ({ url, title }) => {
  const scrollContainerRef = React.useRef<HTMLDivElement | null>(null);
  const pageElementsRef = React.useRef(new Map<number, HTMLDivElement>());
  const pendingNavigationPageRef = React.useRef<number | null>(null);
  const pendingZoomAnchorRef = React.useRef<PdfZoomAnchor | null>(null);
  const scrollRafRef = React.useRef<number | null>(null);
  const [documentProxy, setDocumentProxy] = React.useState<PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = React.useState(1);
  const [renderRange, setRenderRange] = React.useState<PdfRenderRange>({ start: 1, end: 1 });
  const [defaultPageSize, setDefaultPageSize] = React.useState<PdfPageSize>(DEFAULT_PAGE_SIZE);
  const [pageSizes, setPageSizes] = React.useState<Record<number, PdfPageSize>>({});
  const [scale, setScale] = React.useState(1.25);
  const [query, setQuery] = React.useState("");
  const [searching, setSearching] = React.useState(false);
  const [status, setStatus] = React.useState("");
  const [error, setError] = React.useState("");

  const registerElement = React.useCallback((page: number, element: HTMLDivElement | null) => {
    if (element) pageElementsRef.current.set(page, element);
    else pageElementsRef.current.delete(page);
  }, []);

  const handlePageMeasured = React.useCallback((page: number, width: number, height: number) => {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
    setPageSizes((previous) => {
      const current = previous[page] ?? defaultPageSize;
      if (Math.abs(current.width - width) < 1 && Math.abs(current.height - height) < 1) {
        return previous;
      }
      return { ...previous, [page]: { width, height } };
    });
  }, [defaultPageSize]);

  const handleRenderError = React.useCallback(() => {
    setError(t("contentViewer.pdf.failed"));
  }, []);

  const measurePageBounds = React.useCallback((): PdfPageBounds[] => {
    const container = scrollContainerRef.current;
    if (!container) return [];
    const containerTop = container.getBoundingClientRect().top;
    const bounds: PdfPageBounds[] = [];
    for (const [page, element] of pageElementsRef.current.entries()) {
      const rect = element.getBoundingClientRect();
      bounds.push({
        pageNumber: page,
        top: rect.top - containerTop,
        bottom: rect.bottom - containerTop,
      });
    }
    bounds.sort((left, right) => left.pageNumber - right.pageNumber);
    return bounds;
  }, []);

  const syncViewport = React.useCallback(() => {
    if (!documentProxy) return;
    const container = scrollContainerRef.current;
    if (!container) return;
    const bounds = measurePageBounds();
    const next = computePdfViewportState(
      bounds,
      container.clientHeight,
      documentProxy.numPages,
      RENDER_OVERSCAN,
    );
    setRenderRange((current) => (
      current.start === next.renderRange.start && current.end === next.renderRange.end
        ? current
        : next.renderRange
    ));
    if (pendingNavigationPageRef.current === null) {
      setPageNumber((current) => (current === next.activePage ? current : next.activePage));
    }
  }, [documentProxy, measurePageBounds]);

  const clearPendingNavigation = React.useCallback(() => {
    pendingNavigationPageRef.current = null;
  }, []);

  const scrollToPage = React.useCallback((targetPage: number) => {
    if (!documentProxy) return;
    const clamped = clampPdfPage(targetPage, documentProxy.numPages);
    pendingNavigationPageRef.current = clamped;
    setPageNumber(clamped);
    setRenderRange({
      start: Math.max(1, clamped - RENDER_OVERSCAN),
      end: Math.min(documentProxy.numPages, clamped + RENDER_OVERSCAN),
    });
    const container = scrollContainerRef.current;
    const pageElement = pageElementsRef.current.get(clamped);
    if (!container || !pageElement) return;
    const containerRect = container.getBoundingClientRect();
    const pageRect = pageElement.getBoundingClientRect();
    const paddingTop = Number.parseFloat(globalThis.getComputedStyle(container).paddingTop) || 0;
    container.scrollTop = Math.max(0, Math.round(container.scrollTop + (pageRect.top - containerRect.top) - paddingTop));
  }, [documentProxy]);

  const updateScale = React.useCallback((nextScale: number) => {
    const clamped = Math.max(MIN_SCALE, Math.min(MAX_SCALE, nextScale));
    if (clamped === scale) return;
    pendingZoomAnchorRef.current = computePdfZoomAnchor(measurePageBounds(), pageNumber);
    setScale(clamped);
  }, [measurePageBounds, pageNumber, scale]);

  React.useEffect(() => {
    const loadingTask = getDocument({ url });
    let disposed = false;
    pendingNavigationPageRef.current = null;
    pendingZoomAnchorRef.current = null;
    pageElementsRef.current.clear();
    if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0;
    setDocumentProxy(null);
    setPageNumber(1);
    setRenderRange({ start: 1, end: 1 });
    setDefaultPageSize(DEFAULT_PAGE_SIZE);
    setPageSizes({});
    setError("");
    setStatus(t("contentViewer.pdf.loading"));
    void loadingTask.promise.then(async (pdf) => {
      if (disposed) {
        void pdf.destroy();
        return;
      }
      let initialSize = DEFAULT_PAGE_SIZE;
      try {
        const firstPage = await pdf.getPage(1);
        const firstViewport = firstPage.getViewport({ scale: 1 });
        if (firstViewport.width > 0 && firstViewport.height > 0) {
          initialSize = { width: firstViewport.width, height: firstViewport.height };
        }
      } catch {
        // Fall back to US Letter proportions when page 1 cannot be pre-measured.
      }
      if (disposed) {
        void pdf.destroy();
        return;
      }
      setDefaultPageSize(initialSize);
      setRenderRange({ start: 1, end: Math.min(pdf.numPages, 1 + RENDER_OVERSCAN) });
      setDocumentProxy(pdf);
      setStatus("");
    }).catch(() => {
      if (!disposed) {
        setStatus("");
        setError(t("contentViewer.pdf.failed"));
      }
    });
    return () => {
      disposed = true;
      void loadingTask.destroy();
    };
  }, [url]);

  React.useLayoutEffect(() => {
    if (!documentProxy) return;
    const anchor = pendingZoomAnchorRef.current;
    const container = scrollContainerRef.current;
    if (anchor && container) {
      const pageElement = pageElementsRef.current.get(anchor.pageNumber);
      if (pageElement) {
        const containerRect = container.getBoundingClientRect();
        const pageRect = pageElement.getBoundingClientRect();
        container.scrollTop = computePdfRestoredScrollTop(
          container.scrollTop,
          pageRect.top - containerRect.top,
          pageRect.height,
          anchor.offsetRatio,
        );
      }
      pendingZoomAnchorRef.current = null;
    }
    syncViewport();
  }, [documentProxy, scale, syncViewport]);

  React.useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      syncViewport();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [syncViewport]);

  React.useEffect(() => () => {
    if (scrollRafRef.current !== null) {
      cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = null;
    }
  }, []);

  const handleScroll = React.useCallback(() => {
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      syncViewport();
    });
  }, [syncViewport]);

  const search = async () => {
    const normalized = query.trim().toLocaleLowerCase();
    if (!documentProxy || !normalized || searching) return;
    setSearching(true);
    setStatus("");
    try {
      for (let offset = 0; offset < documentProxy.numPages; offset += 1) {
        const candidate = ((pageNumber + offset) % documentProxy.numPages) + 1;
        const page = await documentProxy.getPage(candidate);
        const content = await page.getTextContent();
        const text = content.items
          .map((item) => "str" in item ? item.str : "")
          .join(" ")
          .toLocaleLowerCase();
        if (text.includes(normalized)) {
          scrollToPage(candidate);
          setStatus(t("contentViewer.pdf.found", { page: candidate }));
          return;
        }
      }
      setStatus(t("contentViewer.pdf.notFound"));
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="tw:flex tw:min-h-0 tw:flex-1 tw:flex-col tw:overflow-hidden" aria-label={title}>
      <div className="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-2 tw:border-b tw:border-line-soft tw:px-2 tw:py-1.5">
        <Space size={6}>
          <Button size="small" disabled={!documentProxy || pageNumber <= 1} onClick={() => scrollToPage(pageNumber - 1)}>
            {t("contentViewer.pdf.previous")}
          </Button>
          <InputNumber
            size="small"
            min={1}
            max={documentProxy?.numPages || 1}
            value={pageNumber}
            onChange={(value) => {
              if (typeof value === "number" && Number.isFinite(value)) scrollToPage(value);
            }}
          />
          <span>/ {documentProxy?.numPages || "–"}</span>
          <Button size="small" disabled={!documentProxy || pageNumber >= documentProxy.numPages} onClick={() => scrollToPage(pageNumber + 1)}>
            {t("contentViewer.pdf.next")}
          </Button>
          <Button size="small" onClick={() => updateScale(scale - SCALE_STEP)}>−</Button>
          <span>{Math.round(scale * 100)}%</span>
          <Button size="small" onClick={() => updateScale(scale + SCALE_STEP)}>+</Button>
        </Space>
        <Space.Compact>
          <Input
            size="small"
            allowClear
            value={query}
            placeholder={t("contentViewer.pdf.search")}
            onChange={(event) => setQuery(event.target.value)}
            onPressEnter={() => void search()}
          />
          <Button size="small" loading={searching} onClick={() => void search()}>{t("contentViewer.pdf.searchAction")}</Button>
        </Space.Compact>
      </div>
      {error ? <div role="alert" className={presentationClasses("status-line tw:m-2.5")}>{error}</div> : null}
      {status ? <div aria-live="polite" className="tw:px-3 tw:py-1 tw:text-xs tw:text-ink-muted">{status}</div> : null}
      <div
        ref={scrollContainerRef}
        tabIndex={0}
        onScroll={handleScroll}
        onWheel={clearPendingNavigation}
        onPointerDown={clearPendingNavigation}
        onTouchStart={clearPendingNavigation}
        onKeyDown={clearPendingNavigation}
        className="tw:min-h-0 tw:flex-1 tw:overflow-auto tw:bg-[color-mix(in_srgb,var(--bg-input)_70%,#808080)] tw:p-4 tw:outline-none"
      >
        {documentProxy ? (
          <div className="tw:flex tw:w-max tw:min-w-full tw:flex-col tw:items-center tw:gap-4">
            {Array.from({ length: documentProxy.numPages }, (_, index) => {
              const currentPage = index + 1;
              const pageSize = pageSizes[currentPage] ?? defaultPageSize;
              return (
                <PdfPageCanvas
                  key={currentPage}
                  documentProxy={documentProxy}
                  pageNumber={currentPage}
                  scale={scale}
                  width={pageSize.width * scale}
                  height={pageSize.height * scale}
                  shouldRender={currentPage >= renderRange.start && currentPage <= renderRange.end}
                  onMeasured={handlePageMeasured}
                  onRenderError={handleRenderError}
                  registerElement={registerElement}
                />
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
};
