import type { AgentEvent, AIUsageSnapshotEvent, AIUsageStats } from "@/shared/contracts/agentEvents";
import type { PublishedArtifact } from "@/features/artifacts/lib/artifactsState";
import type { Plan } from "@/features/plan/lib/planState";
import { AIUsageEventTypeEnum } from "@/shared/contracts/agentEvents";
import {
  readEpochMillis,
  readRequiredPlatformEventTimestamp,
} from "@/shared/utils/platformTime";

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object";
}

export function normalizeChatRunAnnouncement(activeRun: unknown) {
  if (!isObjectRecord(activeRun) || typeof activeRun.runId !== "string" || !activeRun.runId) return;
  const announcement = activeRun.announcement;
  if (!isObjectRecord(announcement) || typeof announcement.message !== "string") return;
  const timestamp = readEpochMillis(announcement.timestamp);
  const message = announcement.message.trim();
  if (timestamp === undefined || !message) return;
  return { runId: activeRun.runId, message, timestamp };
}

export function normalizeChatPlan(value: unknown): Plan | null | undefined {
  if (value === undefined) return undefined;
  if (value == null) return null;
  if (!isObjectRecord(value)) return undefined;

  const planId = String(value.planId || "").trim();
  if (!planId || !Array.isArray(value.tasks)) {
    return undefined;
  }
  const plan = value.tasks
    .filter(
      (item): item is Record<string, unknown> =>
        isObjectRecord(item) && typeof item.taskId === "string",
    )
    .map((item) => ({
      ...item,
      taskId: String(item.taskId),
    }));

  return { planId, plan };
}

function normalizeArtifactFile(value: unknown): PublishedArtifact | null {
  if (!isObjectRecord(value)) return null;

  const url = String(value.url || "").trim();
  const artifactId = String(
    value.artifactId || value.sha256 || value.url || value.name || "",
  ).trim();
  if (!url || !artifactId) {
    return null;
  }

  const sizeBytes = Number(value.sizeBytes ?? value.size);
  const timestamp = readEpochMillis(value.publishedAt) ?? readEpochMillis(value.timestamp) ?? 0;

  return {
    artifactId,
    source: "chat",
    artifact: {
      type: "file",
      name: String(value.name || artifactId).trim() || artifactId,
      mimeType:
        String(value.mimeType || "application/octet-stream").trim() ||
        "application/octet-stream",
      sha256: String(value.sha256 || "").trim(),
      sizeBytes: Number.isFinite(sizeBytes) && sizeBytes >= 0 ? sizeBytes : 0,
      url,
    },
    timestamp,
  };
}

export function normalizeChatArtifactItems(
  value: unknown,
): PublishedArtifact[] | undefined {
  if (value === undefined) return undefined;
  if (value == null) return [];
  if (!isObjectRecord(value)) return undefined;
  if (!Object.prototype.hasOwnProperty.call(value, "items")) return undefined;
  if (value.items == null) return [];
  if (!Array.isArray(value.items)) return undefined;

  const byId = new Map<string, PublishedArtifact>();
  for (const item of value.items) {
    const published = normalizeArtifactFile(item);
    if (published) byId.set(published.artifactId, published);
  }
  return [...byId.values()];
}

/**
 * The chat-detail endpoint is a persisted stream replay boundary.  Keep its
 * raw values out of reducer state unless the event has an explicit, strict
 * epoch-millisecond timestamp and every other present structured time is
 * valid as well.
 */
export function normalizeLoadedChatEvent(value: unknown): AgentEvent | null {
  if (!isObjectRecord(value) || ["tool.output", "tool.wait", "tool.wait.update"].includes(String(value.type))) {
    return null;
  }
  const timestamp = readRequiredPlatformEventTimestamp(value);
  if (timestamp === undefined) {
    return null;
  }
  return { ...value, timestamp } as AgentEvent;
}

export function normalizeLoadedChatEvents(value: unknown): AgentEvent[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map(normalizeLoadedChatEvent)
    .filter((event): event is AgentEvent => event !== null);
}

/** A detached observer may miss both the stream end and its global push.
 * Recover only from the matching main Run, never just from an idle UI. */
export function confirmedIdleRunId(
  chatId: string,
  data: Record<string, unknown>,
  events: AgentEvent[],
): string {
  if ((data.chatId && data.chatId !== chatId) || data.activeRun || data.hasActiveRun ||
    data.awaiting || data.hasPendingAwaiting) return "";
  const lastRunId = String(data.lastRunId || "").trim();
  if (lastRunId && (data.hasActiveRun === false || data.activeRun === null)) return lastRunId;
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i];
    if ((event.chatId && event.chatId !== chatId) || event.taskId ||
      (event.lane && event.lane !== "main") || event.hidden === true) continue;
    if (event.type === "run.start") return "";
    if (["run.complete", "run.cancel", "run.error"].includes(event.type)) {
      const id = String(event.runId || "").trim();
      return lastRunId && id !== lastRunId ? "" : id;
    }
  }
  return "";
}

