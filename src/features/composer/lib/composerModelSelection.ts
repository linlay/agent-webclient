import { getClientStorage } from "@/shared/utils/clientStorage";
import type { Agent } from "@/features/agents/lib/agentState";
import type { ChatModel, QueryModelOverride } from "@/shared/data";
import type { AgentEvent } from "@/shared/contracts/agentEvents";
import { isRemoteModelMode, normalizeModelOptions, resolveChatModel, resolveChatModelRunId } from "@/features/runs/lib/modelSelection";
import { composerAccessKey, type ComposerAccessTarget } from "./composerAccessLevel";

interface ModelOverride {
  model: QueryModelOverride;
  updatedAt: number;
  runId: string;
}

export type ComposerChatModelInput = QueryModelOverride & Pick<ChatModel, "keyLocked">;

export interface ComposerModelState {
  /** History and accepted request projections are memory-only. */
  modelByChatId: Record<string, QueryModelOverride>;
  /** Authoritative per-Chat model lock returned by Platform (e.g. model attestation). Memory-only. */
  modelKeyLockedByChatId: Record<string, boolean>;
  /** Only PROXY and CHANNEL use replay or browser overrides. */
  modelRunIdByChatId: Record<string, string>;
  modelOverridesByChatId: Record<string, ModelOverride>;
  /** Native New Chat choice shown and sent while its save to the Agent default is in flight. Memory-only. */
  pendingAgentModel: { scope: string; agentKey: string; model: QueryModelOverride } | null;
}
const STORAGE_KEY = "agent-webclient.remote-composer-model.v1";
const MAX_OVERRIDES = 100;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function pruneOverrides(values: Record<string, ModelOverride>, now = Date.now()): Record<string, ModelOverride> {
  const entries = Object.entries(values).reverse().filter(([, value]) => value &&
    Number.isFinite(value.updatedAt) && value.updatedAt <= now && now - value.updatedAt < MAX_AGE_MS && value.model?.key);
  entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
  const retained = entries.slice(0, MAX_OVERRIDES);
  if (retained.length === Object.keys(values).length) return values;
  return Object.fromEntries(retained);
}

export function readComposerModel(state: ComposerModelState & { currentAgent?: Agent | null }, target: ComposerAccessTarget): QueryModelOverride {
  if (target.chatId) {
    const key = composerAccessKey(target);
    const override = isRemoteModelMode(state.currentAgent?.mode) && state.currentAgent?.key === target.agentKey
      ? state.modelOverridesByChatId[key] : undefined;
    if (override && Date.now() - override.updatedAt < MAX_AGE_MS) return override.model;
    return state.modelByChatId[key] || {};
  }
  const agent = state.currentAgent;
  if (!target.agentKey || agent?.key !== target.agentKey) return {};
  if (isRemoteModelMode(agent.mode)) {
    const draft = state.modelOverridesByChatId[JSON.stringify([target.scope, "new-chat", target.agentKey])];
    if (draft && Date.now() - draft.updatedAt < MAX_AGE_MS) return draft.model;
  }
  const pending = state.pendingAgentModel;
  const model = pending && pending.scope === target.scope && pending.agentKey === target.agentKey ? { ...pending.model }
    : normalizeModelOptions({ key: agent.modelKey, reasoningEffort: agent.reasoningEffort, serviceTier: agent.serviceTier });
  if (model.serviceTier === "STANDARD") delete model.serviceTier;
  return model;
}

export function readComposerModelKeyLocked(
  state: Pick<ComposerModelState, "modelKeyLockedByChatId"> & { currentAgent?: Agent | null },
  target: ComposerAccessTarget,
): boolean {
  if (!target.chatId) return false;
  if (isRemoteModelMode(state.currentAgent?.mode) && (!target.agentKey || state.currentAgent?.key === target.agentKey)) {
    return false;
  }
  return state.modelKeyLockedByChatId?.[composerAccessKey(target)] === true;
}

/** A null value settles the save: the choice is then read from the server-confirmed currentAgent again. */
export function setPendingAgentModel<S extends ComposerModelState>(state: S, target: ComposerAccessTarget, value: QueryModelOverride | null): S {
  if (value) return { ...state, pendingAgentModel: { scope: target.scope, agentKey: target.agentKey, model: normalizeModelOptions(value) } };
  const pending = state.pendingAgentModel;
  return pending && pending.scope === target.scope && pending.agentKey === target.agentKey ? { ...state, pendingAgentModel: null } : state;
}

