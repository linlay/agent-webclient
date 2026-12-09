import { useEffect, useMemo, useRef, useState } from "react";
import type { EChartsOption, EChartsType } from "echarts";
import { useI18n } from "@/shared/i18n";
import { BusyInk } from "@/shared/ui/BusyInk";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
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

export const MarkdownECharts: React.FC<{
  code: string;
  streamStatus?: "loading" | "done";
  diagramTheme?: "light" | "dark";
}> = ({ code, streamStatus, diagramTheme }) => {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [renderFailed, setRenderFailed] = useState(false);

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
    if (!payload.value || !containerRef.current) return;

    let disposed = false;
    setRenderFailed(false);
    let resizeObserver: ResizeObserver | null = null;
    let chart: EChartsType | null = null;
    const container = containerRef.current;
    const dispose = () => {
      resizeObserver?.disconnect();
      chart?.dispose();
      chart = null;
    };
    const fail = () => {
      if (disposed) return;
      dispose();
      setRenderFailed(true);
    };

    void import("echarts").then((echartsModule) => {
      if (disposed) return;

      chart = echartsModule.init(
          container,
          (diagramTheme ?? document.documentElement.dataset.theme) === "dark" ? "dark" : null,
          { renderer: "svg" },
        );
      chart.setOption(payload.value, true);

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
      <div ref={containerRef} className="markdown-echarts" style={{ height, display: renderFailed ? "none" : undefined }} />
    </>
  );
};
