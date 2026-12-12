import { getClientStorage } from "@/shared/utils/clientStorage";
import type { QueryAccessLevel } from "@/shared/data";
import { mergeRunAccessLevel, type RunAccessLevelSnapshot } from "@/features/runs/lib/accessLevel";

export type ConcreteAccessLevel = Exclude<QueryAccessLevel, "default">;
export type SyncRunAccessLevelMode = "history" | "active" | "commit";

export interface ComposerAccessState {
  accessLevelByChatId: Record<string, QueryAccessLevel>;
  newChatAccessLevelByAgentKey: Record<string, QueryAccessLevel>;
  runtimeAccessLevelByRun?: Record<string, RunAccessLevelSnapshot>;
  lastRunAccessLevelByChatId?: Record<string, RunAccessLevelSnapshot>;
}

export interface ComposerAccessTarget {
  scope: string;
  chatId: string;
  agentKey: string;
}

const STORAGE_KEY = "agent-webclient.composer-access.v3";

export { resolveStorageIdentity as resolveComposerAccessScope } from "@/shared/data/auth/storageIdentity";

export function toConcreteAccessLevel(value: unknown): ConcreteAccessLevel | undefined {
  return value === "ask_for_approval" || value === "auto_approve" || value === "full_access"
    ? value
    : undefined;
}

export function composerAccessKey(target: ComposerAccessTarget): string {
  return JSON.stringify([target.scope, target.chatId || target.agentKey]);
}

export function readComposerAccessOverride(state: ComposerAccessState, target: ComposerAccessTarget): ConcreteAccessLevel | undefined {
  const values = target.chatId ? state.accessLevelByChatId : state.newChatAccessLevelByAgentKey;
  return toConcreteAccessLevel(values?.[composerAccessKey(target)]);
}

export function readChatLastRunAccessLevel(state: ComposerAccessState, target: ComposerAccessTarget): ConcreteAccessLevel | undefined {
  if (!target.chatId) return undefined;
  return toConcreteAccessLevel(state.lastRunAccessLevelByChatId?.[composerAccessKey(target)]?.accessLevel);
}

export function readComposerQueryAccessLevel(state: ComposerAccessState, target: ComposerAccessTarget): QueryAccessLevel {
  return readComposerAccessOverride(state, target) ?? readChatLastRunAccessLevel(state, target) ?? "default";
}

export function readComposerAccessLevel(
  state: ComposerAccessState,
  target: ComposerAccessTarget,
  defaultLevel: QueryAccessLevel = "ask_for_approval",
): QueryAccessLevel {
  return readComposerAccessOverride(state, target) ?? readChatLastRunAccessLevel(state, target) ?? defaultLevel;
}

export function updateComposerAccessLevel(
  state: ComposerAccessState,
  target: ComposerAccessTarget,
  value: QueryAccessLevel | undefined,
  initializeOnly = false,
): ComposerAccessState {
  if (!target.chatId && !target.agentKey) return state;
  const concrete = value === undefined ? undefined : toConcreteAccessLevel(value);
  if (value !== undefined && !concrete) return state;
  const field = target.chatId ? "accessLevelByChatId" : "newChatAccessLevelByAgentKey";
  const key = composerAccessKey(target);
  if (initializeOnly && toConcreteAccessLevel(state[field]?.[key]) !== undefined) return state;
  const values = { ...state[field] };
  if (concrete === undefined) delete values[key];
  else values[key] = concrete;
  return { ...state, [field]: values };
}

