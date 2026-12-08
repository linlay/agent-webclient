import React, { useEffect, useRef, useState } from "react";
import { Tooltip, Typography } from "antd";
import libraryPresentation from "@/shared/ui/Presentation.module.css";

export const OverflowTabTitle: React.FC<{
  title: string;
  tooltipContent?: React.ReactNode;
  forceTooltip?: boolean;
  tooltipDisabled?: boolean;
  placement?: "right" | "rightTop" | "top" | "bottom";
  maxWidthClassName?: string;
}> = ({
  title,
  tooltipContent,
  forceTooltip = false,
  tooltipDisabled = false,
  placement = "rightTop",
  maxWidthClassName = "tw:!max-w-[100px]",
}) => {
  const textRef = useRef<HTMLSpanElement>(null);
  const [overflows, setOverflows] = useState(false);

  useEffect(() => {
    const element = textRef.current;
    if (!element) return;
    const measure = () => {
      setOverflows(element.scrollWidth > element.clientWidth);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [title]);

  const label = (
    <Typography.Text
      ref={textRef}
      ellipsis
      className={[libraryPresentation.typography, maxWidthClassName]
        .filter(Boolean)
        .join(" ")}
    >
      {title}
    </Typography.Text>
  );

  if (tooltipDisabled || (!overflows && !forceTooltip)) {
    return label;
  }

  return (
    <Tooltip
      title={tooltipContent ?? title}
      placement={placement}
      mouseEnterDelay={0.4}
      zIndex={1000}
    >
      {label}
    </Tooltip>
  );
};
