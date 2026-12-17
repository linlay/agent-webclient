import { useCallback, useEffect, useMemo, useState } from "react";
import type { MutableRefObject } from "react";
import { useI18n } from "@/shared/i18n";
import {
  createMermaidPreviewPayload,
  svgToPngBlob,
  type MermaidPreviewPayload,
} from "./mermaidExport";
import { readDocumentMermaidPalette } from "./mermaidStyle";
import {
  MERMAID_ZOOM_DEFAULT,
  type MermaidExportHandle,
  type MermaidStatusSnapshot,
} from "./MarkdownMermaid";
import { useDiagramPan } from "./useDiagramPan";
import styles from "./index.module.css";

export const MarkdownSvgPreview: React.FC<{
  source: string | null;
  zoom?: number;
  diagramTheme?: "light" | "dark";
  onStatusChange?: (status: MermaidStatusSnapshot) => void;
  exportRef?: MutableRefObject<MermaidExportHandle | null>;
}> = ({
  source,
  zoom = MERMAID_ZOOM_DEFAULT,
  diagramTheme,
  onStatusChange,
  exportRef,
}) => {
  const { t } = useI18n();
  const forcedTheme =
    diagramTheme === "light" ? "light" : diagramTheme === "dark" ? "dark" : undefined;
  const dataUrl = useMemo(() => {
    if (!source) return null;
    try {
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;
    } catch {
      return null;
    }
  }, [source]);
  const [result, setResult] = useState<{ source: string; loaded: boolean } | null>(null);
  const loaded = Boolean(dataUrl) && result?.source === dataUrl && result.loaded;
  const failed = Boolean(dataUrl) && result?.source === dataUrl && !result.loaded;
  const canDrag = zoom > MERMAID_ZOOM_DEFAULT;
  const { viewportRef, isDragging, panHandlers } = useDiagramPan(canDrag);
  const [baseViewportHeight, setBaseViewportHeight] = useState<number | null>(null);

  useEffect(() => {
    if (!loaded || zoom !== MERMAID_ZOOM_DEFAULT) return;
    const viewport = viewportRef.current;
    if (!viewport) return;

    const measure = () => {
      const height = Math.ceil(viewport.getBoundingClientRect().height);
      if (height > 0) {
        setBaseViewportHeight((current) => (current === height ? current : height));
      }
    };

    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [loaded, zoom, viewportRef]);

  useEffect(() => {
    onStatusChange?.({ ready: loaded, stale: false });
  }, [loaded, onStatusChange]);

  const toPngBlob = useCallback(async (): Promise<Blob> => {
    if (!source || !loaded) throw new Error("SVG is not ready");
    const palette = readDocumentMermaidPalette(forcedTheme);
    return svgToPngBlob(source, palette.canvasBg);
  }, [forcedTheme, loaded, source]);

  const getPreviewPayload = useCallback((): MermaidPreviewPayload => {
    if (!source || !loaded) throw new Error("SVG is not ready");
    const palette = readDocumentMermaidPalette(forcedTheme);
    return createMermaidPreviewPayload(source, palette.canvasBg, "SVG");
  }, [forcedTheme, loaded, source]);

  useEffect(() => {
    if (!exportRef) return;
    exportRef.current = loaded ? { toPngBlob, getPreviewPayload } : null;
    return () => {
      exportRef.current = null;
    };
  }, [exportRef, getPreviewPayload, loaded, toPngBlob]);

  if (!dataUrl || failed) return null;

  const zoomed = zoom !== MERMAID_ZOOM_DEFAULT;
  const viewportStyle =
    zoomed && baseViewportHeight !== null
      ? { height: `${baseViewportHeight}px` }
      : undefined;
  const imageStyle = zoomed
    ? { width: `calc(100% * ${zoom})`, maxWidth: "none" }
    : undefined;

  return (
    <div
      ref={viewportRef}
      className={[
        "markdown-svg-viewport",
        canDrag ? "is-pannable" : "",
        isDragging ? "is-dragging" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      style={viewportStyle}
      aria-label={canDrag ? t("chart.viewport.ariaLabel") : undefined}
      title={canDrag ? t("mermaid.viewport.title") : undefined}
      {...panHandlers}
    >
      <img
        key={dataUrl}
        className={styles.SvgPreview}
        src={dataUrl}
        alt={t("markdown.svgPreview")}
        hidden={!loaded}
        style={imageStyle}
        onLoad={() => setResult({ source: dataUrl, loaded: true })}
        onError={() => setResult({ source: dataUrl, loaded: false })}
        draggable={false}
      />
    </div>
  );
};