import React from "react";
import { Input } from "antd";
import type { TextAreaRef } from "antd/es/input/TextArea";
import { useI18n } from "@/shared/i18n";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import {
  HTML_ELEMENT_REQUIREMENT_MAX,
  HTML_REVIEW_EDITOR_WIDTH,
  placeHtmlReviewEditor,
  type HtmlElementReviewPending,
} from "../lib/htmlElementReview";
import { UiButton } from "@/shared/ui/UiButton";

/**
 * The inline editor is anchored next to the selected element inside the
 * iframe's viewport. It starts at the element's top-left corner and moves
 * around the element when that side has no room, so it never covers the
 * element it edits.
 */
export const HtmlElementReviewEditor: React.FC<{
  pending: HtmlElementReviewPending;
  frameRef: React.RefObject<HTMLIFrameElement>;
  shakeKey?: number;
  onRequirementChange: (value: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ pending, frameRef, shakeKey = 0, onRequirementChange, onConfirm, onCancel }) => {
  const { t } = useI18n();
  const inputRef = React.useRef<TextAreaRef>(null);
  const cardRef = React.useRef<HTMLDivElement>(null);
  const [cardHeight, setCardHeight] = React.useState<number | null>(null);
  const [shaking, setShaking] = React.useState(false);
  const previousShakeKeyRef = React.useRef(shakeKey);
  const [frameBox, setFrameBox] = React.useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const target = pending.viewportRect;

  React.useLayoutEffect(() => {
    const frame = frameRef.current;
    const parent = frame?.parentElement;
    if (!frame || !parent) return;
    const measure = () => {
      const frameRect = frame.getBoundingClientRect();
      const parentRect = parent.getBoundingClientRect();
      const next = {
        left: frameRect.left - parentRect.left,
        top: frameRect.top - parentRect.top,
        width: frameRect.width,
        height: frameRect.height,
      };
      setFrameBox((current) =>
        current &&
        current.left === next.left &&
        current.top === next.top &&
        current.width === next.width &&
        current.height === next.height
          ? current
          : next,
      );
    };
    measure();
    const observer =
      typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    observer?.observe(frame);
    observer?.observe(parent);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [frameRef]);

  // The card is sized by its content, so measure it before choosing a spot.
  React.useLayoutEffect(() => {
    const node = cardRef.current;
    if (!node) return;
    const measure = () => {
      const height = node.getBoundingClientRect().height;
      if (height > 0) {
        setCardHeight((current) => (current === height ? current : height));
      }
    };
    measure();
    const observer =
      typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    observer?.observe(node);
    return () => observer?.disconnect();
  }, []);

  // A filled marker shakes once before an outside click is allowed to close it.
  React.useEffect(() => {
    if (shakeKey === previousShakeKeyRef.current) return;
    previousShakeKeyRef.current = shakeKey;
    setShaking(false);
    const frame = window.requestAnimationFrame(() => {
      setShaking(true);
      inputRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [shakeKey]);

  const width = frameBox
    ? Math.min(
        HTML_REVIEW_EDITOR_WIDTH,
        Math.max(160, Math.round(frameBox.width) - 16),
      )
    : HTML_REVIEW_EDITOR_WIDTH;
  const placement =
    frameBox && cardHeight !== null
      ? placeHtmlReviewEditor({
          target,
          bounds: { width: frameBox.width, height: frameBox.height },
          size: { width, height: cardHeight },
        })
      : null;
  const canConfirm = pending.requirement.trim().length > 0;
  const placed = Boolean(placement && frameBox);

  // Selecting an element in the preview must land the caret in the input. The
  // click happens inside the iframe, which keeps focus on the frame element, so
  // blur the frame first and retry on the following ticks.
  React.useEffect(() => {
    if (!placed) return;
    const focusInput = () => {
      const frame = frameRef.current;
      if (frame && document.activeElement === frame) frame.blur();
      inputRef.current?.focus({ preventScroll: true });
    };
    const frame = window.requestAnimationFrame(focusInput);
    const first = window.setTimeout(focusInput, 0);
    const second = window.setTimeout(focusInput, 80);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(first);
      window.clearTimeout(second);
    };
  }, [frameRef, pending.selection.fullXPath, placed]);

  // While the editor is open the preview must not keep the caret: whenever the
  // frame grabs focus, hand it straight back to the input.
  React.useEffect(() => {
    const frame = frameRef.current;
    if (!frame || !placed) return;
    const handleFrameFocus = () => {
      frame.blur();
      inputRef.current?.focus({ preventScroll: true });
    };
    frame.addEventListener("focus", handleFrameFocus);
    return () => frame.removeEventListener("focus", handleFrameFocus);
  }, [frameRef, placed]);

  return (
    <div
      ref={cardRef}
      role="dialog"
      aria-label={t("contentViewer.htmlReview.editorTitle")}
      className={`tw:absolute tw:z-20 tw:flex tw:items-center tw:gap-1 tw:rounded-xl tw:border tw:border-line-soft tw:bg-bg-elev-2 tw:px-1 tw:py-1 tw:shadow-elevated${shaking ? " ui-shake" : ""}`}
      style={
        placement && frameBox
          ? {
              left: frameBox.left + placement.left,
              top: frameBox.top + placement.top,
              width,
              boxSizing: "border-box",
            }
          : {
              left: -9999,
              top: -9999,
              width,
              boxSizing: "border-box",
              visibility: "hidden" as const,
            }
      }
      onAnimationEnd={() => setShaking(false)}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
          return;
        }
        if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
          event.preventDefault();
          if (canConfirm) onConfirm();
        }
      }}
    >
      <Input.TextArea
        ref={inputRef}
        className="tw:min-h-0 tw:flex-1 tw:self-stretch tw:resize-none"
        rows={1}
        autoSize
        variant="borderless"
        style={{ resize: "none" }}
        value={pending.requirement}
        maxLength={HTML_ELEMENT_REQUIREMENT_MAX}
        placeholder={t("contentViewer.htmlReview.editorPlaceholder")}
        aria-label={t("contentViewer.htmlReview.requirement")}
        onChange={(event) => onRequirementChange(event.target.value)}
      />
      <UiButton
        size="mini"
        variant="ghost"
        className="tw:shrink-0"
        iconOnly
        disabled={!canConfirm}
        aria-label={t("contentViewer.htmlReview.confirm")}
        title={t("contentViewer.htmlReview.confirm")}
        onClick={onConfirm}
      >
        <MaterialIcon name="keyboard_return" />
      </UiButton>
      <UiButton
        size="mini"
        variant="ghost"
        className="tw:shrink-0"
        iconOnly
        aria-label={t("contentViewer.htmlReview.cancel")}
        title={t("contentViewer.htmlReview.cancel")}
        onClick={onCancel}
      >
        <MaterialIcon name="delete" />
      </UiButton>
    </div>
  );
};
