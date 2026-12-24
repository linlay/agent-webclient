import { ApiError, checkAdminConnector, checkConnectorConnection, getConnectorConnection, getConnectorDefinition } from "@/shared/data";
import type { AdminConnectorCheck, ConnectorDefinitionFile, ConnectorSummary } from "@/shared/data";
import { readConnectorConnection } from "./connectorChat";
import { jsonRecord, parseConnectorDefinition } from "./connectorDefinition";

type CheckTarget = { kind: AdminConnectorCheck["kind"]; component?: string; transport?: AdminConnectorCheck["transport"] | "unknown" };
type CheckStatus = AdminConnectorCheck["status"];
type CheckReason = "cliPassed" | "mcpPassed" | "tokenPassed" | "requestFailed" | "definitionUnavailable" | "prepare"
  | "oneidSignIn" | "cliSignIn" | "tokenCredentials" | "tokenUnconfirmed" | "noStatus" | "cliUnsupported"
  | "mcpUnsupported" | "disabled" | "tokenGroupBlocked" | "discoveryPassed" | "discoveryFailed"
  | "discoveryUnavailable" | "noCheck" | "mcpHttp" | "mcpStdio" | "nativePassed" | "viewPassed" | "cliLocal"
  | "invalidReport" | "httpNotFound" | "platformSignIn" | "platformDenied" | "oneidRejected" | "oauthScope" | "oauthRefreshFailed" | "failed"
  | (typeof problemReasons)[keyof typeof problemReasons];

export interface ConnectorCheckResult {
  targets: CheckTarget[];
  status: CheckStatus;
  reason: CheckReason;
  stage?: AdminConnectorCheck["stage"];
  count?: number;
  httpStatus?: number;
}

function outcome(targets: CheckTarget[], status: CheckStatus, reason: CheckReason): ConnectorCheckResult {
  return { targets, status, reason };
}

// Only show known diagnostics. Raw messages can contain credentials, command output or addresses.
const problemReasons = {
  prepare: "prepare", cli_failed: "cliFailed", cli_sign_in: "cliSignIn", cli_login_required: "cliLoginRequired",
  credentials_required: "credentialsRequired", credentials_rejected: "credentialsRejected", token_unconfirmed: "tokenUnconfirmed",
  native_missing: "nativeMissing", invalid_view: "invalidView", invalid_package: "invalidPackage",
  view_credentials: "viewCredentials", token_component_disabled: "tokenDisabled",
  blocked: "blocked", busy: "busy", connector_busy: "busy", timeout: "timeout", canceled: "canceled",
  component_not_found: "invalidComponent", invalid_component: "invalidComponent", unsupported_component: "mcpUnsupported",
  component_disabled: "disabled", setup_required: "setupRequired", sso_unavailable: "ssoUnavailable",
  configuration_required: "configurationRequired", disconnected: "disconnected", connection_state_unavailable: "stateUnavailable",
  authorization_required: "authorizationRequired", permission_denied: "permissionDenied", authentication_mismatch: "authMismatch",
  http_error: "httpError", network_error: "networkError", dns_error: "dnsError", tls_error: "tlsError",
  unsupported_protocol: "unsupportedProtocol", stdio_start_failed: "stdioStartFailed", mcp_check_failed: "mcpFailed",
  discovery_passed: "discoveryPassed", discovery_failed: "discoveryFailed", discovery_request_failed: "networkError",
  resource_metadata_not_found: "resourceMetadata", invalid_resource_metadata: "resourceMetadata",
  invalid_metadata_url: "oauthHttps", insecure_authorization_server: "oauthHttps",
  authorization_server_missing: "oauthMetadata", authorization_server_metadata_not_found: "oauthMetadata",
  issuer_not_advertised: "oauthIssuer", client_registration_unavailable: "oauthClient",
  pkce_s256_unsupported: "oauthPkce", invalid_configuration: "oauthConfiguration", invalid_tools_list: "invalidToolsList",
} as const;

function problemReason(code: string, httpStatus?: number, authMode?: ConnectorSummary["authMode"]): CheckReason {
  if (code === "oauth_refresh_failed") return "oauthRefreshFailed";
  if (authMode === "oneid" && (httpStatus === 401 || code === "cli_sign_in" || code === "credentials_rejected")) return "oneidRejected";
  if (httpStatus === 401 && code !== "authentication_mismatch") return "credentialsRejected";
  if (httpStatus === 403) return code === "authorization_required" ? "oauthScope" : "permissionDenied";
  if (httpStatus === 404) return "httpNotFound";
  return Object.prototype.hasOwnProperty.call(problemReasons, code) ? problemReasons[code as keyof typeof problemReasons] : "failed";
}

