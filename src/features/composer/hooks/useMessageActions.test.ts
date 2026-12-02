import { getAcceptedSelectedTextReferenceIds } from "@/features/selection/lib/selectedTextReference";
import {
  canProjectLiveQuerySession,
  canSendToTargetChat,
  hasSendableComposerMessage,
  resolveDifferentChatDetachRunDetail,
  normalizeQueryModelOverride,
  syncLiveSessionTerminalState,
} from "@/features/composer/hooks/useMessageActions";

function createDetachTestState(overrides: Record<string, unknown> = {}) {
  return {
    chatId: "",
    runId: "",
    streaming: false,
    currentRunAgentKey: "",
    runAgentById: new Map<string, string>(),
    chatAgentById: new Map<string, string>(),
    chats: [],
    ...overrides,
  } as never;
}

describe("canProjectLiveQuerySession", () => {
  const session = { requestId: "req_new", chatId: "chat_new" };

  it("keeps the query authoritative across newChat to canonical chatId promotion", () => {
    expect(canProjectLiveQuerySession({
      session,
      activeRequestId: "",
      visibleChatId: "chat_new",
      sessions: new Map([[session.requestId, session as never]]),
    })).toBe(true);
  });

  it("does not reclaim projection after a real chat switch or over another live session", () => {
    expect(canProjectLiveQuerySession({
      session,
      activeRequestId: "",
      visibleChatId: "chat_other",
      sessions: new Map([[session.requestId, session as never]]),
    })).toBe(false);
    expect(canProjectLiveQuerySession({
      session,
      activeRequestId: "req_other",
      visibleChatId: "chat_new",
      sessions: new Map([
        [session.requestId, session as never],
        ["req_other", { requestId: "req_other", chatId: "chat_new" } as never],
      ]),
    })).toBe(false);
  });
});

describe("normalizeQueryModelOverride", () => {
  it("preserves all six efforts and normalizes case plus EXTRA_HIGH", () => {
    expect(normalizeQueryModelOverride({ reasoningEffort: "xhigh" })).toEqual({
      reasoningEffort: "XHIGH",
    });
    expect(normalizeQueryModelOverride({ reasoningEffort: "EXTRA_HIGH" })).toEqual({
      reasoningEffort: "XHIGH",
    });
    expect(normalizeQueryModelOverride({ reasoningEffort: "MAX" })).toEqual({
      reasoningEffort: "MAX",
    });
    expect(normalizeQueryModelOverride({ reasoningEffort: "NONE" })).toEqual({
      reasoningEffort: "NONE",
    });
  });
});

describe("hasSendableComposerMessage", () => {
  it("requires query text even when references are present", () => {
    expect(hasSendableComposerMessage("", [{ type: "selection" }])).toBe(false);
    expect(hasSendableComposerMessage("   ", [])).toBe(false);
    expect(hasSendableComposerMessage("", [{ type: "file" }])).toBe(false);
    expect(hasSendableComposerMessage("hello", [])).toBe(true);
  });
  it("clears only accepted selected-text references", () => {
    expect(getAcceptedSelectedTextReferenceIds([
      { id: "selection-1", type: "selection" },
      { id: "file-1", type: "file" },
      { id: "selection-2", type: "selection" },
    ])).toEqual(["selection-1", "selection-2"]);
  });
});

describe("syncLiveSessionTerminalState", () => {
  it("marks the live session as finished for terminal run events", () => {
    const session = {
      streaming: true,
      abortController: new AbortController(),
    };

    const changed = syncLiveSessionTerminalState(session, {
      type: "run.complete",
    } as never);

    expect(changed).toBe(true);
    expect(session.streaming).toBe(false);
    expect(session.abortController).toBeNull();
  });

  it("keeps the live session active for non-terminal events", () => {
    const controller = new AbortController();
    const session = {
      streaming: true,
      abortController: controller,
    };

    const changed = syncLiveSessionTerminalState(session, {
      type: "content.delta",
    } as never);

    expect(changed).toBe(false);
    expect(session.streaming).toBe(true);
    expect(session.abortController).toBe(controller);
  });
});

describe("canSendToTargetChat", () => {
  it("blocks duplicate sends while the same chat is still actively streaming", () => {
    const session = {
      streaming: true,
      abortController: new AbortController(),
      chatId: "chat_1",
    };

    const allowed = canSendToTargetChat({
      currentActiveSession: session,
      currentStateChatId: "chat_1",
      targetChatId: "chat_1",
    });

    expect(allowed).toBe(false);
    expect(session.streaming).toBe(true);
  });

  it("keeps duplicate sends blocked while the active session is still marked streaming", () => {
    const session = {
      streaming: true,
      abortController: new AbortController(),
      chatId: "chat_1",
    };

    const allowed = canSendToTargetChat({
      currentActiveSession: session,
      currentStateChatId: "chat_1",
      targetChatId: "chat_1",
    });

    expect(allowed).toBe(false);
    expect(session.streaming).toBe(true);
    expect(session.abortController).not.toBeNull();
  });
});

describe("resolveDifferentChatDetachRunDetail", () => {
  it("returns detach event detail before sending to another chat while streaming", () => {
    const state = createDetachTestState({
      chatId: "chat_old",
      runId: "run_old",
      streaming: true,
      runAgentById: new Map([["run_old", "agent_old"]]),
    });

    const detail = resolveDifferentChatDetachRunDetail({
      currentActiveSession: {
        streaming: true,
        chatId: "chat_old",
        runId: "run_old",
        agentKey: "",
      },
      currentState: state,
      targetChatId: "chat_new",
    });

    expect(detail).toEqual({
      chatId: "chat_old",
      runId: "run_old",
      agentKey: "agent_old",
      owner: { kind: "agent", agentKey: "agent_old" },
      reason: "chat_switch",
    });
  });

  it("does not detach when sending to the currently active chat", () => {
    const state = createDetachTestState({
      chatId: "chat_old",
      runId: "run_old",
      streaming: true,
    });

    expect(resolveDifferentChatDetachRunDetail({
      currentActiveSession: {
        streaming: true,
        chatId: "chat_old",
        runId: "run_old",
        agentKey: "agent_old",
      },
      currentState: state,
      targetChatId: "chat_old",
    })).toBeNull();
  });
});
