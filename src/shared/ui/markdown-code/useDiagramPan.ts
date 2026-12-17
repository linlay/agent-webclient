import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

const DRAG_THRESHOLD_PX = 4;

type DragState = {
  pointerId: number;
  startX: number;
  startY: number;
  scrollLeft: number;
  scrollTop: number;
  dragged: boolean;
};

/**
 * 放大后的图表视口支持按住拖拽平移，行为与 Mermaid 图表一致。
 * 未放大时不接管指针事件，保留图表自身的交互（如 ECharts tooltip）。
 */
export function useDiagramPan(canDrag: boolean) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragState = useRef<DragState | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    if (canDrag) return;
    dragState.current = null;
    setIsDragging(false);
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
    viewport.setPointerCapture?.(event.pointerId);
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
      Math.hypot(deltaX, deltaY) > DRAG_THRESHOLD_PX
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
    viewportRef.current.releasePointerCapture?.(currentDrag.pointerId);
    dragState.current = null;
    setIsDragging(false);
  };

  const handlePointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragState.current || !viewportRef.current) return;
    viewportRef.current.releasePointerCapture?.(event.pointerId);
    dragState.current = null;
    setIsDragging(false);
  };

  return {
    viewportRef,
    isDragging,
    panHandlers: {
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: handlePointerUp,
      onPointerCancel: handlePointerCancel,
    },
  };
}
