import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import { createPortal } from "react-dom";
import { MaterialIcon } from "../MaterialIcon";
import { UiButton } from "../UiButton";
import { useI18n } from "@/shared/i18n";
import type { MermaidPreviewPayload } from "./mermaidExport";
import styles from "./index.module.css";

const ZOOM_MIN = 0.25;
const ZOOM_MAX = 5;
const ZOOM_STEP = 0.25;
const DRAG_THRESHOLD_PX = 4;

type DragSession = {
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  moved: boolean;
};

function clampZoom(value: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(value * 100) / 100));
}

export const MermaidFullscreenModal: React.FC<{
  payload: MermaidPreviewPayload;
  onClose: () => void;
}> = ({ payload, onClose }) => {
  const { t } = useI18n();
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<DragSession | null>(null);
  const suppressBackdropClickRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const resetView = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setIsDragging(false);
    dragRef.current = null;
  }, [payload]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
      } else if (event.key === "=" || event.key === "+") {
        event.preventDefault();
        setZoom((current) => clampZoom(current + ZOOM_STEP));
      } else if (event.key === "-") {
        event.preventDefault();
        setZoom((current) => clampZoom(current - ZOOM_STEP));
      } else if (event.key === "0") {
        event.preventDefault();
        resetView();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [resetView]);

  if (typeof document === "undefined") return null;

  const handleWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    const delta = event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP;
    setZoom((current) => clampZoom(current + delta));
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    suppressBackdropClickRef.current = false;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: pan.x,
      originY: pan.y,
      moved: false,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setIsDragging(false);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const active = dragRef.current;
    if (!active) return;
    const dx = event.clientX - active.startX;
    const dy = event.clientY - active.startY;
    if (!active.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
      active.moved = true;
      suppressBackdropClickRef.current = true;
      setIsDragging(true);
    }
    if (!active.moved) return;
    setPan({ x: active.originX + dx, y: active.originY + dy });
  };

  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const active = dragRef.current;
    if (!active) return;
    if (event.currentTarget.hasPointerCapture?.(active.pointerId)) {
      event.currentTarget.releasePointerCapture?.(active.pointerId);
    }
    dragRef.current = null;
    setIsDragging(false);
  };

  const handleBackdropClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (suppressBackdropClickRef.current) {
      suppressBackdropClickRef.current = false;
      return;
    }
    if (event.target === event.currentTarget) {
      onClose();
    }
  };

  return createPortal(
    <div
      className={styles.FullscreenOverlay || "mermaid-fullscreen-overlay"}
      role="dialog"
      aria-modal="true"
      aria-label={payload.title || t("mermaid.fullscreen.tooltip")}
      onClick={handleBackdropClick}
    >
      <div
        className={styles.FullscreenToolbar || "mermaid-fullscreen-toolbar"}
        onClick={(event) => event.stopPropagation()}
      >
        <span className={styles.FullscreenZoom || "mermaid-fullscreen-zoom"}>
          {Math.round(zoom * 100)}%
        </span>
        <UiButton
          variant="ghost"
          size="sm"
          iconOnly
          aria-label={t("mermaid.zoom.outAria")}
          title={t("mermaid.zoom.out")}
          disabled={zoom <= ZOOM_MIN}
          onClick={() => setZoom((current) => clampZoom(current - ZOOM_STEP))}
        >
          <MaterialIcon name="zoom_out" />
        </UiButton>
        <UiButton
          variant="ghost"
          size="sm"
          iconOnly
          aria-label={t("mermaid.zoom.resetAria")}
          title={t("mermaid.zoom.reset")}
          disabled={zoom === 1 && pan.x === 0 && pan.y === 0}
          onClick={resetView}
        >
          <MaterialIcon name="fit_screen" />
        </UiButton>
        <UiButton
          variant="ghost"
          size="sm"
          iconOnly
          aria-label={t("mermaid.zoom.inAria")}
          title={t("mermaid.zoom.in")}
          disabled={zoom >= ZOOM_MAX}
          onClick={() => setZoom((current) => clampZoom(current + ZOOM_STEP))}
        >
          <MaterialIcon name="zoom_in" />
        </UiButton>
        <span
          className={styles.FullscreenDivider || "mermaid-fullscreen-divider"}
          aria-hidden="true"
        />
        <UiButton
          variant="ghost"
          size="sm"
          iconOnly
          aria-label={t("mermaid.fullscreen.close")}
          title={t("mermaid.fullscreen.close")}
          onClick={onClose}
        >
          <MaterialIcon name="close" />
        </UiButton>
      </div>
      <div
        className={[
          styles.FullscreenStage || "mermaid-fullscreen-stage",
          isDragging ? styles.FullscreenStageDragging || "is-dragging" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onClick={handleBackdropClick}
      >
        <div
          className={styles.FullscreenCard || "mermaid-fullscreen-card"}
          style={{
            backgroundColor: payload.backgroundColor,
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
          }}
        >
          <img
            className={styles.FullscreenImage || "mermaid-fullscreen-image"}
            src={payload.dataUrl}
            alt={payload.title || t("mermaid.fullscreen.tooltip")}
            width={payload.width}
            height={payload.height}
            draggable={false}
          />
        </div>
      </div>
    </div>,
    document.body,
  );
};
