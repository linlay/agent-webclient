import React, { useEffect, useState } from "react";
import { Tooltip, type TooltipProps } from "antd";

export type ComposerTooltipProps = TooltipProps & {
  /**
   * 触发按钮自己的菜单面板打开时为 true：隐藏该按钮 Tooltip。
   * 关闭面板后保持收起，直到下一次重新悬停/聚焦，避免关闭瞬间闪现。
   */
  suppressed?: boolean;
};

export const ComposerTooltip: React.FC<ComposerTooltipProps> = ({
  suppressed = false,
  open,
  onOpenChange,
  ...props
}) => {
  const [triggerOpen, setTriggerOpen] = useState(false);
  useEffect(() => {
    if (suppressed) setTriggerOpen(false);
  }, [suppressed]);
  useEffect(() => {
    if (!triggerOpen) return;
    // The floating title belongs to Desktop, so clicking it can skip mouseleave.
    const close = () => setTriggerOpen(false);
    window.addEventListener("agent:compact-floating-chat", close);
    return () => window.removeEventListener("agent:compact-floating-chat", close);
  }, [triggerOpen]);
  const mergedOpen = suppressed
    ? false
    : open !== undefined
      ? open
      : triggerOpen;
  return (
    <Tooltip
      rootClassName="composer-action-tooltip"
      {...props}
      open={mergedOpen}
      onOpenChange={(next) => {
        if (!suppressed) setTriggerOpen(next);
        onOpenChange?.(next);
      }}
    />
  );
};
