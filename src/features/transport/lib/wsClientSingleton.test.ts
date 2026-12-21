const mockWsClientInstances: Array<{
	disconnect: jest.Mock;
	dispose: jest.Mock;
	updateOptions: jest.Mock;
	options: unknown;
}> = [];

const mockWsClientCtor = jest.fn().mockImplementation((options: unknown) => {
	const instance = {
		disconnect: jest.fn(),
		dispose: jest.fn(),
		updateOptions: jest.fn(),
		options,
	};
	mockWsClientInstances.push(instance);
	return instance;
});

jest.mock("@/features/transport/lib/wsClient", () => ({
	WsClient: mockWsClientCtor,
}));

describe("wsClientSingleton", () => {
	beforeEach(() => {
		jest.resetModules();
		mockWsClientCtor.mockClear();
		mockWsClientInstances.length = 0;
	});

	it("reuses the singleton when re-initialized with the same access token", async () => {
		const singleton = await import("./wsClientSingleton");

		const firstClient = singleton.initWsClient({ accessToken: "token_1" });
		const secondClient = singleton.initWsClient({ accessToken: "token_1" });

		expect(secondClient).toBe(firstClient);
		expect(mockWsClientInstances[0]?.dispose).not.toHaveBeenCalled();
		expect(singleton.getWsClient()).toBe(firstClient);
	});

	it("disposes the old singleton when the access token changes", async () => {
		const singleton = await import("./wsClientSingleton");

		const firstClient = singleton.initWsClient({ accessToken: "token_1" });
		const secondClient = singleton.initWsClient({ accessToken: "token_2" });

		expect(secondClient).not.toBe(firstClient);
		expect(mockWsClientInstances[0]?.dispose).toHaveBeenCalledTimes(1);
		expect(mockWsClientInstances[1]?.dispose).not.toHaveBeenCalled();
		expect(singleton.getWsClient()).toBe(secondClient);
	});

	it("keeps the tracked singleton token in sync when the client refreshes it", async () => {
		const singleton = await import("./wsClientSingleton");
		const onAccessTokenChange = jest.fn();

		const client = singleton.initWsClient({
			accessToken: "token_1",
			onAccessTokenChange,
		});

		const options = mockWsClientInstances[0]?.options as {
			onAccessTokenChange?: (accessToken: string) => void;
		};
		options.onAccessTokenChange?.("token_2");

		expect(onAccessTokenChange).toHaveBeenCalledWith("token_2");
		expect(singleton.initWsClient({ accessToken: "token_2" })).toBe(client);
		expect(mockWsClientInstances[0]?.dispose).not.toHaveBeenCalled();
	});

	it("returns null when updating without a current singleton", async () => {
		const singleton = await import("./wsClientSingleton");

		expect(singleton.updateCurrentWsClientOptions({ accessToken: "token_2" })).toBeNull();
		expect(mockWsClientCtor).not.toHaveBeenCalled();
	});

	it("updates the current singleton options and token without replacing the client", async () => {
		const singleton = await import("./wsClientSingleton");

		const client = singleton.initWsClient({ accessToken: "token_1" });
		const updatedClient = singleton.updateCurrentWsClientOptions({
			accessToken: "token_2",
		});

		expect(updatedClient).toBe(client);
		expect(mockWsClientCtor).toHaveBeenCalledTimes(1);
		expect(mockWsClientInstances[0]?.dispose).not.toHaveBeenCalled();
		expect(mockWsClientInstances[0]?.updateOptions).toHaveBeenCalledWith(
			expect.objectContaining({ accessToken: "token_2" }),
		);
		expect(singleton.getWsClient()).toBe(client);
		expect(singleton.initWsClient({ accessToken: "token_2" })).toBe(client);
	});

	it("disposes and clears the singleton on destroy", async () => {
		const singleton = await import("./wsClientSingleton");

		singleton.initWsClient({ accessToken: "token_1" });
		singleton.destroyWsClient();

		expect(mockWsClientInstances[0]?.dispose).toHaveBeenCalledTimes(1);
		expect(singleton.getWsClient()).toBeNull();
	});

	it("fans out push frames without replacing the primary runtime handler", async () => {
		const singleton = await import("./wsClientSingleton");
		const primary = jest.fn();
		const subscriber = jest.fn();
		const unsubscribe = singleton.subscribeWsPush(subscriber);

		singleton.initWsClient({ accessToken: "token_1", onPush: primary });
		const options = mockWsClientInstances[0]?.options as {
			onPush?: (frame: Record<string, unknown>) => void;
		};
		const frame = {
			frame: "push",
			type: "catalog.updated",
			data: { reason: "connectors", updatedAt: 1786000000000 },
		};
		options.onPush?.(frame);

		expect(primary).toHaveBeenCalledWith(frame);
		expect(subscriber).toHaveBeenCalledWith(frame);

		unsubscribe();
		options.onPush?.(frame);
		expect(primary).toHaveBeenCalledTimes(2);
		expect(subscriber).toHaveBeenCalledTimes(1);
	});
});
