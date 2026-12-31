const mockGetKBaseOptionsHttp = jest.fn();
jest.mock("@/shared/data/api/requests/kbases", () => ({getKBaseOptionsHttp: (...args: unknown[]) => mockGetKBaseOptionsHttp(...args)}));
const mockGetAgents = jest.fn();
const mockGetAgent = jest.fn();
const mockGetAgentFile = jest.fn();
const mockGetAgentOrder = jest.fn();
const mockGetChatOrder = jest.fn();
const mockPutChatOrder = jest.fn();
const mockGetChat = jest.fn();
const mockGetChats = jest.fn();
const mockGetChatRawJsonl = jest.fn();
const mockGetChatLLMTraceRaw = jest.fn();
const mockUpdateAgentName = jest.fn();
const mockGetAutomations = jest.fn();
const mockCompactChat = jest.fn();
const mockRequestPlatformData = jest.fn();
const mockGetBackendMode = jest.fn(() => "platform");

jest.mock("@/shared/data/api/http", () => ({
ApiError: class MockApiError extends Error {
		status: number | null;
		code: number | string | null;
		data: unknown;

		constructor(
			message: string,
			options: {
				status?: number | null;
				code?: number | string | null;
				data?: unknown;
			} = {},
		) {
			super(message);
			this.name = "ApiError";
			this.status = options.status ?? null;
			this.code = options.code ?? null;
			this.data = options.data ?? null;
		}
	},
ensureAccessToken: jest.fn(),
getCurrentAccessToken: jest.fn(() => ""),
setAccessToken: jest.fn()
}));
jest.mock("@/shared/data/api/resources/urls", () => ({
buildResourceUrl: jest.fn((file: string) => `/api/resource?file=${file}`)
}));
jest.mock("@/shared/data/api/resources", () => ({
downloadChatExport: jest.fn(),
downloadResource: jest.fn(),
getResourceText: jest.fn(),
getChatRawJsonl: (...args: unknown[]) => mockGetChatRawJsonl(...args),
getChatLLMTraceRaw: (...args: unknown[]) => mockGetChatLLMTraceRaw(...args)
}));
jest.mock("@/shared/data/api/requests/uploads", () => ({
uploadFile: jest.fn()
}));
jest.mock("@/shared/data/api/requests/agents", () => ({
getAgents: (...args: unknown[]) => mockGetAgents(...args),
getAgent: (...args: unknown[]) => mockGetAgent(...args),
getAgentOrder: (...args: unknown[]) => mockGetAgentOrder(...args),
updateAgentName: (...args: unknown[]) => mockUpdateAgentName(...args)
}));
jest.mock("@/shared/data/api/requests/projects", () => ({
getAgentFile: (...args: unknown[]) => mockGetAgentFile(...args)
}));
jest.mock("@/shared/data/api/requests/chats", () => ({
getChatOrder: (...args: unknown[]) => mockGetChatOrder(...args),
putChatOrder: (...args: unknown[]) => mockPutChatOrder(...args),
getChat: (...args: unknown[]) => mockGetChat(...args),
getChats: (...args: unknown[]) => mockGetChats(...args),
compactChat: (...args: unknown[]) => mockCompactChat(...args),
normalizeChatSummariesPayload: jest.fn((data: unknown) => data)
}));
jest.mock("@/shared/data/api/requests/automations", () => ({
getAutomations: (...args: unknown[]) => mockGetAutomations(...args)
}));

jest.mock("@/shared/data/api/dataRequestExecutor", () => ({
	requestDataThroughExecutor: (...args: unknown[]) => mockRequestPlatformData(...args),
}));

jest.mock("@/shared/config/backendMode", () => ({
	getBackendMode: () => mockGetBackendMode(),
}));

const ok = <T,>(data: T) => ({
	status: 200,
	code: 0,
	msg: "success",
	data,
});