function packageFailure(reason: CheckReason): ConnectorCheckResult {
  return outcome([{ kind: "package" }], "failed", reason);
}

// The catalog lists mounted instances, not individual components. Only the saved report can name them.
function matchesCapabilities(item: ConnectorSummary, checks: AdminConnectorCheck[]): boolean {
  const kinds = new Set<AdminConnectorCheck["kind"]>();
  const components = new Set<string>();
  for (const check of checks) {
    if (!check) return false;
    const { kind, component, transport } = check;
    if (kind === "mcp") {
      if (typeof component !== "string" || !component.trim() || components.has(component)) return false;
      components.add(component);
    } else if (component !== undefined || transport !== undefined || kinds.has(kind)) return false;
    kinds.add(kind);
  }
  return kinds.has("mcp") === item.hasMcp && kinds.has("cli") === item.hasCli &&
    kinds.has("native") === !!item.hasNative && kinds.has("view") === !!item.hasView;
}

function readCheck(check: AdminConnectorCheck, authMode: ConnectorSummary["authMode"]): ConnectorCheckResult {
  const { kind, component, transport, status, code, count, stage, httpStatus } = check;
  if (!["cli", "mcp", "native", "view", "package"].includes(kind) || !["passed", "failed", "untested"].includes(status)
    || typeof code !== "string" || !code
    || (kind === "mcp" && transport !== "http" && transport !== "stdio")
    || (kind === "package" && status !== "failed")
    || (stage !== undefined && !["connection", "authorization", "initialize", "tools/list"].includes(stage))
    || (httpStatus !== undefined && (!Number.isInteger(httpStatus) || httpStatus < 100 || httpStatus > 599))
    || (count !== undefined && (!Number.isSafeInteger(count) || count < 0))) return packageFailure("invalidReport");
  const targets = [kind === "mcp" ? { kind, component, transport } : { kind }];
  if (status !== "passed") return { targets, status, reason: problemReason(code, httpStatus, authMode), stage, httpStatus };
  if (httpStatus !== undefined && (httpStatus < 200 || httpStatus >= 300)) return packageFailure("invalidReport");
  if (kind === "cli" && (code === "cli_passed" || code === "cli_local")) {
    return outcome(targets, status, code === "cli_local" ? "cliLocal" : "cliPassed");
  }
  if (count === undefined || code !== `${kind}_passed` || kind === "package" || kind === "cli") return packageFailure("invalidReport");
  const reason = kind === "native" ? "nativePassed" : kind === "view" ? "viewPassed" : transport === "stdio" ? "mcpStdio" : "mcpHttp";
  return { targets, status, reason, count };
}

export async function runConnectorCheck(item: ConnectorSummary, signal: AbortSignal): Promise<ConnectorCheckResult[]> {
  try {
    const { data } = await checkAdminConnector(item.id, signal);
    if (data?.connectorId !== item.id || data.authMode !== item.authMode || !Array.isArray(data.checks) || !data.checks.length
      || !matchesCapabilities(item, data.checks)) {
      return [packageFailure("invalidReport")];
    }
    const results = data.checks.map(check => readCheck(check, data.authMode));
    return results.some(result => result.reason === "invalidReport") ? [packageFailure("invalidReport")] : results;
  } catch (error) {
    if (signal.aborted) return [];
    if (!(error instanceof ApiError)) return [packageFailure("failed")];
    // An older platform returns a plain HTTP 404/405. Structured errors may carry a nested upstream status.
    if (!error.platformError && error.code === null && (error.status === 404 || error.status === 405)) {
      return runLegacyConnectorCheck(item, signal);
    }
    if (error.status === 401 || error.status === 403) return [packageFailure(error.status === 401 ? "platformSignIn" : "platformDenied")];
    return [packageFailure(problemReason(String(error.platformError?.code || error.code)))];
  }
}

async function runLegacyConnectorCheck(item: ConnectorSummary, signal: AbortSignal): Promise<ConnectorCheckResult[]> {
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
