/** @jest-environment jsdom */
import { createInitialState } from "@/app/state/state";
import { appReducer } from "@/app/state/reducer";
import { persistRemoteComposerModels, readComposerModel, readComposerModelKeyLocked, updateComposerModel, syncChatModel } from "./composerModelSelection";
import { resolveComposerAccessScope } from "./composerAccessLevel";

const old = { key: "old-model", reasoningEffort: "LOW" as const };
const fresh = { key: "new-model", reasoningEffort: "HIGH" as const };
const target = (chatId = "", scope = resolveComposerAccessScope(""), agentKey = "agent") => ({ chatId, scope, agentKey });

beforeEach(() => sessionStorage.clear());

it("reads Platform-synced Chat model without inferring from replay events or caching to sessionStorage", () => {
  let state = createInitialState();
  state = { ...state, currentAgent: { key: "agent", name: "Agent", modelKey: fresh.key, reasoningEffort: fresh.reasoningEffort } };
  state = appReducer(state, { type: "APPLY_CONVERSATION_REPLAY", snapshot: {
    ...createInitialState(), chatId: "old", events: [{ type: "request.query", chatId: "old", runId: "run-old", model: old }],
  } });
  // Replay events alone do not infer the Chat model.
  expect(readComposerModel(state, target("old"))).toEqual({});

  // Platform /api/chat model is authoritative.
  state = appReducer(state, { type: "SYNC_COMPOSER_MODEL", chatId: "old", value: old });
  expect(readComposerModel(state, target("old"))).toEqual(old);

  // Confirmed /api/chat/model updates only that Chat in memory.
  state = appReducer(state, { type: "SET_COMPOSER_MODEL", target: target("old"), value: { ...old, reasoningEffort: "MAX" } });
  expect(readComposerModel(state, target("old"))).toEqual({ ...old, reasoningEffort: "MAX" });
  expect(readComposerModel(state, target("other"))).toEqual({});
  expect(readComposerModel(state, target("old", "another-user"))).toEqual({});
  expect(readComposerModel(state, target())).toEqual(fresh);

  // Subsequent /api/chat sync overwrites stale memory with Platform's latest truth (or clears when absent).
  state = appReducer(state, { type: "SYNC_COMPOSER_MODEL", chatId: "old", value: fresh });
  expect(readComposerModel(state, target("old"))).toEqual(fresh);
  state = appReducer(state, { type: "SYNC_COMPOSER_MODEL", chatId: "old", value: undefined });
  expect(readComposerModel(state, target("old"))).toEqual({});
  expect(sessionStorage.length).toBe(0);
});

it("initializes accepted new Chat once and ignores duplicate identity events after a confirmed change", () => {
  let state = updateComposerModel(createInitialState(), target("accepted"), fresh, true);
  state = updateComposerModel(state, target("accepted"), old);
  state = updateComposerModel(state, target("accepted"), fresh, true);
  expect(readComposerModel(state, target("accepted"))).toEqual(old);
});

it("reads New Chat defaults only from matching currentAgent and follows server updates", () => {
  const state = { ...createInitialState(),
    currentAgent: { key: "agent", name: "Agent", modelKey: fresh.key, reasoningEffort: fresh.reasoningEffort },
    agents: [{ key: "other", name: "Other", modelKey: "list-model" }],
  };
  expect(readComposerModel(state, target())).toEqual(fresh);
  expect(readComposerModel(state, target("", undefined, "other"))).toEqual({});
  expect(readComposerModel({ ...state, currentAgent: null }, target())).toEqual({});
  expect(readComposerModel({ ...state, currentAgent: { ...state.currentAgent, modelKey: "updated" } }, target()).key).toBe("updated");
  expect(updateComposerModel(state, target(), old)).toBe(state);
});

it("clears a deleted Chat's model without touching other Chats", () => {
  let state = syncChatModel(createInitialState(), target("old"), old);
  state = syncChatModel(state, target("other"), fresh);
  state = appReducer(state, { type: "CHAT_DELETED", chatId: "old" });
  expect(readComposerModel(state, target("old"))).toEqual({});
  expect(readComposerModel(state, target("other"))).toEqual(fresh);
});

it("keeps remote New Chat model choices scoped to the matching remote agent in memory", () => {
  const state = { ...createInitialState(), currentAgent: {
    key: "agent", name: "Remote", mode: "CHANNEL" as const, modelKey: "default",
  } };
  const changed = updateComposerModel(state, target(), fresh);
  expect(readComposerModel(changed, target())).toEqual(fresh);
  expect(readComposerModel({ ...changed, currentAgent: null }, target())).toEqual({});
  expect(readComposerModel(changed, target("", "other-scope"))).toEqual({ key: "default" });
  expect(readComposerModel({ ...changed, currentAgent: { ...state.currentAgent, mode: "GENERAL" as const } }, target()))
    .toEqual({ key: "default" });
});

