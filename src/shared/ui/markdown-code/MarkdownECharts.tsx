import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MutableRefObject } from "react";
import type { EChartsOption, EChartsType } from "echarts";
import { useI18n } from "@/shared/i18n";
import { BusyInk } from "@/shared/ui/BusyInk";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import {
  createMermaidPreviewPayload,
  svgToPngBlob,
  type MermaidPreviewPayload,
} from "./mermaidExport";
import { readDocumentMermaidPalette } from "./mermaidStyle";
import {
  type MermaidExportHandle,
  type MermaidStatusSnapshot,
} from "./MarkdownMermaid";
import styles from "./MarkdownECharts.module.css";

const DEFAULT_ECHARTS_HEIGHT = 320;

export function getEChartsHeight(option: EChartsOption): number {
  const layout = option as { height?: unknown; grid?: unknown };
  const finiteHeight = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
  const explicit = finiteHeight(layout.height);
  if (explicit) return Math.max(180, explicit);
  const grids = Array.isArray(layout.grid) ? layout.grid : [layout.grid];
  return grids.reduce((height, grid) => {
    if (!isRecord(grid) || !finiteHeight(grid.height)) return height;
    return Math.max(height, finiteHeight(grid.top) + finiteHeight(grid.height) + (finiteHeight(grid.bottom) || 60));
  }, DEFAULT_ECHARTS_HEIGHT);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function parseEChartsOption(text: string): EChartsOption {
  const source = text.trim();
  if (!source) throw new Error("ECharts option is empty.");
  const parsed: unknown = JSON.parse(source);
  if (!isRecord(parsed)) throw new Error("ECharts option must be a JSON object.");
  return parsed as EChartsOption;
}

/**
 * 导出前先让 ECharts 停掉进行中的动画，再取其快照 SVG 字符串。
 */
function readEChartsSvgSource(chart: EChartsType): string {
  const dataUrl = typeof chart.getSvgDataURL === "function" ? chart.getSvgDataURL() : "";
  const marker = "charset=UTF-8,";
  const markerIndex = dataUrl.indexOf(marker);
  if (dataUrl.startsWith("data:image/svg+xml;") && markerIndex >= 0) {
    return decodeURIComponent(dataUrl.slice(markerIndex + marker.length));
  }
  return chart.renderToSVGString();
}

export const MarkdownECharts: React.FC<{
  code: string;
  streamStatus?: "loading" | "done";
  diagramTheme?: "light" | "dark";
  onStatusChange?: (status: MermaidStatusSnapshot) => void;
  exportRef?: MutableRefObject<MermaidExportHandle | null>;
}> = ({
  code,
  streamStatus,
  diagramTheme,
  onStatusChange,
  exportRef,
}) => {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<EChartsType | null>(null);
  const [renderFailed, setRenderFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const forcedTheme =
    diagramTheme === "light" ? "light" : diagramTheme === "dark" ? "dark" : undefined;

  const payload = useMemo(() => {
    try {
      return { value: parseEChartsOption(code), error: null };
    } catch (error) {
      return {
        value: null,
        error: error instanceof Error ? error.message : "Invalid ECharts JSON.",
      };
    }
  }, [code]);
  const height = payload.value ? getEChartsHeight(payload.value) : DEFAULT_ECHARTS_HEIGHT;

  useEffect(() => {
    if (!payload.value || !containerRef.current) {
      setReady(false);
      return;
    }

    let disposed = false;
    setRenderFailed(false);
    setReady(false);
    let resizeObserver: ResizeObserver | null = null;
    let chart: EChartsType | null = null;
    const container = containerRef.current;
    const dispose = () => {
      resizeObserver?.disconnect();
      resizeObserver = null;
      if (chart) {
        if (chartRef.current === chart) chartRef.current = null;
        chart.dispose();
        chart = null;
      }
    };
    const fail = () => {
      if (disposed) return;
      dispose();
      setReady(false);
      setRenderFailed(true);
    };

    void import("echarts").then((echartsModule) => {
      if (disposed) return;

      chart = echartsModule.init(
          container,
          (diagramTheme ?? document.documentElement.dataset.theme) === "dark" ? "dark" : null,
          { renderer: "svg" },
        );
      chartRef.current = chart;
      chart.setOption(payload.value, true);
      if (disposed) return;
      setReady(true);

      resizeObserver = new ResizeObserver(() => {
        try { chart?.resize(); } catch { fail(); }
      });
      resizeObserver.observe(container);
    }).catch(fail);

    return () => {
      disposed = true;
      dispose();
    };
  }, [payload.value, diagramTheme]);

  useEffect(() => {
    onStatusChange?.({ ready, stale: false });
  }, [ready, onStatusChange]);

  const getSvgSource = useCallback((): string => {
    const chart = chartRef.current;
    if (!chart) throw new Error("ECharts is not ready");
    return readEChartsSvgSource(chart);
  }, []);

  const toPngBlob = useCallback(async (): Promise<Blob> => {
    const svg = getSvgSource();
    const palette = readDocumentMermaidPalette(forcedTheme);
    return svgToPngBlob(svg, palette.canvasBg);
  }, [forcedTheme, getSvgSource]);

  const getPreviewPayload = useCallback((): MermaidPreviewPayload => {
    const svg = getSvgSource();
    const palette = readDocumentMermaidPalette(forcedTheme);
    return createMermaidPreviewPayload(svg, palette.canvasBg, "ECharts");
  }, [forcedTheme, getSvgSource]);

  useEffect(() => {
    if (!exportRef) return;
    exportRef.current = ready ? { toPngBlob, getPreviewPayload } : null;
    return () => {
      exportRef.current = null;
    };
  }, [exportRef, getPreviewPayload, ready, toPngBlob]);

  if (!payload.value) {
    // 流式接收中 JSON 天然不完整，用墨流占位而不是报错盒子；
    // 只有流真正结束仍解析不出来才算失败。
    if (streamStatus === "loading") {
      return (
        <div
          className={["markdown-echarts", styles.busy].filter(Boolean).join(" ")}
          style={{ height: DEFAULT_ECHARTS_HEIGHT }}
          role="status"
          aria-busy="true"
        >
          <BusyInk />
          <span className={styles.busyLabel}>
            <MaterialIcon name="bar_chart" />
            {t("markdown.echartsReceiving")}
          </span>
        </div>
      );
    }
    return (
      <div className="markdown-echarts markdown-echarts-error">
        {t("markdown.echartsParseFailed", { detail: payload.error })}
      </div>
    );
  }

  return (
    <>
      {renderFailed && <div role="status">{t("markdown.echartsRenderFailed")}</div>}
      <div
        ref={containerRef}
        className="markdown-echarts"
        style={{ height, display: renderFailed ? "none" : undefined }}
      />
    </>
  );
};
