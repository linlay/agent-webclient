import { ApiError, checkAdminConnector, checkConnectorConnection, getConnectorConnection, getConnectorDefinition } from "@/shared/data";
import type { ConnectorAuthSession, ConnectorDefinitionFile, ConnectorSummary } from "@/shared/data";
import { createPlatformApiError } from "@/shared/data/api/http";
import { runConnectorCheck } from "./connectorCheck";

jest.mock("@/shared/data", () => ({
  ApiError: jest.requireActual("@/shared/data/api/http").ApiError,
  checkAdminConnector: jest.fn(),
  checkConnectorConnection: jest.fn(),
  getConnectorConnection: jest.fn(),
  getConnectorDefinition: jest.fn(),
}));

const base: ConnectorSummary = {
  id: "liteploy", name: "Liteploy", version: "1", type: "cli", authMode: "oneid",
  hasCli: true, hasMcp: false, hasBin: true, skills: [],
};
const status = { darwin: "liteploy config test", linux: "liteploy config test", win32: "liteploy.cmd config test" };
function legacyDefinitions(files: Partial<Record<ConnectorDefinitionFile, object>>) {
  jest.mocked(checkAdminConnector).mockRejectedValue(new ApiError("not found", { status: 404 }));
  jest.mocked(getConnectorDefinition).mockImplementation(async target => ({
    code: 0, msg: "", data: { ...target, sha256: "sha", content: JSON.stringify(files[target.file]) },
  }));
}
function response(status: ConnectorAuthSession["status"], discovery?: ConnectorAuthSession["discovery"]) {
  return { code: 0, msg: "", data: { connectorId: base.id, sessionId: "", status, discovery } };
}
const run = (item: Partial<ConnectorSummary> = {}) => runConnectorCheck({ ...base, ...item }, new AbortController().signal);
beforeEach(() => jest.resetAllMocks());

const remote = { kind: "mcp", component: "main", transport: "http" } as const;
const success = { ...remote, status: "passed", code: "mcp_passed", count: 0 } as const;
const report = { connectorId: base.id, authMode: base.authMode, checks: [success] };
const cliLocal = { kind: "cli", status: "passed", code: "cli_local" } as const;

it.each(["oneid", "none", "self", "mcp", "token"] as const)("uses the new report even for a cached ready server (%s)", async authMode => {
  jest.mocked(checkAdminConnector).mockResolvedValue({ code: 0, msg: "", data: { ...report, authMode, checks: [
    success,
    { ...remote, component: "off", status: "untested", code: "component_disabled" },
    { ...remote, component: "rejected", status: "failed", stage: "tools/list", code: "permission_denied", httpStatus: 403 },
  ] } });
  const results = await run({ authMode, hasMcp: true, hasCli: false, mcp: [{ serverKey: "main", status: "ready", toolCount: 4 }] });
  expect(results).toEqual([
    expect.objectContaining({ targets: [remote], status: "passed", count: 0 }),
    expect.objectContaining({ status: "untested", reason: "disabled" }),
    expect.objectContaining({ status: "failed", stage: "tools/list", httpStatus: 403 }),
  ]);
  expect(checkAdminConnector).toHaveBeenCalledTimes(1);
  expect(checkAdminConnector).toHaveBeenCalledWith(base.id, expect.any(AbortSignal));
  expect(getConnectorDefinition).not.toHaveBeenCalled();
  expect(checkConnectorConnection).not.toHaveBeenCalled();
});

it.each([
  { connectorId: "other" }, { authMode: "token" }, { checks: [] }, { checks: [{ ...success, count: -1 }] },
  { checks: [{ ...success, code: "discovery_passed" }] }, { checks: [{ ...success, status: "authorized" }] },
  { checks: [{ ...success, kind: "view" }] }, { checks: [{ ...success, stage: "private diagnostic" }] }, { checks: [{ ...success, httpStatus: 403 }] },
])("rejects a mismatched or incomplete live report (%j)", async overrides => {
  jest.mocked(checkAdminConnector).mockResolvedValue({ code: 0, msg: "", data: { ...report, ...overrides } as typeof report });
  expect(await run({ hasMcp: true, hasCli: false })).toMatchObject([{ status: "failed", reason: "invalidReport" }]);
  expect(checkConnectorConnection).not.toHaveBeenCalled();
});

it.each([401, 403, 500, null])("never replays an unsuccessful request against the legacy API (%s)", async status => {
  jest.mocked(checkAdminConnector).mockRejectedValue(new ApiError("private diagnostic", { status }));
  const results = await run({ authMode: "token" });
  expect(results).toMatchObject([{ status: "failed" }]);
  expect(JSON.stringify(results)).not.toContain("private");
  expect(getConnectorDefinition).not.toHaveBeenCalled();
  expect(checkConnectorConnection).not.toHaveBeenCalled();
});

