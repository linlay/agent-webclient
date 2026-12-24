import { ApiError, checkAdminConnector } from "@/shared/data";
import type { AdminConnectorCheck, ConnectorSummary } from "@/shared/data";

type CheckReason = "cliPassed" | "mcpHttp" | "mcpStdio" | "nativePassed" | "viewPassed" | "cliLocal"
  | "invalidReport" | "httpNotFound" | "platformSignIn" | "platformDenied" | "oneidRejected" | "oauthScope" | "oauthRefreshFailed" | "failed"
  | (typeof problemReasons)[keyof typeof problemReasons];

export interface ConnectorCheckResult {
  target: Pick<AdminConnectorCheck, "kind" | "component" | "transport">;
  status: AdminConnectorCheck["status"] | "local";
  reason: CheckReason;
  stage?: AdminConnectorCheck["stage"];
  count?: number;
  httpStatus?: number;
}

// Only show known diagnostics. Raw messages can contain credentials, command output or addresses.
const problemReasons = {
  prepare: "prepare", cli_failed: "cliFailed", cli_sign_in: "cliSignIn", cli_login_required: "cliLoginRequired",
  credentials_required: "credentialsRequired", credentials_rejected: "credentialsRejected", token_unconfirmed: "tokenUnconfirmed",
  native_missing: "nativeMissing", invalid_view: "invalidView", invalid_package: "invalidPackage",
  view_credentials: "viewCredentials", token_component_disabled: "tokenDisabled",
  blocked: "blocked", busy: "busy", connector_busy: "busy", timeout: "timeout", canceled: "canceled",
  component_not_found: "invalidComponent", invalid_component: "invalidComponent",
  component_disabled: "disabled", setup_required: "setupRequired", sso_unavailable: "ssoUnavailable",
  configuration_required: "configurationRequired", disconnected: "disconnected", connection_state_unavailable: "stateUnavailable",
  authorization_required: "authorizationRequired", permission_denied: "permissionDenied", authentication_mismatch: "authMismatch",
  http_error: "httpError", network_error: "networkError", dns_error: "dnsError", tls_error: "tlsError",
  unsupported_protocol: "unsupportedProtocol", stdio_start_failed: "stdioStartFailed", mcp_check_failed: "mcpFailed",
  discovery_passed: "discoveryPassed", discovery_request_failed: "networkError",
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
  return { target: { kind: "package" }, status: "failed", reason };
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
  const target = kind === "mcp" ? { kind, component, transport } : { kind };
  if (status !== "passed") return { target, status, reason: problemReason(code, httpStatus, authMode), stage, httpStatus };
  if (httpStatus !== undefined && (httpStatus < 200 || httpStatus >= 300)) return packageFailure("invalidReport");
  if (kind === "cli" && (code === "cli_passed" || code === "cli_local")) {
    return code === "cli_local" ? { target, status: "local", reason: "cliLocal" } : { target, status, reason: "cliPassed" };
  }
  if (count === undefined || code !== `${kind}_passed` || kind === "package" || kind === "cli") return packageFailure("invalidReport");
  const reason = kind === "native" ? "nativePassed" : kind === "view" ? "viewPassed" : transport === "stdio" ? "mcpStdio" : "mcpHttp";
  return { target, status: kind === "mcp" ? status : "local", reason, count };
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
    if (error.status === 401 || error.status === 403) return [packageFailure(error.status === 401 ? "platformSignIn" : "platformDenied")];
    return [packageFailure(problemReason(String(error.platformError?.code || error.code)))];
  }
}