export function syncRunAccessLevel<S extends ComposerAccessState>(
  state: S,
  input: {
    scope: string;
    chatId: string;
    snapshot: RunAccessLevelSnapshot;
    mode?: SyncRunAccessLevelMode;
  },
): S {
  const { scope, chatId, snapshot, mode = "history" } = input;
  if (!chatId || !snapshot.runId) return state;
  const concrete = toConcreteAccessLevel(snapshot.accessLevel);
  if (!concrete) return state;
  const normalized: RunAccessLevelSnapshot = { ...snapshot, accessLevel: concrete };
  const runKey = JSON.stringify([scope, chatId, normalized.runId]);
  const previousRun = state.runtimeAccessLevelByRun?.[runKey];
  const mergedRun = mergeRunAccessLevel(previousRun, normalized);
  if (previousRun && mergedRun === previousRun) return state;

  const chatKey = composerAccessKey({ scope, chatId, agentKey: "" });
  const previousChat = state.lastRunAccessLevelByChatId?.[chatKey];
  const mergedChat = mergeRunAccessLevel(previousChat, mergedRun);

  let nextAccessByChatId = state.accessLevelByChatId;
  const currentOverride = toConcreteAccessLevel(state.accessLevelByChatId?.[chatKey]);
  if (mode === "commit" || (mode === "active" && mergedRun.version > 1)) {
    if (currentOverride !== mergedRun.accessLevel) {
      nextAccessByChatId = { ...state.accessLevelByChatId, [chatKey]: mergedRun.accessLevel };
    }
  } else if (mode === "active") {
    if (currentOverride !== undefined && currentOverride !== mergedRun.accessLevel) {
      nextAccessByChatId = { ...state.accessLevelByChatId };
      delete nextAccessByChatId[chatKey];
    }
  }

  return {
    ...state,
    runtimeAccessLevelByRun: { ...state.runtimeAccessLevelByRun, [runKey]: mergedRun },
    lastRunAccessLevelByChatId: mergedChat === previousChat
      ? state.lastRunAccessLevelByChatId
      : { ...state.lastRunAccessLevelByChatId, [chatKey]: mergedChat },
    accessLevelByChatId: nextAccessByChatId,
  };
}

export function removeChatAccessLevel<S extends ComposerAccessState>(state: S, scope: string, chatId: string): S {
  if (!chatId) return state;
  const chatKey = composerAccessKey({ scope, chatId, agentKey: "" });
  const runPrefix = JSON.stringify([scope, chatId, ""]).slice(0, -3);
  let changed = false;

  let accessLevelByChatId = state.accessLevelByChatId;
  if (chatKey in accessLevelByChatId) {
    accessLevelByChatId = { ...accessLevelByChatId };
    delete accessLevelByChatId[chatKey];
    changed = true;
  }

  let lastRunAccessLevelByChatId = state.lastRunAccessLevelByChatId;
  if (lastRunAccessLevelByChatId && chatKey in lastRunAccessLevelByChatId) {
    lastRunAccessLevelByChatId = { ...lastRunAccessLevelByChatId };
    delete lastRunAccessLevelByChatId[chatKey];
    changed = true;
  }

  let runtimeAccessLevelByRun = state.runtimeAccessLevelByRun;
  if (runtimeAccessLevelByRun) {
    const keys = Object.keys(runtimeAccessLevelByRun).filter(key => key.startsWith(runPrefix));
    if (keys.length > 0) {
      runtimeAccessLevelByRun = { ...runtimeAccessLevelByRun };
      for (const key of keys) delete runtimeAccessLevelByRun[key];
      changed = true;
    }
  }

  if (!changed) return state;
  return {
    ...state,
    accessLevelByChatId,
    lastRunAccessLevelByChatId,
    runtimeAccessLevelByRun,
  };
}

function normalizeValues(value: unknown, legacy = false): Record<string, QueryAccessLevel> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).map(([key, level]) => [key, legacy && level === "default" ? "ask_for_approval" : level]).filter(([, level]) =>
    level === "ask_for_approval" || level === "auto_approve" || level === "full_access",
  ));
}

export function restoreComposerAccessLevels(): ComposerAccessState {
  try {
    const stored = getClientStorage("session").getItem(STORAGE_KEY);
    const value = JSON.parse(stored ?? getClientStorage("session").getItem("agent-webclient.composer-access.v2") ?? "{}");
    const legacy = stored === null;
    return {
      accessLevelByChatId: normalizeValues(value?.accessLevelByChatId, legacy),
      newChatAccessLevelByAgentKey: normalizeValues(value?.newChatAccessLevelByAgentKey, legacy),
    };
  } catch {
    return { accessLevelByChatId: {}, newChatAccessLevelByAgentKey: {} };
  }
}

export function persistComposerAccessLevels(state: ComposerAccessState): void {
  try {
    getClientStorage("session").setItem(STORAGE_KEY, JSON.stringify({
      accessLevelByChatId: state.accessLevelByChatId,
      newChatAccessLevelByAgentKey: state.newChatAccessLevelByAgentKey,
    }));
  } catch {
    // Keep in-memory preferences when storage is unavailable.
  }
}