it.each([404, 405])("never replays a structured business error reporting status %s", async status => {
  const error = createPlatformApiError({ code: 500, data: { error: { status, code: "invalid_package" } } }, { status: 500 });
  expect(error.status).toBe(status);
  jest.mocked(checkAdminConnector).mockRejectedValue(error);
  expect(await run()).toMatchObject([{ status: "failed", reason: "invalidPackage" }]);
  expect(getConnectorDefinition).not.toHaveBeenCalled();
  expect(checkConnectorConnection).not.toHaveBeenCalled();
});

it.each([
  [{ hasMcp: true }, [cliLocal]], [{ hasNative: true }, [cliLocal]], [{ hasView: true }, [cliLocal]],
  [{ hasMcp: true }, [success]], [{}, [cliLocal, success]], [{}, [cliLocal, cliLocal]],
  [{ hasMcp: true, hasCli: false }, [success, { ...success, transport: "stdio" }]],
  [{}, [{ ...cliLocal, component: "hidden" }]], [{}, [{ ...cliLocal, transport: "http" }]],
] as const)("rejects missing, unexpected or duplicate component reports (%j, %j)", async (item, checks) => {
  jest.mocked(checkAdminConnector).mockResolvedValue({ code: 0, msg: "", data: { ...report, checks: [...checks] } });
  expect(await run(item)).toMatchObject([{ status: "failed", reason: "invalidReport" }]);
});

it("keeps a Token commit failure alongside a single MCP check shared by multiple mounts", async () => {
  const authMode = "token";
  jest.mocked(checkAdminConnector).mockResolvedValue({ code: 0, msg: "", data: { ...report, authMode, checks: [
    { kind: "package", status: "failed", code: "token_unconfirmed" }, success,
  ] } });
  const mcp = ["one", "two"].map(agentKey => ({ serverKey: agentKey, agentKey, status: "ready" as const, toolCount: 2 }));
  expect(await run({ authMode, hasMcp: true, hasCli: false, mcp })).toMatchObject([
    { status: "failed", reason: "tokenUnconfirmed" }, { status: "passed", reason: "mcpHttp", count: 0 },
  ]);
});

it("explains incomplete Token validation and missing local VIEW credentials", async () => {
  jest.mocked(checkAdminConnector).mockResolvedValue({ code: 0, msg: "", data: { ...report, authMode: "token", checks: [
    { kind: "view", status: "failed", code: "view_credentials" },
    { ...remote, status: "untested", code: "token_component_disabled" },
    { ...success, component: "enabled" },
  ] } });
  const results = await run({ authMode: "token", hasCli: false, hasMcp: true, hasView: true });
  expect(results.map(({ reason }) => reason)).toEqual(["viewCredentials", "tokenDisabled", "mcpHttp"]);
});

it("distinguishes rejected OneID credentials from an expired platform session", async () => {
  const item = { hasMcp: true };
  jest.mocked(checkAdminConnector).mockResolvedValueOnce({ code: 0, msg: "", data: { ...report, checks: [
    { kind: "cli", status: "failed", code: "cli_sign_in" },
    { ...remote, status: "failed", code: "authorization_required", httpStatus: 401 },
  ] } }).mockRejectedValueOnce(new ApiError("expired", { status: 401 }));
  expect(await run(item)).toMatchObject([{ reason: "oneidRejected" }, { reason: "oneidRejected", httpStatus: 401 }]);
  expect(await run(item)).toMatchObject([{ reason: "platformSignIn" }]);
});

it("distinguishes local validation, a live stdio check and authorization discovery", async () => {
  jest.mocked(checkAdminConnector).mockResolvedValue({ code: 0, msg: "", data: { ...report, checks: [
    { kind: "cli", status: "passed", code: "cli_local" },
    { kind: "view", status: "passed", code: "view_passed", count: 1 },
    { kind: "native", status: "passed", code: "native_passed", count: 2 },
    { ...success, component: "local", transport: "stdio", count: 3 },
    { ...remote, status: "untested", code: "discovery_passed", stage: "authorization" },
  ] } });
  const results = await run({ hasMcp: true, hasNative: true, hasView: true });
  expect(results.map(({ status, reason, count }) => [status, reason, count])).toEqual([
    ["passed", "cliLocal", undefined], ["passed", "viewPassed", 1], ["passed", "nativePassed", 2],
    ["passed", "mcpStdio", 3], ["untested", "discoveryPassed", undefined],
  ]);
});