describe("routedClient capability routing", () => {
	beforeEach(() => {
		jest.resetModules();
		jest.clearAllMocks();
		mockGetBackendMode.mockReturnValue("platform");
	});

	it.each(["platform", "gateway"])("routes a single unread request through %s", async backend => {
		mockGetBackendMode.mockReturnValue(backend);
		mockRequestPlatformData.mockResolvedValue(ok({ changed: true }));
		const { markChatUnread } = await import("./routedClient");
		const { linkRequest } = await import("./linkIdentity");
		await markChatUnread("~a~local");
		expect(mockRequestPlatformData).toHaveBeenCalledWith("/api/chat/unread", { chatId: "~a~local" });
		expect(linkRequest(mockRequestPlatformData.mock.calls[0][1])).toEqual({
			targetDeviceId: "a", payload: { chatId: "local" },
		});
	});

	it.each(["platform", "gateway"])("refreshes model options through %s on every forced request", async (backend) => {
		mockGetBackendMode.mockReturnValue(backend);
		const request = mockRequestPlatformData;
		request.mockResolvedValue(ok({ models: [{ key: "old" }] }));
		const routed = await import("./routedClient");
		await routed.getModelOptions("coder");
		await routed.getModelOptions("other");
		await routed.getModelOptions("coder");
		expect(request).toHaveBeenCalledTimes(2);
		for (const key of ["fresh-1", "fresh-2"]) {
			request.mockResolvedValue(ok({ models: [{ key }] }));
			expect((await routed.getModelOptions("coder", { force: true })).data.models).toEqual([{ key }]);
		}
		expect(request).toHaveBeenCalledTimes(4);
		expect((await routed.getModelOptions("coder")).data.models).toEqual([{ key: "fresh-2" }]);
		expect((await routed.getModelOptions("other")).data.models).toEqual([{ key: "old" }]);
		expect(request).toHaveBeenCalledTimes(4);
	});

	it("deduplicates by full agent key for 60s and leaves the global query unscoped", async () => {
		mockGetBackendMode.mockReturnValue("gateway");
		mockRequestPlatformData.mockResolvedValue(ok({ models: [] }));
		const routed = await import("./routedClient");
		const now = jest.spyOn(Date, "now").mockReturnValue(1000);
		try {
			const keys = ["~a1~zenmi", "~b2~zenmi", "~b2~other", "zenmi", undefined];
			await Promise.all([...keys, keys[0]].map(key => routed.getModelOptions(key)));
			expect(mockRequestPlatformData.mock.calls).toEqual(keys.map(agentKey =>
				["/api/model-options", agentKey ? { agentKey } : undefined]));
			now.mockReturnValue(60_999);
			await routed.getModelOptions(keys[0]);
			expect(mockRequestPlatformData).toHaveBeenCalledTimes(keys.length);
			now.mockReturnValue(61_000);
			await routed.getModelOptions(keys[0]);
			expect(mockRequestPlatformData).toHaveBeenCalledTimes(keys.length + 1);
		} finally {
			now.mockRestore();
		}
	});

	it("invalidates welcome query snapshots after editing an agent", async () => {
		const routed = await import("./routedClient");
		const { dataQueryCache } = await import("@/shared/data/query/serverState");
		await dataQueryCache.fetch('agent.detail:"agent-1"', async () => ({ greetings: ["Old"] }), { ttlMs: 30000 });
		mockUpdateAgentName.mockResolvedValue(ok({ key: "agent-1", name: "New" }));
		await routed.updateAgentName({ agentKey: "agent-1", name: "New" });
		expect(dataQueryCache.getSnapshot('agent.detail:"agent-1"', 30000).isStale).toBe(true);
	});

	it("routes Platform agent lists over WS with payload caching and dedupe", async () => {
		mockRequestPlatformData.mockResolvedValue(ok([{ key: "agent-1" }]));
		const routed = await import("./routedClient");
		const options = {
			includeChats: 5,

			scope: "nav" as const,
		};

		const [first, second] = await Promise.all([
			routed.getAgents(options),
			routed.getAgents(options),
		]);
		const third = await routed.getAgents(options);

		expect(first).toEqual(second);
		expect(third.data).toEqual([{ key: "agent-1" }]);
		expect(mockRequestPlatformData).toHaveBeenCalledTimes(1);
		expect(mockRequestPlatformData).toHaveBeenCalledWith("/api/agents", options);
		expect(mockGetAgents).not.toHaveBeenCalled();
	});

	it.each(["platform", "gateway"])("forwards project workspace filters over %s WebSocket", async (backend) => {
		mockGetBackendMode.mockReturnValue(backend);
		mockRequestPlatformData.mockResolvedValue(ok([]));
		const routed = await import("./routedClient");
		for (const hasWorkspace of [true, false]) {
			const options = { hasWorkspace, includeChats: 20, scope: "nav" as const };
			await routed.getAgents(options);
			expect(mockRequestPlatformData).toHaveBeenLastCalledWith("/api/agents", options);
		}
		expect(mockGetAgents).not.toHaveBeenCalled();
	});

	it.each(["platform", "gateway"])("forwards general chat filters over %s WebSocket", async (backend) => {
		mockGetBackendMode.mockReturnValue(backend);
		mockRequestPlatformData.mockResolvedValue(ok([]));
		const routed = await import("./routedClient");
		await routed.getChats({ hasWorkspace: false, pinned: false, limit: 9 });
		expect(mockRequestPlatformData).toHaveBeenLastCalledWith("/api/chats", { hasWorkspace: false, pinned: false, limit: 9 });
	});

	it("invalidates only the selected agent skills and keeps concurrent reads deduplicated", async () => {
		mockRequestPlatformData.mockImplementation(async (_path, payload) => ok({ agentKey: payload.agentKey, pinned: [], skills: [{ id: "a" }, { id: "b" }] }));
		const routed = await import("./routedClient");
		await routed.getAgentSkills("one");
		await routed.getAgentSkills("two");
		routed.invalidateAgentSkills("one");
		mockRequestPlatformData.mockResolvedValue(ok({ agentKey: "one", pinned: [], skills: [{ id: "b" }, { id: "new" }] }));
		const [first, second] = await Promise.all([routed.getAgentSkills("one"), routed.getAgentSkills("one")]);
		expect(first.data.skills.map(skill => skill.id)).toEqual(["b", "new"]);
		expect(second).toEqual(first);
		expect((await routed.getAgentSkills("two")).data.skills.map(skill => skill.id)).toEqual(["a", "b"]);
		expect(mockRequestPlatformData).toHaveBeenCalledTimes(3);
	});

	it("keeps skill caches separate after global language changes without payload locale", async () => {
		const { configureI18nRuntime } = await import("@/shared/i18n/runtime");
		const routed = await import("./routedClient");
		let finishChinese!: (value: ReturnType<typeof ok>) => void;
		mockRequestPlatformData.mockImplementation(() => require("@/shared/i18n/runtime").getI18nRuntimeConfig().locale === "zh-CN"
			? new Promise(resolve => { finishChinese = resolve; })
			: Promise.resolve(ok({ agentKey: "one", pinned: [], skills: [{ id: "office/word", displayName: "Word" }] })));
		configureI18nRuntime({ locale: "zh-CN" });
		const chinese = routed.getAgentSkills("one");
		await Promise.resolve();
		configureI18nRuntime({ locale: "en-US" });
		const english = await routed.getAgentSkills("one");
		expect(english.data.skills[0].displayName).toBe("Word");
		finishChinese(ok({ agentKey: "one", pinned: [], skills: [{ id: "office/word", displayName: "文档" }] }));
		await chinese;
		expect((await routed.getAgentSkills("one")).data.skills[0].displayName).toBe("Word");
		expect(mockRequestPlatformData).toHaveBeenCalledTimes(2);
		expect(mockRequestPlatformData).toHaveBeenNthCalledWith(1, "/api/skills", { agentKey: "one" });
		expect(mockRequestPlatformData).toHaveBeenNthCalledWith(2, "/api/skills", { agentKey: "one" });
		await routed.putAgentSkillPin({ id: "office/word", pinned: true });
		expect(mockRequestPlatformData).toHaveBeenLastCalledWith("/api/skills", { id: "office/word", pinned: true });
		expect(mockRequestPlatformData.mock.calls.some(([type]) => type === "/api/locale")).toBe(false);
	});

	it("routes agent detail over WS with cached request dedupe", async () => {
		mockRequestPlatformData.mockResolvedValue(ok({ key: "demo-agent" }));
		const routed = await import("./routedClient");

		const [first, second] = await Promise.all([
			routed.getAgent("demo-agent"),
			routed.getAgent("demo-agent"),
		]);
		const third = await routed.getAgent("demo-agent");

		expect(first).toEqual(second);
		expect(third.data).toEqual({ key: "demo-agent" });
		expect(mockRequestPlatformData).toHaveBeenCalledTimes(1);
		expect(mockRequestPlatformData).toHaveBeenCalledWith("/api/agent", {
			agentKey: "demo-agent",
		});
		expect(mockGetAgent).not.toHaveBeenCalled();
	});

	it("dedupes only concurrent chat detail requests", async () => {
		mockRequestPlatformData.mockResolvedValue(ok({ chatId: "chat-1" }));
		const routed = await import("./routedClient");

		const [first, second] = await Promise.all([
			routed.getChat("chat-1", false),
			routed.getChat("chat-1", false),
		]);
		const refreshed = await routed.getChat("chat-1", false);

		expect(first).toEqual(second);
		expect(refreshed.data).toEqual({ chatId: "chat-1" });
		expect(
			mockRequestPlatformData.mock.calls.filter(
				([type]) => type === "/api/chat",
			),
		).toHaveLength(2);
		expect(mockGetChat).not.toHaveBeenCalled();
	});

	it("keeps cached payloads independent and preserves invalidation", async () => {
		mockRequestPlatformData.mockImplementation(async (type: string, payload: unknown) =>
			ok(type === "/api/chat" ? payload : [{ key: "agent-1" }]),
		);
		mockUpdateAgentName.mockResolvedValue(ok({ key: "agent-1", name: "New name" }));
		const routed = await import("./routedClient");

		await routed.getChat("chat-1", false);
		await routed.getChat("chat-1", true);
		await routed.getAgents();
		await routed.getAgents();
		await routed.getAgent("agent-1");
		await routed.getAgent("agent-1");
		await routed.updateAgentName({ agentKey: "agent-1", name: "New name" });
		await routed.getAgents();
		await routed.getAgent("agent-1");

		expect(mockRequestPlatformData.mock.calls.filter(([type]) => type === "/api/chat"))
			.toHaveLength(2);
		expect(mockRequestPlatformData.mock.calls.filter(([type]) => type === "/api/agents"))
			.toHaveLength(2);
		expect(mockRequestPlatformData.mock.calls.filter(([type]) => type === "/api/agent"))
			.toHaveLength(2);
		expect(mockUpdateAgentName).toHaveBeenCalledTimes(1);
	});

	it("routes Platform raw text readers over WS", async () => {
		mockRequestPlatformData
			.mockResolvedValueOnce(ok('{"type":"message"}\n'))
			.mockResolvedValueOnce(ok({ runId: "run-1" }));
		const routed = await import("./routedClient");

		await expect(routed.getChatRawJsonl("chat-1")).resolves.toBe(
			'{"type":"message"}\n',
		);
		await expect(routed.getChatLLMTraceRaw("trace.json")).resolves.toBe(
			'{"runId":"run-1"}',
		);

		expect(mockRequestPlatformData).toHaveBeenNthCalledWith(1, "/api/chat/jsonl", {
			chatId: "chat-1",
		});
		expect(mockRequestPlatformData).toHaveBeenNthCalledWith(2, "/api/chat/llm-trace", {
			file: "trace.json",
		});
		expect(mockGetChatRawJsonl).not.toHaveBeenCalled();
		expect(mockGetChatLLMTraceRaw).not.toHaveBeenCalled();
	});

	it("routes Platform file reads over the Frame Port without HTTP", async () => {
		const params = {
			agentKey: "coder-agent",
			path: "/Users/demo/Project/src/project-file.ts",
		};
		mockRequestPlatformData.mockResolvedValue(ok({
			path: params.path,
			content: "export {};",
		}));
		const routed = await import("./routedClient");

		await expect(routed.getAgentFile(params)).resolves.toMatchObject({
			data: { path: params.path, content: "export {};" },
		});

		expect(mockRequestPlatformData).toHaveBeenCalledWith("/api/file", params);
		expect(mockGetAgentFile).not.toHaveBeenCalled();
	});

	it("preserves Platform file errors and never falls back to HTTP", async () => {
		const routed = await import("./routedClient");
		const failures = [
			Object.assign(new Error("File access denied by Platform"), {
				status: 403,
				code: 403,
			}),
			Object.assign(new Error("WebSocket transport disconnected"), {
				code: "WS_DISCONNECTED",
			}),
		];

		for (const [index, failure] of failures.entries()) {
			mockRequestPlatformData.mockRejectedValueOnce(failure);
			await expect(routed.getAgentFile({
				agentKey: "coder-agent",
				path: `/workspace/file-${index}.ts`,
			})).rejects.toBe(failure);
		}

		expect(mockRequestPlatformData).toHaveBeenCalledTimes(failures.length);
		expect(mockGetAgentFile).not.toHaveBeenCalled();
	});

	it("uses WS for Gateway-supported endpoints and HTTP for unsupported ones", async () => {
		mockGetBackendMode.mockReturnValue("gateway");
		mockRequestPlatformData.mockResolvedValue(ok([{ key: "agent-1" }]));
		mockGetChatRawJsonl.mockResolvedValue('{"type":"message"}\n');
		const routed = await import("./routedClient");

		await routed.getAgents();
		await expect(routed.getChatRawJsonl("chat-1")).resolves.toBe(
			'{"type":"message"}\n',
		);

		expect(mockRequestPlatformData).toHaveBeenCalledTimes(1);
		expect(mockRequestPlatformData).toHaveBeenCalledWith("/api/agents", undefined);
		expect(mockGetChatRawJsonl).toHaveBeenCalledWith("chat-1");
	});

	it("routes manual summary compact over Platform WS and Gateway HTTP", async () => {
		const compactResponse = ok({
			accepted: true,
			status: "completed",
			requestId: "compact_request",
			chatId: "chat-1",
			compactId: "compact-1",
			level: "summary",
			summarySource: "model",
			estimatedTokens: 9000,
			currentTokens: 4000,
			compactionUsage: { totalTokens: 320 },
			toolsCleared: 0,
			toolsKept: 0,
			detail: "completed",
		});
		mockRequestPlatformData.mockResolvedValueOnce(compactResponse);
		const routed = await import("./routedClient");

		await expect(routed.compactChat({
			requestId: "compact_request",
			chatId: "chat-1",
			focus: "  保留时间线  ",
		})).resolves.toEqual(compactResponse);

		expect(mockRequestPlatformData).toHaveBeenCalledWith("/api/compact", {
			requestId: "compact_request",
			chatId: "chat-1",
			trigger: "manual",
			level: "summary",
			focus: "保留时间线",
		});
		const params = { chatId: "chat-1", action: "set" as const, modelKey: "m", threshold: "50%" };
		mockRequestPlatformData.mockResolvedValueOnce(ok({ threshold: "50%" }));
		await routed.compactSettings(params);
		expect(mockRequestPlatformData).toHaveBeenCalledWith("/api/compact/settings", params);
		expect(mockCompactChat).not.toHaveBeenCalled();

		mockGetBackendMode.mockReturnValue("gateway");
		mockCompactChat.mockResolvedValueOnce(compactResponse);
		await expect(routed.compactChat({
			requestId: "compact_http_request",
			chatId: "chat-2",
		})).resolves.toEqual(compactResponse);
		expect(mockCompactChat).toHaveBeenCalledWith({
			requestId: "compact_http_request",
			chatId: "chat-2",
		});
	});

	it("never falls back to HTTP after transport or business failures", async () => {
		mockGetAgents.mockResolvedValue(ok([{ key: "http-agent" }]));
		const routed = await import("./routedClient");
		const failures = [
			Object.assign(new Error("WebSocket connection failed"), { code: "WS_CONNECT_FAILED" }),
			Object.assign(new Error("WebSocket transport disconnected"), { code: "WS_DISCONNECTED" }),
			Object.assign(new Error("WebSocket request timeout"), { code: "WS_REQUEST_TIMEOUT" }),
			Object.assign(new Error("Bad request"), { status: 400, code: 400 }),
			Object.assign(new Error("Server error"), { status: 500, code: 500 }),
		];

		for (const failure of failures) {
			mockRequestPlatformData.mockRejectedValueOnce(failure);
			await expect(routed.getAgents()).rejects.toBe(failure);
		}

		expect(mockRequestPlatformData).toHaveBeenCalledTimes(failures.length);
		expect(mockGetAgents).not.toHaveBeenCalled();
	});

	it("keeps management endpoints on HTTP", async () => {
		mockGetAutomations.mockResolvedValue(ok({ items: [] }));
		mockGetAgentOrder.mockResolvedValue(ok({ order: [] }));
		const routed = await import("./routedClient");

		await routed.getAutomations({ limit: 20 });
		await routed.getAgentOrder();

		expect(mockGetAutomations).toHaveBeenCalledWith({ limit: 20 });
		expect(mockGetAgentOrder).toHaveBeenCalledTimes(1);
		expect(mockRequestPlatformData).not.toHaveBeenCalled();
	});
});


