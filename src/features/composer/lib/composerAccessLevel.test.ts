/** @jest-environment jsdom */
import { createInitialState } from "@/app/state/state";
import { appReducer } from "@/app/state/reducer";
import {
  readComposerAccessLevel, readComposerAccessOverride, readComposerQueryAccessLevel,
  updateComposerAccessLevel, syncRunAccessLevel,
  persistComposerAccessLevels, restoreComposerAccessLevels,
  resolveComposerAccessScope, type ComposerAccessTarget,
} from "./composerAccessLevel";

import { recordWorkspaceHandshake } from "@/shared/data/auth/storageIdentity";

const target = (chatId = "", agentKey = "agent-a", scope = "user-a"): ComposerAccessTarget => ({ scope, chatId, agentKey });
beforeEach(() => sessionStorage.clear());

it("isolates new Chat preferences by Agent, and existing Chats from each other and new Chat", () => {
  let state = createInitialState();
  const set = (address: ComposerAccessTarget, value: "ask_for_approval" | "auto_approve" | "full_access", initializeOnly = false) => {
    state = appReducer(state, { type: "SET_COMPOSER_ACCESS_LEVEL", target: address, value, initializeOnly });
  };
  set(target(), "auto_approve");
  set(target("", "agent-b"), "full_access");
  set(target("chat-1"), "auto_approve", true);
  set(target("chat-1"), "full_access");
  state = appReducer(state, { type: "SET_CHAT_ID", chatId: "chat-2" });
  expect(readComposerAccessLevel(state, target("chat-2"))).toBe("ask_for_approval");
  state = appReducer(state, { type: "RESET_ACTIVE_CONVERSATION" });
  state = appReducer(state, { type: "SET_CHAT_ID", chatId: "chat-1" });
  expect(readComposerAccessLevel(state, target("chat-1"))).toBe("full_access");
  expect(readComposerAccessLevel(state, target())).toBe("auto_approve");
  expect(readComposerAccessLevel(state, target("", "agent-b"))).toBe("full_access");
  expect(readComposerAccessLevel(state, target("chat-1", "agent-a", "user-b"))).toBe("ask_for_approval");
});

it("initializes accepted Chat only once so repeated identity events cannot overwrite a newer choice", () => {
  let state = restoreComposerAccessLevels();
  state = updateComposerAccessLevel(state, target("chat-1"), "auto_approve", true);
  state = updateComposerAccessLevel(state, target("chat-1"), "ask_for_approval");
  state = updateComposerAccessLevel(state, target("chat-1"), "auto_approve", true);
  expect(readComposerAccessLevel(state, target("chat-1"))).toBe("ask_for_approval");
});

it("restores both scopes on reload, without sharing identities", () => {
  let state = restoreComposerAccessLevels();
  state = updateComposerAccessLevel(state, target(), "auto_approve");
  state = updateComposerAccessLevel(state, target("chat-1"), "full_access");
  persistComposerAccessLevels(state);
  const restored = createInitialState();
  expect(readComposerAccessLevel(restored, target())).toBe("auto_approve");
  expect(readComposerAccessLevel(restored, target("chat-1"))).toBe("full_access");
  expect(readComposerAccessLevel(restored, target("", "agent-a", "user-b"))).toBe("ask_for_approval");
});

it("ignores invalid persisted permissions and tolerates unavailable storage", () => {
  sessionStorage.setItem("agent-webclient.composer-access.v1", JSON.stringify({ accessLevelByChatId: { bad: "admin" } }));
  expect(restoreComposerAccessLevels().accessLevelByChatId).toEqual({});
  const spy = jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
  expect(restoreComposerAccessLevels()).toEqual({ accessLevelByChatId: {}, newChatAccessLevelByAgentKey: {} });
  spy.mockRestore();
});

it("separates standalone credentials without putting their text into persisted keys", () => {
  expect(resolveComposerAccessScope("credential-a")).not.toBe(resolveComposerAccessScope("credential-b"));
  expect(resolveComposerAccessScope("credential-a")).not.toContain("credential-a");
});


it("retains a verified workspace on token renewal and keeps other credentials separate", () => {
  const oldScope = resolveComposerAccessScope("old-token");
  recordWorkspaceHandshake("old-token", true);
  expect(resolveComposerAccessScope("old-token")).toBe(oldScope);
  recordWorkspaceHandshake("renewed-token", true);
  expect(resolveComposerAccessScope("renewed-token")).toBe(oldScope);
  expect(resolveComposerAccessScope("unverified")).not.toBe(oldScope);
  recordWorkspaceHandshake("renewed-token", false);
  expect(resolveComposerAccessScope("renewed-token")).not.toBe(oldScope);
});

it("distinguishes following a default from explicitly selecting the same level", () => {
  let state = restoreComposerAccessLevels();
  const address = target("chat-follow");
  expect(readComposerAccessLevel(state, address, "full_access")).toBe("full_access");
  state = updateComposerAccessLevel(state, address, "ask_for_approval");
  expect(readComposerAccessLevel(state, address, "full_access")).toBe("ask_for_approval");
  state = updateComposerAccessLevel(state, address, undefined);
  expect(readComposerAccessLevel(state, address, "full_access")).toBe("full_access");
});

 it("migrates an explicit v2 default to approval without turning it into backend inheritance", () => {
  const address = target("legacy-chat");
  const key = JSON.stringify([address.scope, address.chatId]);
  sessionStorage.setItem("agent-webclient.composer-access.v2", JSON.stringify({accessLevelByChatId: {[key]: "default"}, newChatAccessLevelByAgentKey: {}}));
  const state = restoreComposerAccessLevels();
  expect(readComposerAccessLevel(state, address, "full_access")).toBe("ask_for_approval");
  expect(readComposerAccessLevel(state, target("new-chat"), "full_access")).toBe("full_access");
});

