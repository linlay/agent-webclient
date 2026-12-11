import React from "react";
import { Popconfirm, Tooltip } from "antd";
import { useI18n } from "@/shared/i18n";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";

const TOOLBAR_EDGE_GAP = 8;

function clampToParent(node: HTMLElement, left: number, top: number) {
  const parent = node.offsetParent as HTMLElement | null;
  if (!parent) return { left, top };
  const maxLeft = Math.max(
    TOOLBAR_EDGE_GAP,
    parent.clientWidth - node.offsetWidth - TOOLBAR_EDGE_GAP,
  );
  const maxTop = Math.max(
    TOOLBAR_EDGE_GAP,
    parent.clientHeight - node.offsetHeight - TOOLBAR_EDGE_GAP,
  );
  return {
    left: Math.min(Math.max(TOOLBAR_EDGE_GAP, left), maxLeft),
    top: Math.min(Math.max(TOOLBAR_EDGE_GAP, top), maxTop),
  };
}

function GripIcon() {
  return (
    <svg width="10" height="14" viewBox="0 0 10 14" aria-hidden="true" focusable="false">
      {[2, 7, 12].map((cy) =>
        [2.5, 7.5].map((cx) => (
          <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.2" fill="currentColor" />
        )),
      )}
    </svg>
  );
}

/**
 * Floating toolbar for HTML annotation. It starts directly below the preview
 * and can be dragged anywhere inside the preview container.
 */
export const HtmlElementReviewToolbar: React.FC<{
  count: number;
  canHandoff: boolean;
  handoffBusy: boolean;
  onClearAll: () => void;
  onRefresh: () => void;
  onHandoff: () => void;
  onExit: () => void;
}> = ({
  count,
  canHandoff,
  handoffBusy,
  onClearAll,
  onRefresh,
  onHandoff,
  onExit,
}) => {
  const { t } = useI18n();
  const toolbarRef = React.useRef<HTMLDivElement>(null);
  const dragRef = React.useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originLeft: number;
    originTop: number;
  } | null>(null);
  const [position, setPosition] = React.useState<{ left: number; top: number } | null>(null);

  React.useLayoutEffect(() => {
    const node = toolbarRef.current;
    const parent = node?.offsetParent as HTMLElement | null;
    const frame = parent?.querySelector("iframe");
    if (!node || !parent || !frame) return;
    const parentRect = parent.getBoundingClientRect();
    const frameRect = frame.getBoundingClientRect();
    setPosition(
      clampToParent(
        node,
        frameRect.left - parentRect.left + (frameRect.width - node.offsetWidth) / 2,
        frameRect.bottom - parentRect.top + TOOLBAR_EDGE_GAP,
      ),
    );
  }, []);

  const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!position) return;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originLeft: position.left,
      originTop: position.top,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    const node = toolbarRef.current;
    if (!drag || !node || drag.pointerId !== event.pointerId) return;
    setPosition(
      clampToParent(
        node,
        drag.originLeft + event.clientX - drag.startX,
        drag.originTop + event.clientY - drag.startY,
      ),
    );
  };

  const handlePointerEnd = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
  };

  const iconButtonClassName =
    "tw:flex tw:h-7 tw:w-7 tw:items-center tw:justify-center tw:rounded-full tw:border-0 tw:bg-transparent tw:text-white/80 tw:hover:bg-white/10 tw:focus-visible:bg-white/10 tw:disabled:cursor-not-allowed tw:disabled:opacity-40";

  return (
    <div
      ref={toolbarRef}
      role="toolbar"
      aria-label={t("contentViewer.htmlReview.toolbarLabel")}
      className="tw:absolute tw:z-30 tw:flex tw:items-center tw:gap-1 tw:rounded-full tw:bg-[#1f1f1f] tw:px-2 tw:py-1.5 tw:text-white tw:shadow-elevated"
      style={
        position
          ? { left: position.left, top: position.top }
          : { left: "50%", bottom: TOOLBAR_EDGE_GAP, transform: "translateX(-50%)" }
      }
    >
      <button
        type="button"
        className={`${iconButtonClassName} tw:cursor-grab tw:active:cursor-grabbing`}
        aria-label={t("contentViewer.htmlReview.dragToolbar")}
        title={t("contentViewer.htmlReview.dragToolbar")}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
      >
        <GripIcon />
      </button>
      <span className="tw:px-1 tw:text-xs tw:font-medium tw:whitespace-nowrap">
        {t("contentViewer.htmlReview.annotating", { count })}
      </span>
      <Popconfirm
        title={t("contentViewer.htmlReview.clearAllConfirm")}
        okText={t("contentViewer.htmlReview.clearAll")}
        cancelText={t("contentViewer.htmlReview.cancel")}
        okButtonProps={{ danger: true }}
        disabled={count === 0}
        onConfirm={onClearAll}
      >
        <button
          type="button"
          className={iconButtonClassName}
          disabled={count === 0}
          aria-label={t("contentViewer.htmlReview.clearAll")}
          title={t("contentViewer.htmlReview.clearAll")}
        >
          <MaterialIcon name="delete" />
        </button>
      </Popconfirm>
      <Tooltip title={t("contentViewer.htmlReview.refresh")}>
        <button
          type="button"
          className={iconButtonClassName}
          aria-label={t("contentViewer.htmlReview.refresh")}
          onClick={onRefresh}
        >
          <MaterialIcon name="refresh" />
        </button>
      </Tooltip>
      <button
        type="button"
        className="tw:h-7 tw:rounded-full tw:border-0 tw:bg-[var(--accent)] tw:px-3 tw:text-xs tw:font-medium tw:text-white tw:disabled:cursor-not-allowed tw:disabled:opacity-40"
        disabled={!canHandoff || handoffBusy}
        onClick={onHandoff}
      >
        {t("contentViewer.htmlReview.handoff")}
      </button>
      <Tooltip title={t("contentViewer.htmlReview.exit")}>
        <button
          type="button"
          className={iconButtonClassName}
          aria-label={t("contentViewer.htmlReview.exit")}
          onClick={onExit}
        >
          <MaterialIcon name="close" />
        </button>
      </Tooltip>
    </div>
  );
};
