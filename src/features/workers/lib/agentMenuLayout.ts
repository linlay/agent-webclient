/**
 * 侧栏「选择智能体」菜单的高度上限。
 *
 * 菜单项数量就是智能体数量，没有天然上限；antd 的 `autoAdjustOverflow` 只切换
 * 上下方向，不会给超高的弹层加滚动，触发器又贴着侧栏顶部，所以智能体一多，
 * 菜单底部就直接溢出视口。这里按触发器的实际位置算出可用高度，把菜单收成
 * 一个可滚动的列表。
 *
 * 上下两侧取较大值：菜单最终落在哪一侧由 antd 按真实高度决定，取较大值能保证
 * 无论它翻到哪一侧，收口后的高度都放得下。
 */
export const AGENT_MENU_MAX_HEIGHT = 320;

/** 与弹层四周预留的视口留白保持一致。 */
export const AGENT_MENU_VIEWPORT_MARGIN = 12;

/**
 * 极矮窗口下仍保留的最小高度：低于这个值时保持一个可滚动的最小菜单，
 * 避免高度被算成 0 或负数而不可见。
 */
export const AGENT_MENU_MIN_HEIGHT = 120;

/**
 * @param anchor 触发器（智能体选择按钮）的视口矩形，取自 getBoundingClientRect()。
 * @param viewportHeight 视口高度，通常为 window.innerHeight。
 */
export function getAgentMenuMaxHeight(
  anchor: { top: number; bottom: number },
  viewportHeight: number,
  margin = AGENT_MENU_VIEWPORT_MARGIN,
): number {
  const { top, bottom } = anchor || { top: 0, bottom: 0 };
  if (![top, bottom, viewportHeight, margin].every(Number.isFinite)) {
    return AGENT_MENU_MAX_HEIGHT;
  }
  const below = viewportHeight - bottom - margin;
  const above = top - margin;
  const available = Math.max(below, above);
  if (available <= AGENT_MENU_MIN_HEIGHT) return AGENT_MENU_MIN_HEIGHT;
  return Math.min(AGENT_MENU_MAX_HEIGHT, available);
}
