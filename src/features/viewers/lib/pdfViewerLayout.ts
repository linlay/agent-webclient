export type PdfPageBounds = {
  pageNumber: number;
  top: number;
  bottom: number;
};

export type PdfPageSize = {
  width: number;
  height: number;
};

export type PdfRenderRange = {
  start: number;
  end: number;
};

export type PdfZoomAnchor = {
  pageNumber: number;
  offsetRatio: number;
};

export function clampPdfPage(page: number, numPages: number): number {
  const maxPage = Math.max(1, numPages);
  if (!Number.isFinite(page)) return 1;
  return Math.max(1, Math.min(maxPage, Math.round(page)));
}

function intervalDistance(top: number, bottom: number, point: number): number {
  if (point < top) return top - point;
  if (point > bottom) return point - bottom;
  return 0;
}

export function computePdfViewportState(
  pages: ReadonlyArray<PdfPageBounds>,
  viewportHeight: number,
  numPages: number,
  overscan = 2,
): { activePage: number; renderRange: PdfRenderRange } {
  const maxPage = Math.max(1, numPages);
  const safeOverscan = Math.max(0, Math.floor(overscan));
  if (pages.length === 0) {
    return {
      activePage: 1,
      renderRange: { start: 1, end: Math.min(maxPage, 1 + safeOverscan) },
    };
  }

  let activePage = pages[0].pageNumber;
  let maxOverlap = 0;
  let firstVisible: number | null = null;
  let lastVisible: number | null = null;

  for (const page of pages) {
    const overlap = Math.max(0, Math.min(page.bottom, viewportHeight) - Math.max(page.top, 0));
    if (overlap > maxOverlap || (overlap > 0 && overlap === maxOverlap && page.pageNumber < activePage)) {
      maxOverlap = overlap;
      activePage = page.pageNumber;
    }
    if (page.bottom > 0 && page.top < viewportHeight) {
      if (firstVisible === null || page.pageNumber < firstVisible) firstVisible = page.pageNumber;
      if (lastVisible === null || page.pageNumber > lastVisible) lastVisible = page.pageNumber;
    }
  }

  if (maxOverlap === 0) {
    const center = Math.max(0, viewportHeight) / 2;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const page of pages) {
      const distance = intervalDistance(page.top, page.bottom, center);
      if (
        distance < bestDistance ||
        (distance === bestDistance && page.pageNumber < activePage)
      ) {
        bestDistance = distance;
        activePage = page.pageNumber;
      }
    }
  }

  const clampedActive = clampPdfPage(activePage, maxPage);
  const rangeFirst = firstVisible === null ? clampedActive : Math.min(firstVisible, clampedActive);
  const rangeLast = lastVisible === null ? clampedActive : Math.max(lastVisible, clampedActive);

  return {
    activePage: clampedActive,
    renderRange: {
      start: Math.max(1, rangeFirst - safeOverscan),
      end: Math.min(maxPage, rangeLast + safeOverscan),
    },
  };
}

export function computePdfZoomAnchor(
  pages: ReadonlyArray<PdfPageBounds>,
  activePage: number,
): PdfZoomAnchor | null {
  if (pages.length === 0) return null;
  const target = pages.find((page) => page.pageNumber === activePage) ?? pages[0];
  const height = Math.max(1, target.bottom - target.top);
  return {
    pageNumber: target.pageNumber,
    offsetRatio: Math.max(0, Math.min(1, -target.top / height)),
  };
}

export function computePdfRestoredScrollTop(
  currentScrollTop: number,
  pageTopRelativeToViewport: number,
  pageHeight: number,
  offsetRatio: number,
): number {
  return Math.max(0, Math.round(currentScrollTop + pageTopRelativeToViewport + pageHeight * offsetRatio));
}

export function computePdfCanvasOutputScale(
  viewportWidth: number,
  viewportHeight: number,
  devicePixelRatio = 1,
  maxCanvasSide = 4096,
): number {
  const rawScale = Math.max(1, devicePixelRatio || 1);
  const maxAllowed = maxCanvasSide / Math.max(1, viewportWidth, viewportHeight);
  return Math.min(rawScale, Math.max(1, maxAllowed));
}
