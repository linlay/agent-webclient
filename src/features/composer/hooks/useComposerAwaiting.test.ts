import type { AppAction } from "@/app/state/AppContext";
import { createInitialState } from "@/app/state/state";
import type { ActiveAwaiting } from "@/features/tools/lib/toolsState";
import { readAwaitingSubmitId } from "@/features/tools/lib/awaitingSubmitTracker";
import { ApiError } from "@/shared/data";
import {
	buildPlanDecisionPlanningModeAction,
	resolveAwaitingSubmitAgentKey,
	submitComposerAwaiting,
} from "@/features/composer/hooks/useComposerAwaiting";

describe("resolveAwaitingSubmitAgentKey", () => {
	beforeEach(() => {
		Object.defineProperty(globalThis, "localStorage", {
			configurable: true,
			value: {
				getItem: () => "",
			},
		});
	});

	it("uses run identity when active awaiting omitted agentKey", () => {
		const state = {
			...createInitialState(),
			chatId: "chat_1",
			runId: "run_1",
			currentRunAgentKey: "agent_run",
			runAgentById: new Map([["run_1", "agent_run"]]),
			chatAgentById: new Map([["chat_1", "agent_chat"]]),
		};
		const activeAwaiting: ActiveAwaiting = {
			key: "run_1#await_1",
			runId: "run_1",
			awaitingId: "await_1",
			agentKey: "",
			timeout: null,
			mode: "question",
			questions: [],
		};

		expect(
			resolveAwaitingSubmitAgentKey({
				activeAwaiting,
				state,
				runId: "run_1",
			}),
		).toBe("agent_run");
	});

	it("builds planning mode actions for accepted plan decisions", () => {
		const activeAwaiting: ActiveAwaiting = {
			key: "run_1#await_1",
			runId: "run_1",
			awaitingId: "await_1",
			agentKey: "agent_run",
			timeout: null,
			mode: "plan",
			plan: {
				id: "confirm",
			},
		};

		expect(
			buildPlanDecisionPlanningModeAction({
				activeAwaiting,
				chatId: "chat_1",
				params: [{ id: "confirm", decision: "approve" }],
			}),
		).toEqual({
			type: "SET_PLANNING_MODE",
			chatId: "chat_1",
			enabled: false,
			persist: true,
		});

		expect(
			buildPlanDecisionPlanningModeAction({
				activeAwaiting,
				chatId: "chat_1",
				params: [{ id: "confirm", decision: "reject" }],
			}),
		).toEqual({
			type: "SET_PLANNING_MODE",
			chatId: "chat_1",
			enabled: true,
			persist: true,
		});
	});

	it("does not build planning mode actions for non-plan or missing decisions", () => {
		const questionAwaiting: ActiveAwaiting = {
			key: "run_1#await_1",
			runId: "run_1",
			awaitingId: "await_1",
			agentKey: "agent_run",
			timeout: null,
			mode: "question",
			questions: [],
		};

		expect(
			buildPlanDecisionPlanningModeAction({
				activeAwaiting: questionAwaiting,
				chatId: "chat_1",
				params: [{ id: "confirm", decision: "reject" }],
			}),
		).toBeNull();

		expect(
			buildPlanDecisionPlanningModeAction({
				activeAwaiting: null,
				chatId: "chat_1",
				params: [{ id: "confirm", decision: "approve" }],
			}),
		).toBeNull();

		expect(
			buildPlanDecisionPlanningModeAction({
				activeAwaiting: {
					key: "run_1#await_1",
					runId: "run_1",
					awaitingId: "await_1",
					agentKey: "agent_run",
					timeout: null,
					mode: "plan",
					plan: { id: "confirm" },
				},
				chatId: "chat_1",
				params: [],
			}),
		).toBeNull();
	});
});