it("commits confirmed runtime access changes to the original Chat without leaking to New Chat or other Chats", () => {
  let state = createInitialState();
  const scope = resolveComposerAccessScope(state.accessToken);
  const newChat = target("", "agent-a", scope);
  const chatA = target("chat-a", "agent-a", scope);
  const chatB = target("chat-b", "agent-a", scope);
  state = appReducer(state, { type: "SET_COMPOSER_ACCESS_LEVEL", target: newChat, value: "ask_for_approval" });
  state = appReducer(state, { type: "SET_COMPOSER_ACCESS_LEVEL", target: chatA, value: "ask_for_approval", initializeOnly: true });
  state = appReducer(state, { type: "SET_COMPOSER_ACCESS_LEVEL", target: chatB, value: "ask_for_approval" });
  state = appReducer(state, {
    type: "SYNC_COMPOSER_ACCESS_LEVEL",
    scope,
    chatId: "chat-a",
    snapshot: { runId: "run-1", accessLevel: "auto_approve", version: 2 },
    mode: "commit",
  });

  expect(readComposerAccessLevel(state, chatA)).toBe("auto_approve");
  expect(readComposerQueryAccessLevel(state, chatA)).toBe("auto_approve");
  expect(readComposerAccessOverride(state, chatA)).toBe("auto_approve");
  expect(readComposerAccessLevel(state, chatB)).toBe("ask_for_approval");
  expect(readComposerAccessLevel(state, newChat)).toBe("ask_for_approval");

  // Survives reload via sessionStorage even if history only contains the initial ask_for_approval query.
  persistComposerAccessLevels(state);
  let reloaded = createInitialState();
  reloaded = appReducer(reloaded, {
    type: "SYNC_COMPOSER_ACCESS_LEVEL",
    scope,
    chatId: "chat-a",
    snapshot: { runId: "run-1", accessLevel: "ask_for_approval", version: 1 },
    mode: "history",
  });
  expect(readComposerAccessLevel(reloaded, chatA)).toBe("auto_approve");
  expect(readComposerQueryAccessLevel(reloaded, chatA)).toBe("auto_approve");
});

it("ignores duplicate or stale versions so late events cannot downgrade or overwrite a later idle choice", () => {
  let state = createInitialState();
  const scope = resolveComposerAccessScope(state.accessToken);
  const chatA = target("chat-a", "agent-a", scope);
  state = syncRunAccessLevel(state, {
    scope, chatId: "chat-a", snapshot: { runId: "run-1", accessLevel: "full_access", version: 3 }, mode: "commit",
  });
  // Out-of-order older version
  state = syncRunAccessLevel(state, {
    scope, chatId: "chat-a", snapshot: { runId: "run-1", accessLevel: "ask_for_approval", version: 2 }, mode: "commit",
  });
  expect(readComposerAccessLevel(state, chatA)).toBe("full_access");

  // User later switches while idle, then a duplicate v3 arrives
  state = appReducer(state, { type: "SET_COMPOSER_ACCESS_LEVEL", target: chatA, value: "ask_for_approval" });
  state = syncRunAccessLevel(state, {
    scope, chatId: "chat-a", snapshot: { runId: "run-1", accessLevel: "full_access", version: 3 }, mode: "commit",
  });
  expect(readComposerAccessLevel(state, chatA)).toBe("ask_for_approval");
});

it("uses history last-run access level when no local preference exists, preserves explicit override, and never stores default", () => {
  let state = createInitialState();
  const scope = resolveComposerAccessScope(state.accessToken);
  const chatHistory = target("chat-history", "agent-a", scope);
  const chatNew = target("", "agent-a", scope);
  const chatEmpty = target("chat-empty", "agent-a", scope);

  state = appReducer(state, { type: "SET_COMPOSER_ACCESS_LEVEL", target: chatHistory, value: "default" });
  expect(readComposerAccessOverride(state, chatHistory)).toBeUndefined();

  state = appReducer(state, {
    type: "SYNC_COMPOSER_ACCESS_LEVEL",
    scope,
    chatId: "chat-history",
    snapshot: { runId: "run-1", accessLevel: "auto_approve", version: 1 },
    mode: "history",
  });
  expect(readComposerAccessOverride(state, chatHistory)).toBeUndefined();
  expect(readComposerAccessLevel(state, chatHistory, "ask_for_approval")).toBe("auto_approve");
  expect(readComposerQueryAccessLevel(state, chatHistory)).toBe("auto_approve");

  // Empty chat and New Chat still send "default" and display Agent default.
  expect(readComposerAccessLevel(state, chatEmpty, "full_access")).toBe("full_access");
  expect(readComposerQueryAccessLevel(state, chatEmpty)).toBe("default");
  expect(readComposerAccessLevel(state, chatNew, "full_access")).toBe("full_access");
  expect(readComposerQueryAccessLevel(state, chatNew)).toBe("default");

  // Deleting a Chat clears its access level state without affecting other Chats.
  state = appReducer(state, { type: "SET_COMPOSER_ACCESS_LEVEL", target: chatHistory, value: "full_access" });
  state = appReducer(state, { type: "CHAT_DELETED", chatId: "chat-history" });
  expect(readComposerAccessOverride(state, chatHistory)).toBeUndefined();
  expect(readComposerQueryAccessLevel(state, chatHistory)).toBe("default");
});