it.each([
  ["authorization_required", 401, "credentialsRejected"], ["authentication_mismatch", 401, "authMismatch"],
  ["authorization_required", 403, "oauthScope"], ["permission_denied", 403, "permissionDenied"],
  ["http_error", 404, "httpNotFound"], ["http_error", 502, "httpError"], ["sso_unavailable", undefined, "ssoUnavailable"],
  ["dns_error", undefined, "dnsError"], ["tls_error", undefined, "tlsError"], ["timeout", undefined, "timeout"],
  ["oauth_refresh_failed", undefined, "oauthRefreshFailed"], ["invalid_configuration", undefined, "oauthConfiguration"],
  ["invalid_tools_list", undefined, "invalidToolsList"], ["oauth_refresh_failed", 401, "oauthRefreshFailed"],
  ["private diagnostic", undefined, "failed"], ["constructor", undefined, "failed"],
] as const)("only maps known failure details (%s, HTTP %s)", async (code, httpStatus, reason) => {
  const check = { ...remote, status: "failed", stage: "initialize", code, httpStatus, message: "private server response" } as const;
  jest.mocked(checkAdminConnector).mockResolvedValue({ code: 0, msg: "", data: { ...report, authMode: "mcp", checks: [check] } });
  const results = await run({ authMode: "mcp", hasMcp: true, hasCli: false });
  expect(results).toEqual([{ targets: [remote], status: "failed", stage: "initialize", reason, httpStatus }]);
  expect(JSON.stringify(results)).not.toContain("private");
  expect(checkConnectorConnection).not.toHaveBeenCalled();
});

it("reports CLI preparation required without trying to prepare or accepting a cached status", async () => {
  legacyDefinitions({ "cli.json": { status } });
  jest.mocked(checkConnectorConnection).mockRejectedValue(new ApiError("ignored", { code: "connector_preparation_required" }));
  expect(await run()).toEqual([{ targets: [{ kind: "cli" }], status: "untested", reason: "prepare" }]);
  expect(getConnectorConnection).not.toHaveBeenCalled();
});

it("reports a OneID status failure and filters the server message", async () => {
  legacyDefinitions({ "cli.json": { status } });
  jest.mocked(checkConnectorConnection).mockResolvedValue({ ...response("failed"), data: { ...response("failed").data, message: "private diagnostic" } });
  expect(await run()).toEqual([{ targets: [{ kind: "cli" }], status: "failed", reason: "requestFailed" }]);
});

it("does not use versionCheck as a CLI status command", async () => {
  legacyDefinitions({ "cli.json": { versionCheck: { command: { darwin: "liteploy --version" } } } });
  expect(await run()).toEqual([{ targets: [{ kind: "cli" }], status: "untested", reason: "noStatus" }]);
  expect(checkConnectorConnection).not.toHaveBeenCalled();
});

it.each(["authorized", "configured", "pending_verification"] as const)("uses a single Token check for CLI, HTTP and stdio and preserves its actual outcome (%s)", async verdict => {
  legacyDefinitions({
    "cli.json": { status },
    "mcp.json": { mcpServers: { remote: { type: "streamableHttp" }, local: { type: "stdio" } } },
  });
  jest.mocked(checkConnectorConnection).mockResolvedValue(response(verdict));
  expect(await run({ authMode: "token", hasMcp: true, builtin: true, hasView: true })).toEqual([
    { targets: [{ kind: "cli" }, { kind: "mcp", component: "remote", transport: "http" }, { kind: "mcp", component: "local", transport: "stdio" }],
      ...(verdict === "authorized" ? { status: "passed", reason: "tokenPassed" } : { status: "untested", reason: "tokenUnconfirmed" }) },
    { targets: [{ kind: "view" }], status: "untested", reason: "noCheck" },
  ]);
  expect(checkConnectorConnection).toHaveBeenCalledTimes(1);
  expect(checkConnectorConnection).toHaveBeenCalledWith(base.id, expect.any(AbortSignal), undefined);
});

it("reports the scope of OAuth discovery, cached authorization, stdio and disabled components independently", async () => {
  legacyDefinitions({ "mcp.json": { mcpServers: {
    remote: { type: "streamableHttp" }, cached: { type: "http" }, rejected: { type: "streamableHttp" },
    local: { type: "stdio" }, off: { type: "streamableHttp", platform: { enabled: false } },
  } } });
  jest.mocked(checkConnectorConnection).mockImplementation(async (_id, _signal, component) => {
    if (component === "cached") return response("authorized");
    return response("unauthorized", { componentId: component, status: component === "remote" ? "passed" : "failed" });
  });
  const results = await run({ authMode: "mcp", hasMcp: true, hasCli: false });
  expect(results.map(({ status, reason }) => [status, reason])).toEqual([
    ["untested", "discoveryPassed"], ["untested", "discoveryUnavailable"], ["failed", "discoveryFailed"],
    ["untested", "mcpUnsupported"], ["untested", "disabled"],
  ]);
  expect(jest.mocked(checkConnectorConnection).mock.calls.map(([, , component]) => component)).toEqual(["remote", "cached", "rejected"]);
});

it.each(["none", "oneid", "self"] as const)("does not treat MCP auth or mounted metadata as a live result (%s)", async authMode => {
  legacyDefinitions({ "mcp.json": { mcpServers: { remote: { type: "streamableHttp" } } } });
  expect(await run({ authMode, hasMcp: true, hasCli: false, mcp: [{ serverKey: "remote", status: "ready", toolCount: 4 }] }))
    .toEqual([{ targets: [{ kind: "mcp", component: "remote", transport: "http" }], status: "untested", reason: "mcpUnsupported" }]);
  expect(checkConnectorConnection).not.toHaveBeenCalled();
});