it.each(["PROXY", "CHANNEL"] as const)("restores only %s choices and expires a manual override after a newer main Run", mode => {
  const agent = { key: "agent", name: "Remote", mode, modelKey: "default" };
  const reload = () => ({ ...createInitialState(), currentAgent: agent });
  const replay = (runId: string) => appReducer(reload(), { type: "APPLY_CONVERSATION_REPLAY", agentMode: mode, snapshot: {
    ...createInitialState(), chatId: "remote", events: [
      { type: "request.query", chatId: "remote", runId, model: old },
      { type: "usage.snapshot", chatId: "remote", runId, model: { serviceTier: "PRIORITY" } },
      { type: "request.query", chatId: "remote", runId: "child", taskId: "t", model: fresh },
    ],
  } });
  const chat = target("remote");
  const history = { ...old, serviceTier: "PRIORITY" };
  const manual = { ...fresh, serviceTier: "STANDARD" };
  const first = replay("r1");
  expect(readComposerModel(first, chat)).toEqual(history);
  const edited = updateComposerModel(updateComposerModel(first, chat, manual), target(), fresh);
  persistRemoteComposerModels(edited);
  expect(readComposerModel(replay("r1"), chat)).toEqual(manual);
  expect(readComposerModel(reload(), target())).toEqual(fresh);
  expect(readComposerModel(reload(), target("remote", "another-user"))).toEqual({});
  expect(readComposerModel(replay("r2"), chat)).toEqual(history);
  const native = { ...reload(), currentAgent: { ...agent, mode: "GENERAL" as const } };
  expect(readComposerModel(syncChatModel(native, chat, old), chat)).toEqual(old);
  const removed = appReducer(replay("r1"), { type: "CHAT_DELETED", chatId: chat.chatId });
  persistRemoteComposerModels(removed);
  expect(readComposerModel(replay("r1"), chat)).toEqual(history);
});

it("keeps native settings out of session storage and ignores legacy overrides", () => {
  sessionStorage.setItem("agent-webclient.composer-model.v1", JSON.stringify({ modelOverridesByChatId: {
    [JSON.stringify([target().scope, "native"])]: { model: old, updatedAt: Date.now(), runId: "r1" },
  } }));
  const state = { ...createInitialState(), currentAgent: { key: "agent", name: "Native", mode: "GENERAL" as const } };
  expect(readComposerModel(state, target("native"))).toEqual({});
  persistRemoteComposerModels(updateComposerModel(state, target("native"), fresh));
  expect(sessionStorage.getItem("agent-webclient.remote-composer-model.v1")).toBeNull();
});

it("tracks authoritative Platform model lock in memory, preserves it across effort updates, and clears on unlock or delete", () => {
  let state = createInitialState();
  state = { ...state, currentAgent: { key: "agent", name: "Agent", mode: "GENERAL", modelKey: fresh.key, reasoningEffort: fresh.reasoningEffort } };

  // Authoritative /api/chat sync sets lock in memory without polluting readComposerModel or sessionStorage.
  state = appReducer(state, { type: "SYNC_COMPOSER_MODEL", chatId: "locked-chat", value: { ...old, keyLocked: true } });
  expect(readComposerModel(state, target("locked-chat"))).toEqual(old);
  expect(readComposerModelKeyLocked(state, target("locked-chat"))).toBe(true);
  expect(readComposerModelKeyLocked(state, target("other-chat"))).toBe(false);
  expect(readComposerModelKeyLocked(state, target(""))).toBe(false);
  expect(sessionStorage.length).toBe(0);

  // Adjusting reasoning effort via SET_COMPOSER_MODEL (omitting keyLocked) preserves the lock.
  state = appReducer(state, { type: "SET_COMPOSER_MODEL", target: target("locked-chat"), value: { ...old, reasoningEffort: "HIGH" } });
  expect(readComposerModel(state, target("locked-chat"))).toEqual({ ...old, reasoningEffort: "HIGH" });
  expect(readComposerModelKeyLocked(state, target("locked-chat"))).toBe(true);

  // Remote modes never report local Native chat lock.
  expect(readComposerModelKeyLocked({ ...state, currentAgent: { key: "agent", name: "Remote", mode: "PROXY" } }, target("locked-chat"))).toBe(false);
  expect(readComposerModelKeyLocked({ ...state, currentAgent: { key: "agent", name: "Remote", mode: "CHANNEL" } }, target("locked-chat"))).toBe(false);

  // Authoritative /api/chat without keyLocked (e.g. after server restart) clears the memory lock.
  const unlocked = appReducer(state, { type: "SYNC_COMPOSER_MODEL", chatId: "locked-chat", value: old });
  expect(readComposerModelKeyLocked(unlocked, target("locked-chat"))).toBe(false);

  // Deleting the chat clears its lock entry.
  const deleted = appReducer(state, { type: "CHAT_DELETED", chatId: "locked-chat" });
  expect(readComposerModelKeyLocked(deleted, target("locked-chat"))).toBe(false);
});