function readUsageNumber(value: unknown): number | undefined {
  const next = Number(value);
  return Number.isFinite(next) && next >= 0 ? next : undefined;
}

function normalizeUsageTokenDetails(
  value: unknown,
): AIUsageStats["promptTokensDetails"] | undefined {
  if (!isObjectRecord(value)) {
    return undefined;
  }

  const cacheHitTokens = readUsageNumber(value.cacheHitTokens);
  const cacheMissTokens = readUsageNumber(value.cacheMissTokens);
  const reasoningTokens = readUsageNumber(value.reasoningTokens);
  const details: NonNullable<AIUsageStats["promptTokensDetails"]> = {};
  if (cacheHitTokens !== undefined) details.cacheHitTokens = cacheHitTokens;
  if (cacheMissTokens !== undefined) details.cacheMissTokens = cacheMissTokens;
  if (reasoningTokens !== undefined) details.reasoningTokens = reasoningTokens;
  return Object.keys(details).length > 0 ? details : undefined;
}

function normalizeUsageEstimatedCost(
  value: unknown,
): AIUsageStats["estimatedCost"] | undefined {
  if (!isObjectRecord(value)) {
    return undefined;
  }

  const cost: NonNullable<AIUsageStats["estimatedCost"]> = {};
  const currency =
    typeof value.currency === "string" ? value.currency.trim() : "";
  if (currency) cost.currency = currency;
  for (const key of [
    "inputCacheHit",
    "inputCacheMiss",
    "output",
    "total",
  ] as const) {
    const next = readUsageNumber(value[key]);
    if (next !== undefined) cost[key] = next;
  }
  return Object.keys(cost).length > 0 ? cost : undefined;
}

function normalizeUsageTiming(
  value: unknown,
): AIUsageStats["timing"] | undefined {
  if (!isObjectRecord(value)) {
    return undefined;
  }

  const timing: NonNullable<AIUsageStats["timing"]> = {};
  for (const key of [
    "firstTokenLatencyMs",
    "firstTokenLatencyTotalMs",
    "firstTokenLatencyCount",
    "generationDurationMs",
  ] as const) {
    const next = readUsageNumber(value[key]);
    if (next !== undefined) timing[key] = next;
  }
  return Object.keys(timing).length > 0 ? timing : undefined;
}

export function normalizeLoadedChatUsageStats(
  value: unknown,
): AIUsageStats | null {
  if (!isObjectRecord(value)) {
    return null;
  }

  const stats: AIUsageStats = {};
  const modelKey = String(value.modelKey || value.model_key || "").trim();
  if (modelKey) stats.modelKey = modelKey;
  for (const key of [
    "promptTokens",
    "completionTokens",
    "totalTokens",
    "llmChatCompletionCount",
    "toolCallCount",
  ] as const) {
    const next = readUsageNumber(value[key]);
    if (next !== undefined) stats[key] = next;
  }

  const promptTokensDetails = normalizeUsageTokenDetails(
    value.promptTokensDetails,
  );
  if (promptTokensDetails) stats.promptTokensDetails = promptTokensDetails;
  const completionTokensDetails = normalizeUsageTokenDetails(
    value.completionTokensDetails,
  );
  if (completionTokensDetails) {
    stats.completionTokensDetails = completionTokensDetails;
  }
  const estimatedCost = normalizeUsageEstimatedCost(value.estimatedCost);
  if (estimatedCost) stats.estimatedCost = estimatedCost;
  const timing = normalizeUsageTiming(value.timing);
  if (timing) stats.timing = timing;

  const totalTokens = stats.totalTokens ?? 0;
  const llmChatCompletionCount = stats.llmChatCompletionCount ?? 0;
  const toolCallCount = stats.toolCallCount ?? 0;
  return totalTokens > 0 ||
    llmChatCompletionCount > 0 ||
    toolCallCount > 0 ||
    estimatedCost ||
    timing
    ? stats
    : null;
}

function getLatestUsageSnapshotEvent(
  events: AgentEvent[],
): AIUsageSnapshotEvent | null {
  for (let eventIndex = events.length - 1; eventIndex >= 0; eventIndex--) {
    const event = events[eventIndex];
    if (event.type !== AIUsageEventTypeEnum.Snapshot) continue;
    return event as AIUsageSnapshotEvent;
  }
  return null;
}

