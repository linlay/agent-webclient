import { useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import { ConfigProvider } from "antd";
import type { CSSProperties, MutableRefObject, PointerEvent as ReactPointerEvent } from "react";
import { BusyInk } from "../BusyInk";
import { MaterialIcon } from "../MaterialIcon";
import { UiButton } from "../UiButton";
import { useI18n } from "@/shared/i18n";
import {
  createMermaidPreviewPayload,
  svgToPngBlob,
  type MermaidPreviewPayload,
} from "./mermaidExport";
import {
  buildMermaidRenderConfig,
  enhanceMermaidSvg,
  ensureMermaidElkRegistered,
  extractMermaidSvgNaturalWidth,
  readDocumentMermaidPalette,
  type MermaidPalette,
} from "./mermaidStyle";

type RenderState =
  | { status: "empty" }
  | { status: "loading" }
  | { status: "ready"; svg: string; naturalWidth?: number | null }
  | { status: "error" };

type ReadyRenderState = Extract<RenderState, { status: "ready" }>;
type VisibleRenderState =
  | RenderState
  | (ReadyRenderState & { stale: boolean });

export const MERMAID_ZOOM_DEFAULT = 1;
export const MERMAID_ZOOM_MIN = 0.5;
export const MERMAID_ZOOM_MAX = 3;
const MERMAID_ZOOM_STEP = 0.25;
const MERMAID_STREAM_RENDER_DELAY_MS = 400;
// The host's Mermaid library shares its configuration between embedded chats.
let embeddedRenderQueue = Promise.resolve();
export const MERMAID_SECURITY_CONFIG = Object.freeze({
  securityLevel: "strict" as const,
  suppressErrorRendering: true,
});

export type MermaidZoomAction = "in" | "out" | "reset";

export type MermaidStatusSnapshot = {
  ready: boolean;
  stale: boolean;
};

export type MermaidExportHandle = {
  toPngBlob: () => Promise<Blob>;
  getPreviewPayload: () => MermaidPreviewPayload;
};

type MermaidDragState = {
  pointerId: number;
  startX: number;
  startY: number;
  scrollLeft: number;
  scrollTop: number;
  dragged: boolean;
};

export function getNextMermaidZoom(
  currentZoom: number,
  action: MermaidZoomAction,
): number {
  if (action === "reset") return MERMAID_ZOOM_DEFAULT;
  const nextZoom =
    currentZoom + (action === "in" ? MERMAID_ZOOM_STEP : -MERMAID_ZOOM_STEP);
  return Math.min(MERMAID_ZOOM_MAX, Math.max(MERMAID_ZOOM_MIN, nextZoom));
}

export function isMermaidDragDistance(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
): boolean {
  return Math.hypot(currentX - startX, currentY - startY) > 4;
}

export function getMermaidRenderDelay(
  streamStatus?: "loading" | "done",
): number {
  return streamStatus === "loading" ? MERMAID_STREAM_RENDER_DELAY_MS : 0;
}

export function getVisibleMermaidRenderState(
  state: RenderState,
  lastReadyState: ReadyRenderState | null,
  streamStatus?: "loading" | "done",
): VisibleRenderState {
  if (state.status === "ready") return state;
  if (state.status === "empty" || !lastReadyState) return state;
  // 手上已有旧图时，loading 一律继续显示旧图并标 stale：流式刷新、收尾重画、
  // 主题切换都走这条路，中途不再插一帧墨流盒。
  if (state.status === "loading") return { ...lastReadyState, stale: true };
  // error 只在流未结束时兜底，流结束必须如实报错。
  if (streamStatus === "loading") return { ...lastReadyState, stale: true };
  return state;
}

export function getMermaidRenderConfig(
  theme: "default" | "dark",
  options?: { useElk?: boolean; palette?: MermaidPalette },
) {
  const palette =
    options?.palette ??
    readDocumentMermaidPalette(theme === "dark" ? "dark" : "light");
  return buildMermaidRenderConfig(palette, {
    useElk: options?.useElk,
    securityConfig: MERMAID_SECURITY_CONFIG,
  });
}

// Only call on Mermaid's strict, sanitized SVG output. Keep the host's style
// policy without granting a nonce to arbitrary Markdown or changing CSP.
export function mermaidSvgWithStyleNonce(svg: string, nonce?: string): string {
  const template = document.createElement("template");
  template.innerHTML = svg;
  const root = template.content.firstElementChild;
  if (template.content.childElementCount !== 1 || root?.localName !== "svg" ||
      root.namespaceURI !== "http://www.w3.org/2000/svg") {
    throw new Error("Invalid Mermaid SVG");
  }
  if (nonce) for (const style of root.querySelectorAll("style")) style.setAttribute("nonce", nonce);
  return template.innerHTML;
}

export const MarkdownMermaidToolbar: React.FC<{
  zoom: number;
  isStale?: boolean;
  onZoom: (action: MermaidZoomAction) => void;
  inline?: boolean;
  variant?: "mermaid" | "chart";
}> = ({ zoom, isStale = false, onZoom, inline = false, variant = "mermaid" }) => {
  const { t } = useI18n();
  const labels =
    variant === "chart"
      ? {
          zoomOutAria: t("chart.zoom.outAria"),
          zoomResetAria: t("chart.zoom.resetAria"),
          zoomInAria: t("chart.zoom.inAria"),
        }
      : {
          zoomOutAria: t("mermaid.zoom.outAria"),
          zoomResetAria: t("mermaid.zoom.resetAria"),
          zoomInAria: t("mermaid.zoom.inAria"),
        };
  const buttonProps = inline
    ? { variant: "ghost" as const, className: "ui-icon-hover-24", iconOnly: true }
    : { variant: "ghost" as const, size: "sm" as const, iconOnly: true };

  const handleZoomClick = (
    event: React.MouseEvent,
    action: MermaidZoomAction,
  ) => {
    if (inline) event.stopPropagation();
    onZoom(action);
  };

  return (
    <div
      className={`markdown-mermaid-toolbar ${inline ? "markdown-mermaid-toolbar-inline" : ""}`.trim()}
      onClick={inline ? (event) => event.stopPropagation() : undefined}
    >
      {isStale && (
        <span className="markdown-mermaid-render-status">
          {t("mermaid.status.updating")}
        </span>
      )}
      <span className="markdown-mermaid-zoom">{Math.round(zoom * 100)}%</span>
      <UiButton
        {...buttonProps}
        aria-label={labels.zoomOutAria}
        title={t("mermaid.zoom.out")}
        disabled={zoom <= MERMAID_ZOOM_MIN}
        onClick={(event) => handleZoomClick(event, "out")}
      >
        <MaterialIcon name="zoom_out" />
      </UiButton>
      <UiButton
        {...buttonProps}
        aria-label={labels.zoomResetAria}
        title={t("mermaid.zoom.reset")}
        disabled={zoom === MERMAID_ZOOM_DEFAULT}
        onClick={(event) => handleZoomClick(event, "reset")}
      >
        <MaterialIcon name="fit_screen" />
      </UiButton>
      <UiButton
        {...buttonProps}
        aria-label={labels.zoomInAria}
        title={t("mermaid.zoom.in")}
        disabled={zoom >= MERMAID_ZOOM_MAX}
        onClick={(event) => handleZoomClick(event, "in")}
      >
        <MaterialIcon name="zoom_in" />
      </UiButton>
    </div>
  );
};

export const MarkdownMermaid: React.FC<{
  code: string;
  streamStatus?: "loading" | "done";
  diagramTheme?: "light" | "dark";
  zoom?: number;
  onZoomChange?: (action: MermaidZoomAction) => void;
  showToolbar?: boolean;
  onStatusChange?: (status: MermaidStatusSnapshot) => void;
  exportRef?: MutableRefObject<MermaidExportHandle | null>;
}> = ({
  code,
  streamStatus,
  diagramTheme,
  zoom,
  onZoomChange,
  showToolbar = true,
  onStatusChange,
  exportRef,
}) => {
  const { t } = useI18n();
  const { csp } = useContext(ConfigProvider.ConfigContext);
  const styleNonce = csp?.nonce;
  const reactId = useId();
  const renderBaseId = useRef(
    `markdown-mermaid-${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}`,
  );
  const renderCount = useRef(0);
  const dragState = useRef<MermaidDragState | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const lastReadyState = useRef<ReadyRenderState | null>(null);
  // 已成功出图那份源码的「主题 + 源码」指纹，用来判断一次 effect 重跑要不要真的重画。
  const renderedKeyRef = useRef<string | null>(null);
  // 初值必须和 effect 里的判空口径一致：否则空的 fence 会先渲染一帧墨流盒、
  // 再被 effect 改成 empty 文案盒，看起来就是「闪一下」。
  const [state, setState] = useState<RenderState>(() =>
    code.trim() ? { status: "loading" } : { status: "empty" },
  );
  const forcedMode =
    diagramTheme === "light"
      ? "light"
      : diagramTheme === "dark"
        ? "dark"
        : undefined;
  const [palette, setPalette] = useState<MermaidPalette>(() =>
    readDocumentMermaidPalette(forcedMode),
  );
  const [internalZoom, setInternalZoom] = useState(MERMAID_ZOOM_DEFAULT);
  const activeZoom = zoom ?? internalZoom;
  const canDrag = activeZoom > MERMAID_ZOOM_DEFAULT;
  const [isDragging, setIsDragging] = useState(false);
  const [baseViewportHeight, setBaseViewportHeight] = useState<number | null>(null);

  const updateZoom = (action: MermaidZoomAction) => {
    if (onZoomChange) {
      onZoomChange(action);
      return;
    }
    setInternalZoom((currentZoom) => getNextMermaidZoom(currentZoom, action));
  };

  useEffect(() => {
    if (!canDrag) {
      dragState.current = null;
      setIsDragging(false);
    }
  }, [canDrag]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!canDrag || !viewportRef.current || event.button !== 0) return;
    const viewport = viewportRef.current;
    dragState.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: viewport.scrollLeft,
      scrollTop: viewport.scrollTop,
      dragged: false,
    };
    viewport.setPointerCapture(event.pointerId);
    setIsDragging(false);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const currentDrag = dragState.current;
    if (!currentDrag || !viewportRef.current) return;
    const viewport = viewportRef.current;
    const deltaX = event.clientX - currentDrag.startX;
    const deltaY = event.clientY - currentDrag.startY;

    if (
      !currentDrag.dragged &&
      isMermaidDragDistance(
        currentDrag.startX,
        currentDrag.startY,
        event.clientX,
        event.clientY,
      )
    ) {
      currentDrag.dragged = true;
      setIsDragging(true);
    }

    if (!currentDrag.dragged) return;
    viewport.scrollLeft = currentDrag.scrollLeft - deltaX;
    viewport.scrollTop = currentDrag.scrollTop - deltaY;
  };

  const handlePointerUp = () => {
    const currentDrag = dragState.current;
    if (!currentDrag || !viewportRef.current) return;
    viewportRef.current.releasePointerCapture(currentDrag.pointerId);
    dragState.current = null;
    setIsDragging(false);
  };

  const handlePointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragState.current || !viewportRef.current) return;
    viewportRef.current.releasePointerCapture(event.pointerId);
    dragState.current = null;
    setIsDragging(false);
  };

  useEffect(() => {
    const syncPalette = () => {
      const next = readDocumentMermaidPalette(forcedMode);
      setPalette((current) => (current.key === next.key ? current : next));
    };
    syncPalette();
    if (forcedMode || typeof document === "undefined") return;

    const observer = new MutationObserver(syncPalette);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-skin", "style"],
    });
    return () => observer.disconnect();
  }, [forcedMode]);

  useEffect(() => {
    const source = code.trim();
    if (!source) {
      lastReadyState.current = null;
      renderedKeyRef.current = null;
      // 返回原引用时 React 会 bail out，省掉一次无视觉变化的空重渲染。
      setState((current) =>
        current.status === "empty" ? current : { status: "empty" },
      );
      return;
    }

    // 指纹没变却重跑，说明只是 streamStatus 之类的无关依赖在抖（流结束那一下、
    // 英文文案 `t` 换引用等）：直接复用已画好的图，不闪回墨流、也不重复 render。
    const renderKey = `${palette.key}\u0000${styleNonce ?? ""}\u0000${source}`;
    if (renderedKeyRef.current === renderKey && lastReadyState.current) {
      setState(lastReadyState.current);
      return;
    }

    let disposed = false;
    const renderDelay = getMermaidRenderDelay(streamStatus);
    setState((current) =>
      current.status === "loading" ? current : { status: "loading" },
    );

    const renderTimer = window.setTimeout(() => {
      void import("mermaid")
        .then((module) => {
          const mermaid = module.default;
          const render = async () => {
            if (disposed) return;
            const hostConfig = diagramTheme ? mermaid.mermaidAPI?.getSiteConfig?.() : undefined;
            try {
              const useElk = await ensureMermaidElkRegistered(mermaid);
              if (disposed) return;
              const mermaidTheme = palette.mode === "dark" ? "dark" : "default";
              mermaid.initialize(
                getMermaidRenderConfig(mermaidTheme, { useElk, palette }),
              );
              const parseResult = await mermaid.parse(source, { suppressErrors: true });
              if (!parseResult) throw new Error(t("mermaid.status.parseFailed"));
              if (disposed) return;

              renderCount.current += 1;
              const result = await mermaid.render(
                `${renderBaseId.current}-${renderCount.current}`,
                source,
              );

              if (!disposed) {
                const naturalWidth = extractMermaidSvgNaturalWidth(result.svg);
                const readyState: ReadyRenderState = {
                  status: "ready",
                  svg: mermaidSvgWithStyleNonce(enhanceMermaidSvg(result.svg), styleNonce),
                  naturalWidth,
                };
                lastReadyState.current = readyState;
                renderedKeyRef.current = renderKey;
                setState(readyState);
              }
            } finally {
              if (hostConfig) mermaid.initialize(hostConfig);
            }
          };
          if (!diagramTheme) return render();
          const pending = embeddedRenderQueue.then(render);
          embeddedRenderQueue = pending.catch(() => undefined);
          return pending;
        })
        .catch(() => {
          if (disposed) return;
          if (streamStatus === "loading") {
            setState((current) =>
              current.status === "loading" ? current : { status: "loading" },
            );
            return;
          }
          setState({ status: "error" });
        });
    }, renderDelay);

    return () => {
      disposed = true;
      window.clearTimeout(renderTimer);
    };
  }, [code, diagramTheme, palette, streamStatus, styleNonce, t]);

  const visibleState = getVisibleMermaidRenderState(
    state,
    lastReadyState.current,
    streamStatus,
  );
  const isReady = visibleState.status === "ready";
  const isStale = "stale" in visibleState;
  const visibleSvg = visibleState.status === "ready" ? visibleState.svg : null;

  useEffect(() => {
    if (!isReady || activeZoom !== MERMAID_ZOOM_DEFAULT) return;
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
  }, [isReady, activeZoom, visibleSvg]);

  const viewportStyle =
    activeZoom !== MERMAID_ZOOM_DEFAULT && baseViewportHeight !== null
      ? ({ height: `${baseViewportHeight}px` } as CSSProperties)
      : undefined;

  const toPngBlob = useCallback(async (): Promise<Blob> => {
    const svgTarget =
      viewportRef.current?.querySelector("svg") ?? lastReadyState.current?.svg;
    if (!svgTarget) {
      throw new Error("Mermaid SVG is not ready");
    }
    try {
      return await svgToPngBlob(svgTarget, palette.canvasBg);
    } catch {
      const source = code.trim();
      if (!source) throw new Error("Mermaid SVG export failed");
      const module = await import("mermaid");
      const mermaid = module.default;
      const renderFallback = async () => {
        const hostConfig = diagramTheme
          ? mermaid.mermaidAPI?.getSiteConfig?.()
          : undefined;
        try {
          const useElk = await ensureMermaidElkRegistered(mermaid);
          const mermaidTheme = palette.mode === "dark" ? "dark" : "default";
          const baseConfig = getMermaidRenderConfig(mermaidTheme, {
            useElk,
            palette,
          });
          mermaid.initialize({
            ...baseConfig,
            flowchart: {
              ...baseConfig.flowchart,
              htmlLabels: false,
            },
          });
          renderCount.current += 1;
          const result = await mermaid.render(
            `${renderBaseId.current}-export-${renderCount.current}`,
            source,
          );
          return enhanceMermaidSvg(result.svg);
        } finally {
          if (hostConfig) mermaid.initialize(hostConfig);
        }
      };
      let fallbackSvg: string;
      if (diagramTheme) {
        const pending = embeddedRenderQueue.then(renderFallback, renderFallback);
        embeddedRenderQueue = pending.then(() => undefined, () => undefined);
        fallbackSvg = await pending;
      } else {
        fallbackSvg = await renderFallback();
      }
      return svgToPngBlob(fallbackSvg, palette.canvasBg);
    }
  }, [code, diagramTheme, palette]);

  const getPreviewPayload = useCallback((): MermaidPreviewPayload => {
    const svgTarget =
      viewportRef.current?.querySelector("svg") ?? lastReadyState.current?.svg;
    if (!svgTarget) {
      throw new Error("Mermaid SVG is not ready");
    }
    return createMermaidPreviewPayload(svgTarget, palette.canvasBg);
  }, [palette.canvasBg]);

  useEffect(() => {
    if (!exportRef) return;
    exportRef.current = isReady ? { toPngBlob, getPreviewPayload } : null;
    return () => {
      exportRef.current = null;
    };
  }, [exportRef, getPreviewPayload, isReady, toPngBlob]);

  useEffect(() => {
    onStatusChange?.({ ready: isReady, stale: isStale });
  }, [isReady, isStale, onStatusChange]);

  if (visibleState.status === "ready") {
    return (
      <div
        className={`markdown-mermaid ${isStale ? "is-stale" : ""}`.trim()}
        data-mermaid-status={isStale ? "stale" : "ready"}
      >
        {showToolbar ? (
          <MarkdownMermaidToolbar
            zoom={activeZoom}
            isStale={isStale}
            onZoom={updateZoom}
          />
        ) : null}
        <div
          ref={viewportRef}
          className={`markdown-mermaid-viewport ${canDrag ? "is-pannable" : ""} ${isDragging ? "is-dragging" : ""}`.trim()}
          style={viewportStyle}
          aria-label={canDrag ? t("mermaid.viewport.ariaLabel") : undefined}
          title={canDrag ? t("mermaid.viewport.title") : undefined}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
        >
          <span
            className="markdown-mermaid-svg"
            style={
              {
                "--mermaid-zoom": String(activeZoom),
                ...(visibleState.naturalWidth && visibleState.naturalWidth > 0
                  ? { "--mermaid-natural-width": `${visibleState.naturalWidth}px` }
                  : {}),
              } as CSSProperties
            }
            // This sink only receives SVG returned by Mermaid under the frozen
            // strict security configuration, which applies Mermaid's DOMPurify pass.
            dangerouslySetInnerHTML={{ __html: visibleState.svg }}
          />
        </div>
      </div>
    );
  }

  // loading 与 empty 是两件事：loading 已经拿到源码、只是在等 mermaid 出图，用墨流占位
  // （与 `MarkdownECharts` 的接收态同一视觉语言）；empty 是连内容都还没有，只用一句文案。
  if (visibleState.status === "loading") {
    return (
      <div
        className="markdown-mermaid markdown-mermaid-busy"
        data-mermaid-status="loading"
        data-mermaid-toolbar={showToolbar ? "inline-top" : "external"}
        role="status"
        aria-busy="true"
      >
        <BusyInk />
        <span className="markdown-mermaid-busy-label">
          <MaterialIcon name="hub" />
          {t("mermaid.status.rendering")}
        </span>
      </div>
    );
  }

  const text =
    visibleState.status === "error"
      ? t("mermaid.status.renderFailed")
      : t("mermaid.status.receiving");

  return (
    <div
      className="markdown-mermaid markdown-mermaid-status"
      data-mermaid-status={visibleState.status}
    >
      {text}
    </div>
  );
};
