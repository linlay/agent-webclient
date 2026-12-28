export const PROJECT_TREE_ROW_HEIGHT = 27;
export const PROJECT_TREE_STICKY_MAX_ITEMS = 8;
export const PROJECT_TREE_STICKY_MAX_VIEWPORT_RATIO = 0.4;

export interface StickyDirectoryMetric {
  path: string;
  depth: number;
  top: number;
  bottom: number;
}

export interface StickyDirectoryItem {
  path: string;
  depth: number;
  top: number;
  originTop: number;
}

export interface ProjectStickyResult {
  items: StickyDirectoryItem[];
  height: number;
}

export function resolveStickyMaxItems(
  viewportHeight: number,
  rowHeight: number = PROJECT_TREE_ROW_HEIGHT,
): number {
  if (!Number.isFinite(viewportHeight) || !Number.isFinite(rowHeight) || rowHeight <= 0) {
    return 0;
  }
  if (viewportHeight < rowHeight * 3) {
    return 0;
  }
  return Math.max(
    1,
    Math.min(
      PROJECT_TREE_STICKY_MAX_ITEMS,
      Math.floor((viewportHeight * PROJECT_TREE_STICKY_MAX_VIEWPORT_RATIO) / rowHeight),
    ),
  );
}

export function resolveProjectStickyDirectories(params: {
  metrics: StickyDirectoryMetric[];
  scrollTop: number;
  viewportHeight: number;
  rowHeight?: number;
  maxItems?: number;
}): ProjectStickyResult {
  const {
    metrics,
    scrollTop,
    viewportHeight,
    rowHeight = PROJECT_TREE_ROW_HEIGHT,
    maxItems,
  } = params;
  const limit = maxItems ?? resolveStickyMaxItems(viewportHeight, rowHeight);
  if (scrollTop <= 0 || limit <= 0 || rowHeight <= 0) {
    return { items: [], height: 0 };
  }

  const stack: StickyDirectoryMetric[] = [];
  for (const metric of metrics) {
    if (metric.bottom - metric.top <= rowHeight + 0.5) continue;
    const parent = stack[stack.length - 1];
    if (metric.depth !== stack.length) continue;
    if (parent && !metric.path.startsWith(`${parent.path}/`)) continue;

    const slotTop = scrollTop + stack.length * rowHeight;
    if (metric.top < slotTop && metric.bottom > slotTop) {
      stack.push(metric);
      if (stack.length >= limit) break;
    }
  }

  if (stack.length === 0) {
    return { items: [], height: 0 };
  }

  const lastIndex = stack.length - 1;
  const lastSlotBottom = scrollTop + stack.length * rowHeight;
  const rawPushOffset = Math.min(0, stack[lastIndex].bottom - lastSlotBottom);
  const pushOffset = Math.max(-rowHeight, Math.min(0, rawPushOffset));
  const height = Math.max(0, Math.round(stack.length * rowHeight + pushOffset));
  if (height <= 0) {
    return { items: [], height: 0 };
  }

  const items: StickyDirectoryItem[] = stack.map((metric, index) => ({
    path: metric.path,
    depth: metric.depth,
    top: index === lastIndex ? Math.round(index * rowHeight + pushOffset) : index * rowHeight,
    originTop: Math.max(0, Math.round(metric.top)),
  }));

  return { items, height };
}

export function isSameStickyResult(a: ProjectStickyResult, b: ProjectStickyResult): boolean {
  if (a.height !== b.height || a.items.length !== b.items.length) return false;
  for (let i = 0; i < a.items.length; i += 1) {
    const left = a.items[i];
    const right = b.items[i];
    if (
      left.path !== right.path
      || left.depth !== right.depth
      || left.top !== right.top
      || left.originTop !== right.originTop
    ) {
      return false;
    }
  }
  return true;
}
