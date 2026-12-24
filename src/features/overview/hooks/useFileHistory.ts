import React from "react";
import { getFileHistory } from "@/shared/data";
import {
  buildFileHistoryCacheKey,
  type OverviewFileChangeItem,
} from "@/features/overview/lib/overviewViewModel";

export type FileHistoryCacheEntry =
  | { status: "loading" }
  | { status: "loaded"; original: string; current: string }
  | { status: "unavailable" }
  | { status: "error" };

export type FileHistoryCache = Record<string, FileHistoryCacheEntry>;
type FileHistoryCacheUpdater = (
  update: (current: FileHistoryCache) => FileHistoryCache,
) => void;
type FileHistoryFetcher = typeof getFileHistory;

export function isFileHistoryDiffUnavailable(
  item: Pick<OverviewFileChangeItem, "operation" | "isDirectory" | "deleteMode">,
): boolean {
  return (
    item.operation === "delete" &&
    Boolean(item.isDirectory || item.deleteMode === "permanent")
  );
}

export async function loadFileHistoryForCache(params: {
  chatId: string;
  item: Pick<
    OverviewFileChangeItem,
    "runId" | "filePath" | "operation" | "isDirectory" | "deleteMode"
  >;
  cache: FileHistoryCache;
  updateCache: FileHistoryCacheUpdater;
  fetchHistory?: FileHistoryFetcher;
}): Promise<"loaded" | "unavailable" | "error" | "skipped"> {
  const { chatId, item, cache, updateCache, fetchHistory = getFileHistory } = params;
  const cacheKey = buildFileHistoryCacheKey(chatId, item);
  if (!chatId || !item.runId || !item.filePath) {
    updateCache((current) => ({ ...current, [cacheKey]: { status: "error" } }));
    return "error";
  }
  const existing = cache[cacheKey];
  if (existing && existing.status !== "error") return "skipped";
  if (isFileHistoryDiffUnavailable(item)) {
    updateCache((current) => ({
      ...current,
      [cacheKey]: { status: "unavailable" },
    }));
    return "unavailable";
  }
  updateCache((current) => ({ ...current, [cacheKey]: { status: "loading" } }));
  try {
    const [original, current] = await Promise.all([
      fetchHistory({ chatId, runId: item.runId, filePath: item.filePath, version: "original" }),
      fetchHistory({ chatId, runId: item.runId, filePath: item.filePath, version: "current" }),
    ]);
    updateCache((nextCache) => ({
      ...nextCache,
      [cacheKey]: {
        status: "loaded",
        original: original.data.content || "",
        current: current.data.content || "",
      },
    }));
    return "loaded";
  } catch (error) {
    const status = (error as { status?: number | null } | null)?.status;
    if (item.operation === "delete" && status === 404) {
      updateCache((current) => ({
        ...current,
        [cacheKey]: { status: "unavailable" },
      }));
      return "unavailable";
    }
    updateCache((current) => ({ ...current, [cacheKey]: { status: "error" } }));
    return "error";
  }
}

export function useFileHistory(chatId: string) {
  const [cache, setCache] = React.useState<FileHistoryCache>({});
  React.useEffect(() => setCache({}), [chatId]);
  const load = React.useCallback(
    (item: OverviewFileChangeItem) => {
      void loadFileHistoryForCache({ chatId, item, cache, updateCache: setCache });
    },
    [cache, chatId],
  );
  return { cache, load };
}
