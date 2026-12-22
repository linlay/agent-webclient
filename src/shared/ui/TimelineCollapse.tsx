import { Collapse } from "antd";
import Style from "./TimelineCollapse.module.css";
import { useState } from "react";
import { notifyLocalLayoutToggle } from "@/shared/utils/localLayoutToggle";

interface TimelineCollapseProps {
  label: React.ReactNode;
  children: React.ReactNode;
  expanded?: boolean;
  onExpand?: (expanded: boolean) => void;
  destroyOnHidden?: boolean;
  expandIconPosition?: "start" | "end";
  className?: string;
  /** 展开体没有内容时传 false：隐藏箭头并禁止展开，头部仍按普通行渲染。默认 true。 */
  expandable?: boolean;
}

const KEY = "TimelineCollapse";
export const TimelineCollapse: React.FC<TimelineCollapseProps> = ({
  label,
  expanded,
  children,
  onExpand,
  destroyOnHidden,
  expandIconPosition = "end",
  className,
  expandable = true,
}) => {
  const [uncontrolledExpanded, setUncontrolledExpanded] = useState(false);
  // 不可展开时强制收起：既不响应点击，也不在内容消失后残留展开态。
  const isExpanded = expandable ? (expanded ?? uncontrolledExpanded) : false;
  return (
    <Collapse
      ghost
      activeKey={isExpanded ? [KEY] : []}
      onChange={(keys) => {
        if (!expandable) return;
        const nextExpanded = keys.includes(KEY);
        // 思考、工具、来源、等待、awaiting 都用这个折叠体：展开/收起会让条目
        // 原地长高，先告诉时间线舞台别按新输出贴底。
        notifyLocalLayoutToggle();
        if (expanded === undefined) setUncontrolledExpanded(nextExpanded);
        onExpand?.(nextExpanded);
      }}
      className={[Style.Collapse, className].filter(Boolean).join(" ")}
      destroyOnHidden={destroyOnHidden}
      expandIconPosition={expandIconPosition}
      expandIcon={expandable ? undefined : () => null}
      items={[
        {
          key: KEY,
          label,
          children,
          collapsible: expandable ? undefined : "disabled",
        },
      ]}
    />
  );
};
