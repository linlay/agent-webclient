import {
	getGatewaySession,
	initializeGatewaySession,
	parseGatewaySession,
	resetGatewaySessionForTests,
} from "@/shared/data/auth/gatewaySession";

const runtime = globalThis as typeof globalThis & {
	__AGENT_WEBCLIENT_RUNTIME_CONFIG__?: Record<string, unknown>;
};

describe("gatewaySession", () => {
	const originalFetch = global.fetch;

	beforeEach(() => {
		runtime.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { BACKEND_MODE: "gateway" };
		resetGatewaySessionForTests();
	});

	afterEach(() => {
		global.fetch = originalFetch;
		delete runtime.__AGENT_WEBCLIENT_RUNTIME_CONFIG__;
	});

	it("defaults to the public login endpoint if the session omits the URL or sends whitespace", () => {
		expect(parseGatewaySession({}).auth.loginUrl).toBe("/auth/login");
		expect(parseGatewaySession({ auth: { loginUrl: "  " } }).auth.loginUrl).toBe("/auth/login");
	});

	it("parses Bot Gateway SSO and display-only tenant data", () => {
		const session = parseGatewaySession({
			code: 0,
			data: {
				authenticated: false,
				tenant: {
					tenantId: "must-not-be-consumed",
					displayName: "Example",
					logoUrl: "/logo.svg",
				},
				csrfToken: "csrf-1",
				auth: {
					mode: "sso",
					loginUrl: "/auth/example/start",
					logoutUrl: "/api/gateway/logout",
				},
				features: { officialWebSession: true, ignored: "yes" },
			},
		});

		expect(session).toEqual({
			authenticated: false,
			user: null,
			tenant: { displayName: "Example", logoUrl: "/logo.svg" },
			csrfToken: "csrf-1",
			auth: {
				loginUrl: "/auth/example/start",
				logoutUrl: "/api/gateway/logout",
			},
			features: { officialWebSession: true },
		});
		expect(session.tenant).not.toHaveProperty("tenantId");
	});

	it("single-flights anonymous bootstrap and sends same-origin credentials", async () => {
		const fetchMock = jest.fn().mockResolvedValue(
			new Response(
				JSON.stringify({
					code: 0,
					msg: "success",
					data: {
						authenticated: false,
						user: null,
						tenant: { displayName: "Public" },
						csrfToken: "csrf-anon",
						auth: { mode: "sso", loginUrl: "/auth/example/start" },
						features: {},
					},
				}),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			),
		);
		global.fetch = fetchMock as typeof fetch;

		const [first, second] = await Promise.all([
			initializeGatewaySession(),
			initializeGatewaySession(),
		]);

		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(fetchMock).toHaveBeenCalledWith(
			"/api/gateway/session",
			expect.objectContaining({ credentials: "same-origin" }),
		);
		expect(first?.authenticated).toBe(false);
		expect(second).toBe(first);
		expect(getGatewaySession()?.csrfToken).toBe("csrf-anon");
	});
});
