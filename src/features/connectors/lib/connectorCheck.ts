import { ApiError, checkConnectorConnection, getConnectorConnection, getConnectorDefinition } from "@/shared/data";
import type { ConnectorDefinitionFile, ConnectorSummary } from "@/shared/data";
import { readConnectorConnection } from "./connectorChat";
import { jsonRecord, parseConnectorDefinition } from "./connectorDefinition";

type CheckTarget = { kind: "cli" | "mcp" | "view" | "native" | "package"; component?: string; transport?: "http" | "stdio" | "unknown" };
type CheckStatus = "passed" | "failed" | "untested";
type CheckReason = "cliPassed" | "mcpPassed" | "tokenPassed" | "requestFailed" | "definitionUnavailable" | "prepare"
  | "oneidSignIn" | "cliSignIn" | "tokenCredentials" | "tokenUnconfirmed" | "noStatus" | "cliUnsupported"
  | "mcpUnsupported" | "disabled" | "tokenGroupBlocked" | "discoveryPassed" | "discoveryFailed"
  | "discoveryUnavailable" | "noCheck";

export interface ConnectorCheckResult {
  targets: CheckTarget[];
  status: CheckStatus;
  reason: CheckReason;
}

function outcome(targets: CheckTarget[], status: CheckStatus, reason: CheckReason): ConnectorCheckResult {
  return { targets, status, reason };
}

export async function runConnectorCheck(item: ConnectorSummary, signal: AbortSignal): Promise<ConnectorCheckResult[]> {
  const id = item.id;
  const results: ConnectorCheckResult[] = [];
  const cli: CheckTarget = { kind: "cli" };
  const mcp: CheckTarget = { kind: "mcp" };
  const read = async (file: ConnectorDefinitionFile) => {
    const { data } = await getConnectorDefinition({ id, file }, signal);
    if (data?.id !== id || data.file !== file) throw new Error("Unexpected connector definition");
    return parseConnectorDefinition(data.content);
  };
  const cliUsesCheck = item.hasCli && ["oneid", "self", "token"].includes(item.authMode);
  const [cliDefinition, mcpDefinition] = await Promise.all([
    cliUsesCheck ? read("cli.json").catch(() => null) : null,
    item.hasMcp ? read("mcp.json").catch(() => null) : null,
  ]);

  if (signal.aborted) return [];
  const hasStatus = Object.values(jsonRecord(cliDefinition?.status)).some(value => typeof value === "string" && value.trim());
  const checksCLI = cliUsesCheck && hasStatus && (item.authMode !== "self" || cliDefinition?.auth != null);
  if (item.hasCli && !checksCLI) {
    results.push(!cliUsesCheck || cliDefinition
      ? outcome([cli], "untested", cliUsesCheck && !hasStatus ? "noStatus" : "cliUnsupported")
      : outcome([cli], "untested", "definitionUnavailable"));
  }

  const components = Object.entries(jsonRecord(mcpDefinition?.mcpServers)).map(([component, definition]) => {
    const server = jsonRecord(definition);
    const platform = jsonRecord(server.platform);
    const transport = server.type === "streamableHttp" || server.type === "http" ? "http" : server.type === "stdio" ? "stdio" : "unknown";
    const target: CheckTarget = { kind: "mcp", component, transport };
    return { target, disabled: typeof server.disabled === "boolean" ? server.disabled : platform.enabled === false };
  });
  if (item.hasMcp && !components.length) results.push(outcome([mcp], "untested", "definitionUnavailable"));

  const check = async (targets: CheckTarget[], component?: string): Promise<ConnectorCheckResult> => {
    try {
      // Token and managed self checks can collapse a missing installation into a generic failure.
      if (targets.includes(cli) && item.authMode !== "oneid" && !item.builtin) {
        const response = await getConnectorConnection(id, signal);
        const connection = readConnectorConnection(response.data, id);
        if (connection.authentication.status === "setup_required") return outcome(targets, "untested", "prepare");
      }
      if (signal.aborted) return outcome(targets, "failed", "requestFailed");
      const { data } = await checkConnectorConnection(id, signal, component);
      if (data?.connectorId !== id) return outcome(targets, "failed", "requestFailed");

      if (component) {
        if (data.discovery && (!data.discovery.componentId || data.discovery.componentId === component)) {
          return data.discovery.status === "passed"
            ? outcome(targets, "untested", "discoveryPassed")
            : outcome(targets, "failed", "discoveryFailed");
        }
        return outcome(targets, "untested", "discoveryUnavailable");
      }
      if (data.status === "authorized") {
        const hasMcp = targets.some(target => target.kind === "mcp");
        return outcome(targets, "passed", hasMcp ? targets.includes(cli) ? "tokenPassed" : "mcpPassed" : "cliPassed");
      }
      if (data.status === "pending_verification" || data.status === "configured") return outcome(targets, "untested", "tokenUnconfirmed");
      if (data.status === "unauthorized") {
        return outcome(targets, item.authMode === "token" ? "untested" : "failed",
          item.authMode === "oneid" ? "oneidSignIn" : item.authMode === "self" ? "cliSignIn" : "tokenCredentials");
      }
      return outcome(targets, "failed", "requestFailed");
    } catch (error) {
      const code = error instanceof ApiError ? error.platformError?.code || error.code : undefined;
      if (code === "connector_preparation_required") return outcome(targets, "untested", "prepare");
      if (code === "connector_auth_required" && item.authMode === "token") return outcome(targets, "failed", "tokenCredentials");
      return outcome(targets, "failed", "requestFailed");
    }
  };

  if (item.authMode === "token") {
    // Platform validates the Token once for the entire package, stopping at the first failure.
    const candidates = components.filter(({ target, disabled }) => !disabled && target.transport !== "unknown");
    const targets = [...(checksCLI ? [cli] : []), ...candidates.map(({ target }) => target)];
    for (const { target, disabled } of components) {
      if (disabled || target.transport === "unknown") results.push(outcome([target], "untested", disabled ? "disabled" : "mcpUnsupported"));
    }
    const completeScope = (!item.hasCli || cliDefinition !== null) && (!item.hasMcp || components.length > 0 && candidates.length === components.length);
    if (targets.length) results.push(completeScope ? await check(targets) : outcome(targets, "untested", "tokenGroupBlocked"));
  } else {
    if (checksCLI) results.push(await check([cli]));
    results.push(...await Promise.all(components.map(({ target, disabled }) => {
      if (disabled) return outcome([target], "untested", "disabled");
      if (item.authMode === "mcp" && target.transport === "http") return check([target], target.component);
      return outcome([target], "untested", "mcpUnsupported");
    })));
  }
  if (item.hasView) results.push(outcome([{ kind: "view" }], "untested", "noCheck"));
  if (item.hasNative) results.push(outcome([{ kind: "native" }], "untested", "noCheck"));
  return results.length ? results : [outcome([{ kind: "package" }], "untested", "noCheck")];
}