describe("chat pinning routes", () => {
  beforeEach(() => { jest.resetModules(); jest.clearAllMocks(); mockGetBackendMode.mockReturnValue("platform"); });
  it("preserves false filters over WS and invalidates both navigation caches on pin", async () => {
    mockRequestPlatformData.mockResolvedValue(ok([]));
    const routed = await import("./routedClient");
    const agents = {  includeChats: 5, chatsPinned: false };
    await routed.getAgents(agents);
    await routed.getChats({ pinned: false, limit: 5 });
    expect(mockRequestPlatformData).toHaveBeenCalledWith("/api/agents", agents);
    expect(mockRequestPlatformData).toHaveBeenCalledWith("/api/chats", { pinned: false, limit: 5 });
    await routed.getAgents(agents);
    await routed.getChats({ pinned: false, limit: 5 });
    expect(mockRequestPlatformData).toHaveBeenCalledTimes(2);
    mockRequestPlatformData.mockResolvedValueOnce(ok({ sortMode: "recent", pinnedOrder: ["a"] }));
    await routed.putChatOrder({ operation: "set_pinned", chatId: "a", pinned: true });
    expect(mockRequestPlatformData).toHaveBeenLastCalledWith("/api/chats/order", { operation: "set_pinned", chatId: "a", pinned: true });
    await routed.getAgents(agents);
    await routed.getChats({ pinned: false, limit: 5 });
    expect(mockRequestPlatformData).toHaveBeenCalledTimes(5);
  });
  it("uses the registered HTTP route for Gateway order operations", async () => {
    mockGetBackendMode.mockReturnValue("gateway");
    mockGetChatOrder.mockResolvedValue(ok({ sortMode: "recent", pinnedOrder: ["a"] }));
    mockPutChatOrder.mockResolvedValue(ok({ sortMode: "recent", pinnedOrder: [] }));
    const routed = await import("./routedClient");
    await routed.getChatOrder();
    await routed.putChatOrder({ operation: "set_pinned", chatId: "a", pinned: false });
    expect(mockGetChatOrder).toHaveBeenCalledTimes(1);
    expect(mockPutChatOrder).toHaveBeenCalledWith({ operation: "set_pinned", chatId: "a", pinned: false });
    expect(mockRequestPlatformData).not.toHaveBeenCalled();
  });
});

it("routes the usage knowledge catalog over Platform WS and Gateway HTTP without fallback", async () => {
 const {getKBaseOptions} = await import("./routedClient");
 const directory = {agentKey: "target", capability: {available: true}, libraries: [{id: "library", name: "Library", collections: [], readable: false, indexing: false, degraded: false}]};
 const response = ok(directory);
 mockGetBackendMode.mockReturnValue("platform"); mockRequestPlatformData.mockResolvedValue(response);
 expect(await getKBaseOptions("target")).toEqual(response);
 expect(mockRequestPlatformData).toHaveBeenLastCalledWith("/api/kbases", {agentKey: "target"});
 mockRequestPlatformData.mockRejectedValue(new Error("WS unavailable"));
 await expect(getKBaseOptions("target")).rejects.toThrow("WS unavailable");
 expect(mockGetKBaseOptionsHttp).not.toHaveBeenCalled();
 mockGetBackendMode.mockReturnValue("gateway"); mockGetKBaseOptionsHttp.mockResolvedValue(response);
 expect(await getKBaseOptions("target")).toEqual(response);
 expect(mockGetKBaseOptionsHttp).toHaveBeenLastCalledWith("target", undefined);
});
