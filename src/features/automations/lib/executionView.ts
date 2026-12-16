import { isEpochMillis } from "@/shared/utils/platformTime";
import type { AutomationExecutionResponse } from "@/shared/data";

export interface AutomationExecutionGroup {
  key: string;
  label: string;
  items: AutomationExecutionResponse[];
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function localDate(value?: number): Date | undefined {
  if (!isEpochMillis(value)) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export function automationTimeLabel(value?: number, format: "full" | "short" = "full"): string {
  const date = localDate(value);
  if (!date) return "--";
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return format === "short" ? clock : `${localDateKey(date)} ${clock}:${pad(date.getSeconds())}`;
}

export function automationExecutionDurationLabel(value?: number): string {
  if (value === undefined || value === null || value < 0) return "--";
  if (value < 1000) return `${value}ms`;
  return `${(value / 1000).toFixed(1)}s`;
}

export function automationExecutionPreview(
  item: AutomationExecutionResponse,
  fallback: { running: string; empty: string },
): string {
  const result = String(item.resultPreview || "").trim();
  if (result) return result;
  const error = String(item.error || "").trim();
  if (error) return error;
  return item.status === "running" ? fallback.running : fallback.empty;
}

export function mergeAutomationExecutionPages(
  current: AutomationExecutionResponse[],
  incoming: AutomationExecutionResponse[],
  replace: boolean,
): AutomationExecutionResponse[] {
  const next = new Map<string, AutomationExecutionResponse>();
  if (!replace) {
    current.forEach((item) => next.set(item.id, item));
  }
  incoming.forEach((item) => next.set(item.id, item));
  return Array.from(next.values()).sort(
    (left, right) => right.startedAt - left.startedAt || right.id.localeCompare(left.id),
  );
}

export function groupAutomationExecutions(
  items: AutomationExecutionResponse[],
  options: {
    locale: string;
    todayLabel: string;
    yesterdayLabel: string;
    now?: Date;
  },
): AutomationExecutionGroup[] {
  const now = options.now || new Date();
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const todayKey = localDateKey(now);
  const yesterdayKey = localDateKey(yesterday);
  const groups = new Map<string, AutomationExecutionResponse[]>();
  items.forEach((item) => {
    const date = localDate(item.startedAt);
    const key = date ? localDateKey(date) : "unknown";
    const group = groups.get(key) || [];
    group.push(item);
    groups.set(key, group);
  });
  return Array.from(groups.entries()).map(([key, groupItems]) => ({
    key,
    label:
      key === todayKey
        ? options.todayLabel
        : key === yesterdayKey
          ? options.yesterdayLabel
          : key === "unknown"
            ? "--"
            : new Intl.DateTimeFormat(options.locale, {
                month: "short",
                day: "numeric",
              }).format(groupItems[0].startedAt),
    items: groupItems,
  }));
}
