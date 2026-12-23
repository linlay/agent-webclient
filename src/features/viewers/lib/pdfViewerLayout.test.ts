import {
  clampPdfPage,
  computePdfCanvasOutputScale,
  computePdfRestoredScrollTop,
  computePdfViewportState,
  computePdfZoomAnchor,
} from "./pdfViewerLayout";

describe("pdfViewerLayout", () => {
  it("clamps page numbers into valid document bounds", () => {
    expect(clampPdfPage(0, 5)).toBe(1);
    expect(clampPdfPage(-3, 5)).toBe(1);
    expect(clampPdfPage(9, 5)).toBe(5);
    expect(clampPdfPage(2.6, 5)).toBe(3);
    expect(clampPdfPage(Number.NaN, 5)).toBe(1);
    expect(clampPdfPage(2, 0)).toBe(1);
  });

  it("selects the page with the greatest visible overlap and applies overscan", () => {
    const pages = [
      { pageNumber: 1, top: -600, bottom: 200 },
      { pageNumber: 2, top: 216, bottom: 1016 },
      { pageNumber: 3, top: 1032, bottom: 1832 },
      { pageNumber: 4, top: 1848, bottom: 2648 },
      { pageNumber: 5, top: 2664, bottom: 3464 },
    ];
    expect(computePdfViewportState(pages, 600, 5, 1)).toEqual({
      activePage: 2,
      renderRange: { start: 1, end: 3 },
    });
  });

  it("falls back to the nearest page when the viewport lies inside a gap", () => {
    const pages = [
      { pageNumber: 1, top: -400, bottom: -10 },
      { pageNumber: 2, top: 150, bottom: 950 },
    ];
    expect(computePdfViewportState(pages, 100, 2, 2)).toEqual({
      activePage: 1,
      renderRange: { start: 1, end: 2 },
    });
  });

  it("computes zoom anchor and restored scroll position", () => {
    const pages = [
      { pageNumber: 1, top: -820, bottom: -20 },
      { pageNumber: 2, top: -200, bottom: 600 },
    ];
    expect(computePdfZoomAnchor(pages, 2)).toEqual({
      pageNumber: 2,
      offsetRatio: 0.25,
    });
    expect(computePdfRestoredScrollTop(1000, -240, 960, 0.25)).toBe(1000);
    expect(computePdfRestoredScrollTop(50, -300, 200, 0.1)).toBe(0);
  });

  it("caps canvas output scale to avoid exceeding maximum canvas side", () => {
    expect(computePdfCanvasOutputScale(800, 1000, 2, 4096)).toBe(2);
    expect(computePdfCanvasOutputScale(3000, 2000, 2, 4096)).toBeCloseTo(4096 / 3000);
    expect(computePdfCanvasOutputScale(5000, 1000, 2, 4096)).toBe(1);
  });
});