describe("submitComposerAwaiting", () => {
  it.each([{}, { accepted: "false" }, { accepted: true, runId: "other" }, { accepted: true, awaitingId: "other" },
    { accepted: true, chatId: "other" }, { accepted: true, submitId: "other" }])(
    "keeps an approval open on an unconfirmed response %j", async data => {
      const clearActiveAwaiting = jest.fn();
      const result = await submitComposerAwaiting({
        activeAwaiting: { key: "run#dialog", runId: "run", awaitingId: "dialog", agentKey: "project", timeout: null,
          mode: "approval", approvals: [{ id: "tool", command: "read" }] },
        payload: { runId: "run", awaitingId: "dialog", params: [{ id: "tool", decision: "approve" }] },
        clearActiveAwaiting, dispatch: jest.fn(), message: { info: jest.fn(), warning: jest.fn() },
        state: { ...createInitialState(), chatId: "chat" }, t: key => key,
        submitAwaitingImpl: jest.fn().mockResolvedValue({ data }),
      });
      expect(clearActiveAwaiting).not.toHaveBeenCalled();
      expect(result).toBeInstanceOf(Error);
    },
  );

  it.each(["approve", "reject"] as const)("routes only the current engine approval with decision %s", async decision => {
    const submitAwaitingImpl = jest.fn().mockResolvedValue({ data: { accepted: true } });
    const activeAwaiting: ActiveAwaiting = {
      key: "run_1#external_A", runId: "run_1", awaitingId: "external_A", agentKey: "project",
      timeout: 300, mode: "approval", approvals: [{
        id: "call-1", command: '{"toolCallId":"call-1","title":"Change file"}', allowFreeText: false,
        options: [{ decision: "approve" }, { decision: "reject" }],
      }],
    };
    const payload = { runId: "run_1", awaitingId: "external_A", params: [{ id: "call-1", decision }] };
    const input = {
      activeAwaiting, payload, clearActiveAwaiting: jest.fn(), dispatch: jest.fn(),
      message: { info: jest.fn(), warning: jest.fn() }, state: { ...createInitialState(), chatId: "A" },
      t: (key: string) => key, submitAwaitingImpl,
    };
    await submitComposerAwaiting({ ...input, payload: { ...payload, runId: "old" } });
    await submitComposerAwaiting({ ...input, payload: { ...payload, awaitingId: "old" } });
    await submitComposerAwaiting({ ...input, payload: { ...payload, params: [{ id: "other-tool", decision }] } });
    await submitComposerAwaiting({ ...input, activeAwaiting: { ...activeAwaiting, resolutionReason: "remote_answered" } });
    expect(submitAwaitingImpl).not.toHaveBeenCalled();
    // A click and a shortcut can arrive before React disables the control.
    await Promise.all([submitComposerAwaiting(input), submitComposerAwaiting(input)]);
    expect(submitAwaitingImpl).toHaveBeenCalledTimes(1);
    expect(submitAwaitingImpl).toHaveBeenCalledWith(expect.objectContaining({
      ...payload, chatId: "A", owner: { kind: "agent", agentKey: "project" },
    }));
  });

	it("cannot submit an awaiting hidden by the shared conversation surface", async () => {
		const submitAwaitingImpl = jest.fn();
		const dispatch = jest.fn();
		await submitComposerAwaiting({
			activeAwaiting: { key: "run_1#await_1", runId: "run_1", awaitingId: "await_1", agentKey: "demo", timeout: null, mode: "question", questions: [] },
			clearActiveAwaiting: jest.fn(), dispatch,
			message: { info: jest.fn(), warning: jest.fn() },
			payload: { runId: "run_1", awaitingId: "await_1", params: [] },
			state: { ...createInitialState(), chatId: "A", chatSurfaceBlocked: true },
			t: key => key, submitAwaitingImpl,
		});
		expect(submitAwaitingImpl).not.toHaveBeenCalled();
		expect(dispatch).not.toHaveBeenCalled();
	});
	it.each(["checking", "unavailable", "forbidden"] as const)("cannot resume historical approval when Agent is %s", async status => {
    const submitAwaitingImpl = jest.fn();
    await submitComposerAwaiting({
      activeAwaiting: { key: "run_1#await_1", runId: "run_1", awaitingId: "await_1", agentKey: "demo", timeout: null, mode: "question", questions: [] },
      clearActiveAwaiting: jest.fn(), dispatch: jest.fn(),
      message: { info: jest.fn(), warning: jest.fn() },
      payload: { runId: "run_1", awaitingId: "await_1", params: [] },
      state: { ...createInitialState(), chatId: "A", chatAgentById: new Map([["A", "demo"]]), agentAvailability: { demo: status } },
      t: key => key, submitAwaitingImpl,
    });
    expect(submitAwaitingImpl).not.toHaveBeenCalled();
  });
	it.each(["accepted", "failed"])("ignores a late %s result after switching chats and unlocks failed attempts", async outcome => {
		let resolve!: (response: any) => void;
		let current = true;
		const dispatch = jest.fn(), clearActiveAwaiting = jest.fn();
		const pending = submitComposerAwaiting({
			activeAwaiting: { key: "run_1#await_1", runId: "run_1", awaitingId: "await_1", agentKey: "demo", timeout: null, mode: "question", questions: [] },
			clearActiveAwaiting, dispatch,
			message: { info: jest.fn(), warning: jest.fn() },
			payload: { runId: "run_1", awaitingId: "await_1", params: [] },
			state: { ...createInitialState(), chatId: "A" }, isCurrent: () => current,
			t: key => key, submitAwaitingImpl: () => new Promise(r => { resolve = r; }),
		});
		current = false;
		dispatch.mockClear();
		resolve({ data: { accepted: outcome === "accepted" } });
		await pending;
		expect(clearActiveAwaiting).not.toHaveBeenCalled();
		expect(dispatch).not.toHaveBeenCalled();
		if (outcome === "failed") expect(readAwaitingSubmitId("run_1", "await_1")).toBe("");
	});
	afterEach(() => {
		delete (globalThis as { window?: unknown }).window;
		delete (globalThis as { CustomEvent?: unknown }).CustomEvent;
	});

	it("does not attach when submit response continues the run", async () => {
		const dispatch = jest.fn<void, [AppAction]>();
		const clearActiveAwaiting = jest.fn();
		const dispatchEvent = jest.fn();
		class MockCustomEvent {
			type: string;
			detail: unknown;

			constructor(type: string, init?: { detail?: unknown }) {
				this.type = type;
				this.detail = init?.detail;
			}
		}
		Object.defineProperty(globalThis, "window", {
			configurable: true,
			value: {
				dispatchEvent,
				location: {
					pathname: "/",
					search: "",
				},
			},
		});
		Object.defineProperty(globalThis, "CustomEvent", {
			configurable: true,
			value: MockCustomEvent,
		});
		const submitAwaitingImpl = jest.fn().mockResolvedValue({
			data: {
				accepted: true,
				continued: true,
				detail: "continued",
			},
		});
		const activeAwaiting: ActiveAwaiting = {
			key: "run_1#await_1",
			runId: "run_1",
			awaitingId: "await_1",
			agentKey: "agent_run",
			timeout: null,
			mode: "question",
			questions: [],
		};

		await submitComposerAwaiting({
			activeAwaiting,
			clearActiveAwaiting,
			dispatch,
			message: {
				info: jest.fn(),
				warning: jest.fn(),
			},
			payload: {
				runId: "run_1",
				awaitingId: "await_1",
				params: [],
			},
			state: {
				...createInitialState(),
				chatId: "chat_1",
			},
			t: (key) => key,
			createSubmitId: () => "submit_test",
			submitAwaitingImpl,
		});

		expect(submitAwaitingImpl).toHaveBeenCalledWith({
			chatId: "chat_1",
			runId: "run_1",
			owner: { kind: "agent", agentKey: "agent_run" },
			awaitingId: "await_1",
			submitId: "submit_test",
			params: [],
		});
		expect(dispatch).toHaveBeenCalledWith({
			type: "PATCH_ACTIVE_AWAITING",
			patch: {
				pendingSubmitId: "submit_test",
			},
		});
		expect(clearActiveAwaiting).toHaveBeenCalledTimes(1);
		expect(dispatch).not.toHaveBeenCalledWith(
			expect.objectContaining({
				type: "SET_CURRENT_CHAT_ACTIVE_RUN",
			}),
		);
		expect(dispatch).not.toHaveBeenCalledWith(
			expect.objectContaining({
				type: "SET_RUN_ID",
			}),
		);
		expect(
			dispatchEvent.mock.calls.filter(
				([event]) => (event as { type?: string }).type === "agent:attach-run",
			),
		).toHaveLength(0);
	});

	it.each([
		["awaiting_expired", "composer.awaiting.expired", "warning"],
		["unknown_awaiting", "composer.awaiting.unknown", "warning"],
		["awaiting_interrupted", "composer.awaiting.interrupted", "warning"],
		["already_resolved", "composer.awaiting.alreadyResolved", "info"],
	] as const)(
		"clears and reloads chat for structured terminal code %s",
		async (code, messageKey, messageMethod) => {
			const dispatch = jest.fn<void, [AppAction]>();
			const clearActiveAwaiting = jest.fn();
			const dispatchEvent = jest.fn();
			class MockCustomEvent {
				type: string;
				detail: unknown;

				constructor(type: string, init?: { detail?: unknown }) {
					this.type = type;
					this.detail = init?.detail;
				}
			}
			Object.defineProperty(globalThis, "window", {
				configurable: true,
				value: {
					dispatchEvent,
					location: { pathname: "/", search: "" },
				},
			});
			Object.defineProperty(globalThis, "CustomEvent", {
				configurable: true,
				value: MockCustomEvent,
			});
			const info = jest.fn();
			const warning = jest.fn();
			const activeAwaiting: ActiveAwaiting = {
				key: "run_1#await_1",
				runId: "run_1",
				awaitingId: "await_1",
				agentKey: "agent_run",
				timeout: null,
				mode: "question",
				questions: [],
			};
			const submitAwaitingImpl = jest.fn().mockRejectedValue(new ApiError(
				code === "unknown_awaiting" ? "awaiting has expired" : "unknown awaitingId", {
				status: 409,
				platformError: {
					code,
					category: "tool_interaction",
					scope: "request",
					status: 409,
					retryable: false,
					message: code,
					diagnostics: null,
					raw: null,
					technicalText: code,
				},
			}));

			await submitComposerAwaiting({
				activeAwaiting,
				clearActiveAwaiting,
				dispatch,
				message: { info, warning },
				payload: {
					runId: "run_1",
					awaitingId: "await_1",
					params: [],
				},
				state: {
					...createInitialState(),
					chatId: "chat_1",
				},
				t: (key) => key,
				createSubmitId: () => "submit_test",
				submitAwaitingImpl,
			});

			expect(clearActiveAwaiting).toHaveBeenCalledTimes(1);
			expect(dispatch).toHaveBeenCalledWith({
				type: "SET_AWAITING_RUNTIME",
				activeAwaiting: null,
				pendingAwaitings: [],
			});
			expect(dispatch).toHaveBeenCalledWith({ type: "SET_STREAMING", streaming: false });
			expect(dispatch).toHaveBeenCalledWith({ type: "SET_ABORT_CONTROLLER", controller: null });
			expect(messageMethod === "info" ? info : warning).toHaveBeenCalledWith(messageKey);
			expect(dispatchEvent).toHaveBeenCalledWith(expect.objectContaining({
				type: "agent:load-chat",
				detail: { chatId: "chat_1" },
			}));
		},
	);

	it.each([
		["unknown awaitingId", "composer.awaiting.unknown"],
		["unknown_awaiting", "composer.awaiting.unknown"],
		["awaiting not found", "composer.awaiting.unknown"],
		["awaiting has expired", "composer.awaiting.expired"],
	] as const)("classifies legacy error text: %s", async (errorMessage, messageKey) => {
		const dispatch = jest.fn<void, [AppAction]>();
		const clearActiveAwaiting = jest.fn();
		const warning = jest.fn();
		const dispatchEvent = jest.fn();
		class MockCustomEvent {
			type: string;
			detail: unknown;
			constructor(type: string, init?: { detail?: unknown }) {
				this.type = type;
				this.detail = init?.detail;
			}
		}
		Object.defineProperty(globalThis, "window", {
			configurable: true,
			value: {
				dispatchEvent,
				location: { pathname: "/", search: "" },
			},
		});
		Object.defineProperty(globalThis, "CustomEvent", {
			configurable: true,
			value: MockCustomEvent,
		});

		await submitComposerAwaiting({
			activeAwaiting: {
				key: "run_1#await_1",
				runId: "run_1",
				awaitingId: "await_1",
				agentKey: "agent_run",
				timeout: null,
				mode: "question",
				questions: [],
			},
			clearActiveAwaiting,
			dispatch,
			message: { info: jest.fn(), warning },
			payload: { runId: "run_1", awaitingId: "await_1", params: [] },
			state: { ...createInitialState(), chatId: "chat_1" },
			t: (key) => key,
			createSubmitId: () => "submit_test",
			submitAwaitingImpl: jest.fn().mockRejectedValue(new Error(errorMessage)),
		});

		expect(warning).toHaveBeenCalledWith(messageKey);
		expect(clearActiveAwaiting).toHaveBeenCalledTimes(1);
		expect(dispatch).toHaveBeenCalledWith({
			type: "SET_AWAITING_RUNTIME",
			activeAwaiting: null,
			pendingAwaitings: [],
		});
		expect(dispatchEvent).toHaveBeenCalledWith(expect.objectContaining({
			type: "agent:load-chat",
		}));
	});

	it("preserves non-terminal structured errors even when the text mentions an expired awaiting", async () => {
		const dispatch = jest.fn<void, [AppAction]>();
		const clearActiveAwaiting = jest.fn();
		const info = jest.fn();
		const warning = jest.fn();
		const error = new ApiError("awaiting has expired", {
			status: 400,
			platformError: {
				code: "invalid_params",
				category: "tool_interaction",
				scope: "request",
				status: 400,
				retryable: false,
				message: "awaiting has expired",
				diagnostics: null,
				raw: null,
				technicalText: "awaiting has expired",
			},
		});

		const result = await submitComposerAwaiting({
			activeAwaiting: {
				key: "run_1#await_1",
				runId: "run_1",
				awaitingId: "await_1",
				agentKey: "agent_run",
				timeout: null,
				mode: "question",
				questions: [],
			},
			clearActiveAwaiting,
			dispatch,
			message: { info, warning },
			payload: { runId: "run_1", awaitingId: "await_1", params: [] },
			state: { ...createInitialState(), chatId: "chat_1" },
			t: (key) => key,
			createSubmitId: () => "submit_test",
			submitAwaitingImpl: jest.fn().mockRejectedValue(error),
		});

		expect(result).toBe(error);
		expect(clearActiveAwaiting).not.toHaveBeenCalled();
		expect(info).not.toHaveBeenCalled();
		expect(warning).not.toHaveBeenCalled();
		expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({
			type: "SET_AWAITING_RUNTIME",
		}));
	});
});
