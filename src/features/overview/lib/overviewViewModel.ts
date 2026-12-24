import type { FileChangeSummary } from "@/features/overview/lib/overviewState";
import type { PublishedArtifact } from "@/features/artifacts/lib/artifactsState";
import type { AgentEvent } from "@/shared/contracts/agentEvents";
import type { MaterialIconName } from "@/shared/ui/MaterialIcon";
import { readEpochMillis } from "@/shared/utils/platformTime";

export function getFileIcon(filePath: string): MaterialIconName {
  const ext = filePath.split(".").pop()?.toLowerCase() ?? "";
  const map: Record<string, MaterialIconName> = {
    ts: "code", tsx: "code", js: "javascript", jsx: "javascript",
    mjs: "javascript", cjs: "javascript", css: "css", scss: "css",
    sass: "css", less: "css", html: "html", htm: "html",
    json: "data_object", md: "description", mdx: "description", py: "code",
    java: "code", go: "code", rs: "code", sh: "terminal", bash: "terminal",
    zsh: "terminal", yaml: "description", yml: "description", toml: "settings",
    xml: "code", svg: "image", png: "image", jpg: "image", jpeg: "image",
    gif: "image", webp: "image", ico: "image", txt: "description",
    lock: "lock", env: "settings", properties: "settings",
  };
  return map[ext] ?? "description";
}

export interface OverviewArtifactItem {
  artifactId: string;
  artifact: PublishedArtifact["artifact"];
  timestamp: number;
}

export function buildOverviewArtifactItems(artifacts: PublishedArtifact[]): OverviewArtifactItem[] {
  return [...artifacts]
    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
    .map((item) => ({
      artifactId: item.artifactId,
      artifact: item.artifact,
      timestamp: item.timestamp || 0,
    }));
}

export interface OverviewFileChangeItem {
  runId: string;
  filePath: string;
  addedLines: number;
  deletedLines: number;
  editedLines: number;
  operationCount: number;
  lastUpdatedAt: number;
  operation?: "delete";
  isDirectory?: boolean;
  deleteMode?: string;
}

export type OverviewFileChangeScope = "all" | "current";

export interface OverviewFileChangeRunGroup {
  runId: string;
  turnIndex: number | null;
  promptPreview: string;
  startedAt: number;
  lastUpdatedAt: number;
  isCurrent: boolean;
  items: OverviewFileChangeItem[];
  addedLines: number;
  deletedLines: number;
  fileCount: number;
}

const PROMPT_PREVIEW_MAX_LENGTH = 80;

function normalizePromptPreview(message: unknown): string {
  if (typeof message !== "string") return "";
  const compact = message.replace(/\s+/g, " ").trim();
  if (!compact) return "";
  return compact.length > PROMPT_PREVIEW_MAX_LENGTH
    ? `${compact.slice(0, PROMPT_PREVIEW_MAX_LENGTH)}...`
    : compact;
}

export function buildFileChangeKey(runId: string, filePath: string): string {
  return `${runId}\u0000${filePath}`;
}

export function toggleExpandedFileChangeKey(
  current: ReadonlySet<string>,
  itemKey: string,
): { next: Set<string>; expanding: boolean } {
  const next = new Set(current);
  const expanding = !next.has(itemKey);
  if (expanding) next.add(itemKey);
  else next.delete(itemKey);
  return { next, expanding };
}

export function buildFileHistoryCacheKey(
  chatId: string,
  item: Pick<OverviewFileChangeItem, "runId" | "filePath">,
): string {
  return `${chatId}\u0000${item.runId}\u0000${item.filePath}`;
}

export function buildOverviewFileChangeItems(
  fileChanges: FileChangeSummary[],
): OverviewFileChangeItem[] {
  return [...fileChanges]
    .sort((a, b) => (b.lastUpdatedAt || 0) - (a.lastUpdatedAt || 0))
    .map((item) => ({
      runId: item.runId || "",
      filePath: item.filePath,
      addedLines: item.addedLines || 0,
      deletedLines: item.deletedLines || 0,
      editedLines: item.editedLines || 0,
      operationCount: item.operationCount || 0,
      lastUpdatedAt: item.lastUpdatedAt || 0,
      ...(item.operation === "delete"
        ? {
            operation: "delete" as const,
            ...(item.isDirectory === true ? { isDirectory: true } : {}),
            ...(item.deleteMode ? { deleteMode: item.deleteMode } : {}),
          }
        : {}),
    }));
}

