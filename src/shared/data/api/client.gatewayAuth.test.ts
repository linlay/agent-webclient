import { ApiError, setAccessToken } from "@/shared/data/api/http";
import { downloadResource } from "@/shared/data/api/resources";
import { uploadFile } from "@/shared/data/api/requests/uploads";
import {
	resetAuthCoordinatorForTests,
	setAuthCoordinatorNavigationForTests,
} from "@/shared/data/auth/authCoordinator";
import {
	initializeGatewaySession,
	resetGatewaySessionForTests,
} from "@/shared/data/auth/gatewaySession";

const runtime = globalThis as typeof globalThis & {
	__AGENT_WEBCLIENT_RUNTIME_CONFIG__?: Record<string, unknown>;
};

function jsonResponse(data: unknown, status = 200): Response {
	return new Response(JSON.stringify(data), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

describe("API client backend authentication modes", () => {
	const originalFetch = global.fetch;

	beforeEach(() => {
		resetAuthCoordinatorForTests();
		resetGatewaySessionForTests();
		setAccessToken("");
	});

	afterEach(() => {
		global.fetch = originalFetch;
		delete runtime.__AGENT_WEBCLIENT_RUNTIME_CONFIG__;
		resetAuthCoordinatorForTests();
		resetGatewaySessionForTests();
		setAccessToken("");
	});

	it("uses cookies and CSRF without Authorization for gateway uploads", async () => {
		runtime.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { BACKEND_MODE: "gateway" };
		const fetchMock = jest
			.fn()
			.mockResolvedValueOnce(
				jsonResponse({
					code: 0,
					data: {
						authenticated: true,
						user: { subject: "account-1", name: "User" },
						tenant: { displayName: "Gateway" },
						csrfToken: "csrf-upload",
						auth: { mode: "sso", loginUrl: "/auth/example/start" },
						features: { upload: true },
					},
				}),
			)
			.mockResolvedValueOnce(
				jsonResponse({
					code: 0,
					msg: "success",
					data: {
						chatId: "chat-1",
						upload: {
							id: "r01",
							type: "file",
							name: "hello.txt",
							url: "@chat/references/b7d41932fa08/hello.txt",
						},
					},
				}),
			);
		global.fetch = fetchMock as typeof fetch;
		await initializeGatewaySession();

		await uploadFile({
			file: new Blob(["hello"], { type: "text/plain" }),
			filename: "hello.txt",
			chatId: "chat-1",
		});

		const [, options] = fetchMock.mock.calls[1] as [string, RequestInit];
		expect(options.credentials).toBe("same-origin");
		expect(options.headers).toEqual(
			expect.objectContaining({ "X-CSRF-Token": "csrf-upload" }),
		);
		expect(options.headers).not.toHaveProperty("Authorization");
		expect(options.body).toBeInstanceOf(FormData);
	});

	it("keeps platform download token 401 as an error without navigation", async () => {
		runtime.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { BACKEND_MODE: "platform" };
		const navigate = jest.fn();
		setAuthCoordinatorNavigationForTests(navigate);
		setAccessToken("platform-token");
		const fetchMock = jest.fn().mockResolvedValue(
			jsonResponse({ error: "unauthorized" }, 401),
		);
		global.fetch = fetchMock as typeof fetch;

		await expect(
			downloadResource("@chat/a.txt", { chatId: "chat" }),
		).rejects.toBeInstanceOf(
			ApiError,
		);
		const [, options] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(options.headers).toEqual(
			expect.objectContaining({ Authorization: "Bearer platform-token" }),
		);
		expect(navigate).not.toHaveBeenCalled();
	});
});
