import { connectorImportIdErrorKey, connectorUrlToId, deriveConnectorFromMCPURL, normalizeConnectorImportId, validConnectorImportId, CONNECTOR_ARCHIVE_MAX_BYTES, connectorImportErrorKey, isConnectorImportConflict, validateConnectorArchive, validateConnectorMCPURL } from "./connectorImport";

describe("connector ZIP validation", () => {
  it("accepts ZIP names without requiring browser MIME detection and enforces the backend upload limit", () => {
    expect(validateConnectorArchive({ name: "connector.ZIP", size: CONNECTOR_ARCHIVE_MAX_BYTES })).toBe("");
    expect(validateConnectorArchive({ name: "connector.zip", size: CONNECTOR_ARCHIVE_MAX_BYTES + 1 })).toBe("size");
    expect(validateConnectorArchive({ name: "connector.zip", size: 0 })).toBe("empty");
    expect(validateConnectorArchive({ name: "connector.tar", size: 100 })).toBe("type");
    expect(validateConnectorArchive(null)).toBe("type");
  });
  it("only offers overwrite for the explicit installed-package conflict", () => {
    expect(isConnectorImportConflict({ status: 409, code: "connector_exists" })).toBe(true);
    expect(isConnectorImportConflict({ status: 409, code: "conflict" })).toBe(false);
    expect(isConnectorImportConflict({ status: 403, code: "builtin_connector_readonly" })).toBe(false);
    expect(connectorImportErrorKey({ status: 403, code: "builtin_connector_readonly" })).toBe("connectors.import.error.builtin");
    expect(connectorImportErrorKey({ status: 413 })).toBe("connectors.import.error.serverSize");
  });
});

it.each([
  ["https://example.test/mcp", true], [" http://localhost:8080/mcp ", true],
  ["https://example.test/mcp?key=value", true], ["https://example.test/mcp#", false],
  ["https://user:password@example.test/mcp", false], ["ftp://example.test/mcp", false],
  ["https:example.test/mcp", false], ["not a URL", false],
])("validates MCP URL %s", (url, valid) => expect(validateConnectorMCPURL(url as string)).toBe(valid));

it("derives connector name and ID from MCP path segments first and falls back to site host and port", () => {
  expect(deriveConnectorFromMCPURL("https://qiuer.net/mcp/flowCenter")).toEqual({ name: "flowCenter", id: "flow-center" });
  expect(deriveConnectorFromMCPURL("https://qiuer.net/api/v1/mcp/flowCenter/sse?token=secret")).toEqual({ name: "flowCenter", id: "flow-center" });
  expect(deriveConnectorFromMCPURL("https://qiuer.net/flowCenter/mcp")).toEqual({ name: "flowCenter", id: "flow-center" });
  expect(deriveConnectorFromMCPURL("https://qiuer.net/mcp/org/flowCenter")).toEqual({ name: "flowCenter", id: "flow-center" });
  expect(deriveConnectorFromMCPURL("https://qiuer.net/mcp/%E6%B5%81%E7%A8%8B%E4%B8%AD%E5%BF%83")).toEqual({ name: "流程中心", id: "qiuer-net" });
  expect(deriveConnectorFromMCPURL("https://qiuer.net/mcp/550e8400-e29b-41d4-a716-446655440000")).toEqual({ name: "qiuer.net", id: "qiuer-net" });
  expect(deriveConnectorFromMCPURL("https://www.qiuer.net/mcp")).toEqual({ name: "qiuer.net", id: "qiuer-net" });
  expect(deriveConnectorFromMCPURL("https://example.com/mcp?key=private")).toEqual({ name: "example.com", id: "example-com" });
  expect(deriveConnectorFromMCPURL("http://127.0.0.1:8080/mcp")).toEqual({ name: "local-8080", id: "local-8080" });
  expect(deriveConnectorFromMCPURL("http://localhost:3000/sse")).toEqual({ name: "local-3000", id: "local-3000" });
  expect(deriveConnectorFromMCPURL("http://[::1]:8080/mcp")).toEqual({ name: "local-8080", id: "local-8080" });
  expect(deriveConnectorFromMCPURL("https://example.com:443/mcp")).toEqual({ name: "example.com", id: "example-com" });
  expect(deriveConnectorFromMCPURL("https://example.com:8443/mcp")).toEqual({ name: "example.com:8443", id: "example-com-8443" });
  expect(deriveConnectorFromMCPURL("invalid")).toEqual({ name: "", id: "" });
  expect(connectorUrlToId("https://example.com/mcp?key=private")).toBe("example-com");
  expect(connectorUrlToId("https://qiuer.net/mcp/flowCenter")).toBe("flow-center");
  expect(validConnectorImportId("team-knowledge")).toBe(true);
  expect(validConnectorImportId("../escape")).toBe(false);
  expect(validConnectorImportId("builtin.foo")).toBe(false);
});

it.each([
  ["flowCenter", "flow-center"],
  ["FlowCenter", "flow-center"],
  ["flow center", "flow-center"],
  ["MCPServer", "mcp-server"],
  ["myMCPTool", "my-mcp-tool"],
  ["oauth2Client", "oauth2-client"],
  ["OAuth2Client", "o-auth2-client"],
  ["FLOW_CENTER", "flow_center"],
  ["flow.Center", "flow.center"],
  ["  --Flow Center--  ", "flow-center"],
  ["builtin.FlowCenter", "builtin-flow-center"],
  ["builtin.", "builtin"],
  ["../escape", "escape"],
  ["流程中心", ""],
  ["   ", ""],
  ["Flow" + "A".repeat(70), ("flow-" + "a".repeat(70)).slice(0, 64)],
])("normalizes connector ID %j to %j", (raw, expected) => {
  expect(normalizeConnectorImportId(raw)).toBe(expected);
});

it.each([
  ["", ""],
  ["flow-center", ""],
  ["flowCenter", "connectors.import.mcp.invalidIdCase"],
  ["cA", "connectors.import.mcp.invalidIdCase"],
  ["-flow", "connectors.import.mcp.invalidIdStart"],
  ["builtin.foo", "connectors.import.mcp.invalidIdBuiltin"],
  ["Builtin.foo", "connectors.import.mcp.invalidIdBuiltin"],
  ["a".repeat(65), "connectors.import.mcp.invalidIdLength"],
  ["flow center", "connectors.import.mcp.invalidId"],
  ["流程中心", "connectors.import.mcp.invalidId"],
])("classifies connector ID error for %j as %j", (raw, expected) => {
  expect(connectorImportIdErrorKey(raw)).toBe(expected);
});