function normalizeLoadedChatContextWindow(
  value: unknown,
): AIUsageSnapshotEvent["contextWindow"] | undefined {
  if (!isObjectRecord(value)) {
    return undefined;
  }

  const contextWindow: NonNullable<AIUsageSnapshotEvent["contextWindow"]> = {};
  const maxSize = readUsageNumber(value.maxSize);
  const currentSize = readUsageNumber(value.currentSize);
  const estimatedNextCallSize = readUsageNumber(value.estimatedNextCallSize);
  if (maxSize !== undefined) contextWindow.maxSize = maxSize;
  if (currentSize !== undefined) contextWindow.currentSize = currentSize;
  if (estimatedNextCallSize !== undefined) {
    contextWindow.estimatedNextCallSize = estimatedNextCallSize;
  }
  const modelKey = String(value.modelKey || "").trim();
  if (modelKey) contextWindow.modelKey = modelKey;
  const reasoningEffort = String(value.reasoningEffort || "").trim();
  if (reasoningEffort) contextWindow.reasoningEffort = reasoningEffort;
  return Object.keys(contextWindow).length > 0 ? contextWindow : undefined;
}

interface LoadedUsageSnapshotResult {
  eventIndex: number;
  snapshot: AIUsageSnapshotEvent;
}

function compareLoadedEventOrder(events: AgentEvent[], left: number, right: number): number {
  const a = events[left];
  const b = events[right];
  // Sequence is authoritative. Old exports can be unsorted and have no seq;
  // timestamps order those, with array order breaking equal/missing times.
  if (typeof a.seq === "number" && typeof b.seq === "number" && a.seq !== b.seq) return a.seq - b.seq;
  if (typeof a.timestamp === "number" && typeof b.timestamp === "number" && a.timestamp !== b.timestamp) return a.timestamp - b.timestamp;
  return left - right;
}

function latestLoadedUsageSnapshotFromEvents(
  chatId: string,
  events: AgentEvent[],
): LoadedUsageSnapshotResult | null {
  let latest: LoadedUsageSnapshotResult | null = null;
  for (let eventIndex = events.length - 1; eventIndex >= 0; eventIndex--) {
    const event = events[eventIndex];
    if (event.chatId && event.chatId !== chatId) continue;
    if (event.type !== AIUsageEventTypeEnum.Snapshot) {
      continue;
    }
    const snapshot = event as unknown as AIUsageSnapshotEvent;
    if (!snapshot.contextWindow && !snapshot.usage) continue;
    if (latest && compareLoadedEventOrder(events, eventIndex, latest.eventIndex) <= 0) continue;
    latest = {
      eventIndex,
      snapshot: {
        ...snapshot,
        type: AIUsageEventTypeEnum.Snapshot,
        chatId: String(snapshot.chatId || chatId),
      },
    };
  }
  return latest;
}

function latestCompactPostTokensAfterSnapshot(
  events: AgentEvent[],
  snapshot: LoadedUsageSnapshotResult,
): number | undefined {
  let bestTokens: number | undefined;
  let bestIndex = snapshot.eventIndex;
  for (let index = 0; index < events.length; index++) {
    const event = events[index];
    if (event.type !== "compact.complete") continue;
    if (compareLoadedEventOrder(events, index, bestIndex) <= 0) continue;
    if (event.chatId && event.chatId !== snapshot.snapshot.chatId) continue;
    if (event.scope !== "history" && event.runId && snapshot.snapshot.runId && event.runId !== snapshot.snapshot.runId) continue;
    const postTokens = event.level === "reset" ? 0 : readUsageNumber(event.currentTokens);
    if (postTokens !== undefined) {
      bestTokens = postTokens;
      bestIndex = index;
    }
  }
  return bestTokens;
}

function getRunId(value: unknown): string {
  return isObjectRecord(value) ? String(value.runId || "").trim() : "";
}

function getModelKey(value: unknown): string {
  if (!isObjectRecord(value)) return "";
  const model = value.model;
  if (isObjectRecord(model)) {
    const key = String(model.key || model.modelKey || "").trim();
    if (key) return key;
  }
  if (typeof model === "string") {
    const key = model.trim();
    if (key) return key;
  }
  if (isObjectRecord(value.contextWindow)) {
    const contextWindowKey = String(value.contextWindow.modelKey || "").trim();
    if (contextWindowKey) return contextWindowKey;
  }
  return String(value.modelKey || "").trim();
}