export function updateComposerModel<S extends ComposerModelState & { currentAgent?: Agent | null }>(state: S, target: ComposerAccessTarget,
  value: ComposerChatModelInput | undefined, initializeOnly = false): S {
  const remote = Boolean(target.agentKey && state.currentAgent?.key === target.agentKey && isRemoteModelMode(state.currentAgent.mode));
  if (!target.chatId && !remote) return state;
  const key = target.chatId ? composerAccessKey(target) : JSON.stringify([target.scope, "new-chat", target.agentKey]);
  const model = normalizeModelOptions(value);
  if (initializeOnly) {
    if (!model.key || state.modelByChatId[key]?.key) return state;
    return { ...state, modelByChatId: { ...state.modelByChatId, [key]: model } };
  }
  if (!remote) {
    const resolvedValue = value && typeof value.keyLocked !== "boolean" && state.modelKeyLockedByChatId?.[key] === true
      ? { ...value, keyLocked: true }
      : value;
    return syncChatModel(state, target, resolvedValue);
  }
  const overrides = { ...state.modelOverridesByChatId };
  if (model.key) overrides[key] = { model, updatedAt: Date.now(), runId: state.modelRunIdByChatId[key] || "" };
  else delete overrides[key];
  return { ...state, modelOverridesByChatId: pruneOverrides(overrides) };
}

export function initializeRemoteChatModel<S extends ComposerModelState>(state: S, scope: string, chatId: string, events: AgentEvent[]): S {
  if (!chatId) return state;
  const key = composerAccessKey({ scope, chatId, agentKey: "" });
  const runId = resolveChatModelRunId(events, chatId);
  const value = resolveChatModel(events, chatId);
  let overrides = pruneOverrides(state.modelOverridesByChatId);
  if (overrides[key] && runId && overrides[key].runId !== runId) {
    overrides = { ...overrides };
    delete overrides[key];
  }
  const models = { ...state.modelByChatId };
  if (value) models[key] = value;
  else if (runId && state.modelRunIdByChatId[key] !== runId) delete models[key];
  return { ...state, modelByChatId: models, modelOverridesByChatId: overrides,
    modelRunIdByChatId: runId ? { ...state.modelRunIdByChatId, [key]: runId } : state.modelRunIdByChatId };
}

/** Applies the Chat model from Platform's /api/chat or chat.updated. */
export function syncChatModel<S extends ComposerModelState>(
  state: S,
  target: ComposerAccessTarget,
  value: ComposerChatModelInput | undefined,
): S {
  const key = composerAccessKey(target);
  const normalized = value ? normalizeModelOptions(value) : {};
  const nextModels = { ...state.modelByChatId };
  if (normalized.key) nextModels[key] = normalized;
  else delete nextModels[key];
  const nextLocked = { ...state.modelKeyLockedByChatId };
  if (value?.keyLocked === true) nextLocked[key] = true;
  else delete nextLocked[key];
  return { ...state, modelByChatId: nextModels, modelKeyLockedByChatId: nextLocked };
}

export function removeChatModel<S extends ComposerModelState>(state: S, scope: string, chatId: string): S {
  const key = composerAccessKey({ scope, chatId, agentKey: "" });
  const models = { ...state.modelByChatId };
  const locked = { ...state.modelKeyLockedByChatId };
  const runs = { ...state.modelRunIdByChatId };
  const overrides = { ...pruneOverrides(state.modelOverridesByChatId) };
  delete models[key]; delete locked[key]; delete runs[key]; delete overrides[key];
  return { ...state, modelByChatId: models, modelKeyLockedByChatId: locked, modelRunIdByChatId: runs, modelOverridesByChatId: overrides };
}

export function createInitialComposerModelState(): ComposerModelState {
  const empty = { modelByChatId: {}, modelKeyLockedByChatId: {}, modelRunIdByChatId: {}, modelOverridesByChatId: {}, pendingAgentModel: null };
  try {
    const value = JSON.parse(getClientStorage("session").getItem(STORAGE_KEY) || "{}");
    const raw = value?.modelOverridesByChatId;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return empty;
    const overrides = Object.fromEntries(Object.entries(raw).map(([key, item]) => {
      const entry = item as ModelOverride | null;
      return [key, { model: normalizeModelOptions(entry?.model), updatedAt: entry?.updatedAt,
        runId: typeof entry?.runId === "string" ? entry.runId : "" }];
    }));
    return { ...empty, modelOverridesByChatId: pruneOverrides(overrides as Record<string, ModelOverride>) };
  } catch { return empty; }
}
export function persistRemoteComposerModels(state: ComposerModelState): void {
  try {
    const storage = getClientStorage("session");
    const overrides = pruneOverrides(state.modelOverridesByChatId);
    if (Object.keys(overrides).length) storage.setItem(STORAGE_KEY, JSON.stringify({ modelOverridesByChatId: overrides }));
    else storage.removeItem(STORAGE_KEY);
  } catch { /* Keep in-memory choices if storage is unavailable. */ }
}