export function buildOverviewFileChangeRunGroups(input: {
  chatId?: string;
  currentRunId?: string;
  events?: AgentEvent[];
  fileChanges: FileChangeSummary[];
}): OverviewFileChangeRunGroup[] {
  const items = buildOverviewFileChangeItems(input.fileChanges);
  if (items.length === 0) return [];

  const chatId = String(input.chatId || "").trim();
  const currentRunId = String(input.currentRunId || "").trim();
  const runMetaById = new Map<
    string,
    { turnIndex: number; promptPreview: string; startedAt: number }
  >();
  let nextTurnIndex = 1;

  for (const event of input.events || []) {
    if (!event) continue;
    if (chatId && event.chatId && event.chatId !== chatId) continue;
    if (event.lane === "btw" || event.lane === "explain") continue;
    if (event.hidden === true) continue;
    if (event.subAgentKey || event.taskId) continue;
    if (event.type !== "request.query" && event.type !== "run.start") continue;

    const runId = String(event.runId || "").trim();
    if (!runId) continue;

    const ts =
      readEpochMillis(event.startedAt) || readEpochMillis(event.timestamp) || 0;
    const promptPreview =
      event.type === "request.query" ? normalizePromptPreview(event.message) : "";

    const existing = runMetaById.get(runId);
    if (!existing) {
      runMetaById.set(runId, {
        turnIndex: nextTurnIndex++,
        promptPreview,
        startedAt: ts,
      });
    } else {
      if (!existing.promptPreview && promptPreview) {
        existing.promptPreview = promptPreview;
      }
      if (ts > 0 && (existing.startedAt === 0 || ts < existing.startedAt)) {
        existing.startedAt = ts;
      }
    }
  }

  const itemsByRunId = new Map<string, OverviewFileChangeItem[]>();
  for (const item of items) {
    const bucket = itemsByRunId.get(item.runId);
    if (bucket) {
      bucket.push(item);
    } else {
      itemsByRunId.set(item.runId, [item]);
    }
  }

  const groups: OverviewFileChangeRunGroup[] = [];
  for (const [runId, groupItems] of itemsByRunId.entries()) {
    const meta = runMetaById.get(runId);
    let addedLines = 0;
    let deletedLines = 0;
    let lastUpdatedAt = 0;
    for (const item of groupItems) {
      addedLines += item.addedLines;
      deletedLines += item.deletedLines;
      if (item.lastUpdatedAt > lastUpdatedAt) {
        lastUpdatedAt = item.lastUpdatedAt;
      }
    }
    groups.push({
      runId,
      turnIndex: meta ? meta.turnIndex : null,
      promptPreview: meta?.promptPreview || "",
      startedAt: meta?.startedAt || 0,
      lastUpdatedAt,
      isCurrent: Boolean(currentRunId && runId === currentRunId),
      items: groupItems,
      addedLines,
      deletedLines,
      fileCount: groupItems.length,
    });
  }

  groups.sort((a, b) => {
    if (a.turnIndex !== null && b.turnIndex !== null && a.turnIndex !== b.turnIndex) {
      return b.turnIndex - a.turnIndex;
    }
    if (a.lastUpdatedAt !== b.lastUpdatedAt) {
      return b.lastUpdatedAt - a.lastUpdatedAt;
    }
    if (a.startedAt !== b.startedAt) {
      return b.startedAt - a.startedAt;
    }
    return b.runId.localeCompare(a.runId);
  });

  return groups;
}

export function resolveDefaultExpandedFileChangeRunIds(
  groups: OverviewFileChangeRunGroup[],
): Set<string> {
  if (groups.length === 0) return new Set();
  const current = groups.find((group) => group.isCurrent);
  return new Set([current ? current.runId : groups[0].runId]);
}

export function toggleExpandedFileChangeRunId(
  current: ReadonlySet<string>,
  runId: string,
): Set<string> {
  const next = new Set(current);
  if (next.has(runId)) next.delete(runId);
  else next.add(runId);
  return next;
}

export function buildFileChangeAnimationSignatures(
  fileChanges: OverviewFileChangeItem[],
): Map<string, string> {
  return new Map(fileChanges.map((item) => [
    buildFileChangeKey(item.runId, item.filePath),
    [
      item.runId,
      item.addedLines,
      item.deletedLines,
      item.editedLines,
      item.operationCount,
      item.lastUpdatedAt,
      item.operation || "",
    ].join(":"),
  ]));
}

export function resolveAnimatedFileChangePaths(
  previous: Map<string, string>,
  next: Map<string, string>,
): string[] {
  const changedPaths: string[] = [];
  for (const [filePath, signature] of next.entries()) {
    if (previous.get(filePath) !== signature) changedPaths.push(filePath);
  }
  return changedPaths;
}