function resolveLoadedChatUsagePayload(
  chatData: Record<string, unknown>,
  latestUsageEvent: AIUsageSnapshotEvent | null,
): AIUsageSnapshotEvent["usage"] | null {
  const usage = isObjectRecord(chatData.usage) ? chatData.usage : null;
  const flatChatUsage = normalizeLoadedChatUsageStats(usage);
  const nestedCurrentUsage = normalizeLoadedChatUsageStats(usage?.current);
  const nestedRunUsage =
    normalizeLoadedChatUsageStats(usage?.run) ||
    normalizeLoadedChatUsageStats(usage?.lastRun);
  const nestedChatUsage = normalizeLoadedChatUsageStats(usage?.chat);
  const eventCurrentUsage = normalizeLoadedChatUsageStats(
    latestUsageEvent?.usage?.current,
  );
  const run = nestedRunUsage || undefined;
  const chat = nestedChatUsage || flatChatUsage || undefined;
  const current =
    nestedCurrentUsage || eventCurrentUsage || (run || chat ? {} : undefined);
  if (!current && !run && !chat) return null;
  return {
    ...(current ? { current } : {}),
    ...(run ? { run } : {}),
    ...(chat ? { chat } : {}),
  };
}

export function buildLoadedChatUsageSnapshot(
  chatId: string,
  chatData: Record<string, unknown>,
): AIUsageSnapshotEvent | null {
  const events = normalizeLoadedChatEvents(chatData.events);
  const eventSnapshot = latestLoadedUsageSnapshotFromEvents(chatId, events);
  const latestUsageEvent =
    eventSnapshot?.snapshot ?? getLatestUsageSnapshotEvent(events);
  const usage = resolveLoadedChatUsagePayload(chatData, latestUsageEvent);
  const runs = Array.isArray(chatData.runs)
    ? chatData.runs.filter(isObjectRecord)
    : [];
  const activeRun = isObjectRecord(chatData.activeRun)
    ? chatData.activeRun
    : null;
  const latestRun = runs
    .slice()
    .reverse()
    .find((run) => getRunId(run));
  const runWithUsage =
    (activeRun && normalizeLoadedChatUsageStats(activeRun.usage)
      ? activeRun
      : null) ||
    runs
      .slice()
      .reverse()
      .find((run) => Boolean(normalizeLoadedChatUsageStats(run.usage))) ||
    null;
  const runUsage = runWithUsage
    ? normalizeLoadedChatUsageStats(runWithUsage.usage)
    : null;
  const runId =
    getRunId(activeRun) ||
    getRunId(runWithUsage) ||
    getRunId(latestRun) ||
    String(latestUsageEvent?.runId || "").trim();
  const modelKey =
    getModelKey(activeRun) ||
    getModelKey(runWithUsage) ||
    getModelKey(latestRun) ||
    getModelKey(latestUsageEvent || undefined);

  if (eventSnapshot) {
    const compactPostTokens = latestCompactPostTokensAfterSnapshot(
      events,
      eventSnapshot,
    );
    const contextWindow =
      compactPostTokens === undefined
        ? eventSnapshot.snapshot.contextWindow
        : {
            ...(eventSnapshot.snapshot.contextWindow || {}),
            currentSize: compactPostTokens,
            estimatedNextCallSize: compactPostTokens,
          };
    return {
      ...eventSnapshot.snapshot,
      ...(runId ? { runId } : {}),
      ...(modelKey ? { model: { key: modelKey } } : {}),
      ...(contextWindow
        ? {
            contextWindow: {
              ...contextWindow,
              ...(modelKey ? { modelKey } : {}),
            },
          }
        : {}),
      usage: {
        ...(eventSnapshot.snapshot.usage || {}),
        ...(usage || {}),
        ...(runUsage && !eventSnapshot.snapshot.usage?.run && !usage?.run
          ? { run: runUsage }
          : {}),
      },
    };
  }

  if (!usage) {
    const contextWindow = normalizeLoadedChatContextWindow(
      chatData.contextWindow,
    );
    if (!contextWindow) return null;
    return {
      type: AIUsageEventTypeEnum.Snapshot,
      chatId,
      ...(runId ? { runId } : {}),
      ...(modelKey ? { model: { key: modelKey } } : {}),
      contextWindow: {
        ...contextWindow,
        ...(modelKey ? { modelKey } : {}),
      },
      usage: {},
    };
  }

  const contextWindow =
    normalizeLoadedChatContextWindow(chatData.contextWindow) ||
    normalizeLoadedChatContextWindow(latestUsageEvent?.contextWindow);
  return {
    type: AIUsageEventTypeEnum.Snapshot,
    chatId,
    runId,
    ...(modelKey ? { model: { key: modelKey } } : {}),
    ...(contextWindow
      ? {
          contextWindow: {
            ...contextWindow,
            ...(modelKey ? { modelKey } : {}),
          },
        }
      : {}),
    usage: {
      ...usage,
      ...(runUsage && !usage.run ? { run: runUsage } : {}),
    },
  };
}
