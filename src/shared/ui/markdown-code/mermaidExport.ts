const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";

export const MERMAID_PNG_FILENAME = "mermaid-diagram.png";
export const MERMAID_PNG_PADDING = 24;
export const MERMAID_PNG_TARGET_SCALE = 2;
export const MERMAID_PNG_MAX_DIMENSION = 4096;

export type MermaidPreviewPayload = {
  dataUrl: string;
  mimeType: "image/svg+xml" | "image/png";
  width: number;
  height: number;
  backgroundColor: string;
  title?: string;
};

export function createMermaidPreviewPayload(
  svgInput: SVGSVGElement | string,
  backgroundColor: string,
  title = "Mermaid",
): MermaidPreviewPayload {
  const { xml, width, height } = prepareStandaloneSvg(svgInput);
  return {
    dataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`,
    mimeType: "image/svg+xml",
    width,
    height,
    backgroundColor,
    title,
  };
}

export function computeExportScale(
  width: number,
  height: number,
  targetScale = MERMAID_PNG_TARGET_SCALE,
  maxDimension = MERMAID_PNG_MAX_DIMENSION,
): number {
  const maxSide = Math.max(width, height, 1);
  return Math.max(0.25, Math.min(targetScale, maxDimension / maxSide));
}

function parsePositiveAttr(value: string | null): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.endsWith("%")) return null;
  const parsed = Number.parseFloat(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function parseViewBoxDimensions(
  viewBox: string | null,
): { width: number; height: number } | null {
  if (!viewBox) return null;
  const parts = viewBox
    .trim()
    .split(/[\s,]+/u)
    .map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    return null;
  }
  const [, , width, height] = parts;
  return width > 0 && height > 0 ? { width, height } : null;
}

export function prepareStandaloneSvg(svgInput: SVGSVGElement | string): {
  xml: string;
  width: number;
  height: number;
} {
  let sourceSvg: SVGSVGElement;
  if (typeof svgInput === "string") {
    const template = document.createElement("template");
    template.innerHTML = svgInput;
    const root = template.content.firstElementChild;
    if (
      template.content.childElementCount !== 1 ||
      root?.localName !== "svg" ||
      root.namespaceURI !== SVG_NS
    ) {
      throw new Error("Invalid Mermaid SVG");
    }
    sourceSvg = root as SVGSVGElement;
  } else {
    sourceSvg = svgInput;
  }

  const viewBoxSize = parseViewBoxDimensions(sourceSvg.getAttribute("viewBox"));
  let measuredWidth = viewBoxSize?.width ?? null;
  let measuredHeight = viewBoxSize?.height ?? null;

  if (
    (measuredWidth === null || measuredHeight === null) &&
    typeof svgInput !== "string" &&
    typeof sourceSvg.getBoundingClientRect === "function"
  ) {
    const rect = sourceSvg.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      measuredWidth ??= rect.width;
      measuredHeight ??= rect.height;
    }
  }

  measuredWidth ??= parsePositiveAttr(sourceSvg.getAttribute("width")) ?? 800;
  measuredHeight ??= parsePositiveAttr(sourceSvg.getAttribute("height")) ?? 600;

  const width = Math.max(1, Math.ceil(measuredWidth));
  const height = Math.max(1, Math.ceil(measuredHeight));

  const cloned = sourceSvg.cloneNode(true) as SVGSVGElement;
  cloned.setAttribute("xmlns", SVG_NS);
  cloned.setAttribute("xmlns:xlink", XLINK_NS);
  cloned.setAttribute("width", String(width));
  cloned.setAttribute("height", String(height));
  if (!viewBoxSize) {
    cloned.setAttribute("viewBox", `0 0 ${width} ${height}`);
  }
  cloned.style.removeProperty("max-width");
  cloned.style.removeProperty("width");
  cloned.style.removeProperty("height");

  const xml = new XMLSerializer().serializeToString(cloned);
  return { xml, width, height };
}

export async function svgToPngBlob(
  svgInput: SVGSVGElement | string,
  backgroundColor: string,
): Promise<Blob> {
  const { xml, width, height } = prepareStandaloneSvg(svgInput);
  const totalWidth = width + MERMAID_PNG_PADDING * 2;
  const totalHeight = height + MERMAID_PNG_PADDING * 2;
  const scale = computeExportScale(totalWidth, totalHeight);

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Failed to load Mermaid SVG image"));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
  });

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(totalWidth * scale));
  canvas.height = Math.max(1, Math.round(totalHeight * scale));

  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context is unavailable");

  ctx.fillStyle = backgroundColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(
    img,
    MERMAID_PNG_PADDING * scale,
    MERMAID_PNG_PADDING * scale,
    width * scale,
    height * scale,
  );

  return new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Failed to encode PNG blob"));
      }, "image/png");
    } catch (error) {
      reject(error);
    }
  });
}

export async function copyPngBlobToClipboard(
  getBlob: () => Promise<Blob>,
): Promise<void> {
  if (
    typeof navigator === "undefined" ||
    typeof navigator.clipboard?.write !== "function" ||
    typeof ClipboardItem === "undefined"
  ) {
    throw new Error("Image clipboard is unavailable");
  }
  await navigator.clipboard.write([
    new ClipboardItem({ "image/png": getBlob() }),
  ]);
}

export function downloadPngBlobInBrowser(
  blob: Blob,
  filename = MERMAID_PNG_FILENAME,
): void {
  if (
    typeof document === "undefined" ||
    typeof URL?.createObjectURL !== "function"
  ) {
    throw new Error("File download is unavailable");
  }
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
}
