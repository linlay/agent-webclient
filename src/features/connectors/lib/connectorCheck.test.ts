import { ApiError, checkConnectorConnection, getConnectorConnection, getConnectorDefinition } from "@/shared/data";
import type { ConnectorAuthSession, ConnectorDefinitionFile, ConnectorSummary } from "@/shared/data";
import { runConnectorCheck } from "./connectorCheck";

jest.mock("@/shared/data", () => ({
  ApiError: jest.requireActual("@/shared/data/api/http").ApiError,
  checkConnectorConnection: jest.fn(),
  getConnectorConnection: jest.fn(),
  getConnectorDefinition: jest.fn(),
}));

const base: ConnectorSummary = {
  id: "liteploy", name: "Liteploy", version: "1", type: "cli", authMode: "oneid",
  hasCli: true, hasMcp: false, hasBin: true, skills: [],
};
const status = { darwin: "liteploy config test", linux: "liteploy config test", win32: "liteploy.cmd config test" };
function definitions(files: Partial<Record<ConnectorDefinitionFile, object>>) {
  jest.mocked(getConnectorDefinition).mockImplementation(async target => ({
    code: 0, msg: "", data: { ...target, sha256: "sha", content: JSON.stringify(files[target.file]) },
  }));
}
function response(status: ConnectorAuthSession["status"], discovery?: ConnectorAuthSession["discovery"]) {
  return { code: 0, msg: "", data: { connectorId: base.id, sessionId: "", expiresAt: "", status, discovery } };
}
const run = (item: Partial<ConnectorSummary> = {}) => runConnectorCheck({ ...base, ...item }, new AbortController().signal);
beforeEach(() => jest.resetAllMocks());

it("reports CLI preparation required without trying to prepare or accepting a cached status", async () => {
  definitions({ "cli.json": { status } });
  jest.mocked(checkConnectorConnection).mockRejectedValue(new ApiError("ignored", { code: "connector_preparation_required" }));
  expect(await run()).toEqual([{ targets: [{ kind: "cli" }], status: "untested", reason: "prepare" }]);
  expect(getConnectorConnection).not.toHaveBeenCalled();
});

it("reports a OneID status failure and filters the server message", async () => {
  definitions({ "cli.json": { status } });
  jest.mocked(checkConnectorConnection).mockResolvedValue({ ...response("failed"), data: { ...response("failed").data, message: "private diagnostic" } });
  expect(await run()).toEqual([{ targets: [{ kind: "cli" }], status: "failed", reason: "requestFailed" }]);
});

it("does not use versionCheck as a CLI status command", async () => {
  definitions({ "cli.json": { versionCheck: { command: { darwin: "liteploy --version" } } } });
  expect(await run()).toEqual([{ targets: [{ kind: "cli" }], status: "untested", reason: "noStatus" }]);
  expect(checkConnectorConnection).not.toHaveBeenCalled();
});

it.each(["authorized", "configured", "pending_verification"] as const)("uses a single Token check for CLI, HTTP and stdio and preserves its actual outcome (%s)", async verdict => {
  definitions({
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
  definitions({ "mcp.json": { mcpServers: {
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
  definitions({ "mcp.json": { mcpServers: { remote: { type: "streamableHttp" } } } });
  expect(await run({ authMode, hasMcp: true, hasCli: false, mcp: [{ serverKey: "remote", status: "ready", toolCount: 4 }] }))
    .toEqual([{ targets: [{ kind: "mcp", component: "remote", transport: "http" }], status: "untested", reason: "mcpUnsupported" }]);
  expect(checkConnectorConnection).not.toHaveBeenCalled();
});
