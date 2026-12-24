import type { AdminToolSummary } from "./admin";
export type ConnectorType = "cli" | "mcp" | "view" | "native";
export type ConnectorDefinitionFile = "connector.json" | "mcp.json" | "cli.json" | "view.json";

export interface ConnectorMcpStatus {
  serverKey: string;
  toolCount: number;
  status: "pending" | "syncing" | "ready" | "unavailable" | "disabled" | "unmounted";
  agentKey?: string;
  lastSyncAttemptAt?: number;
  lastSyncSuccessAt?: number;
  diagnostic?: { severity: string; code: string; message: string };
}

/** connector.json authMode; Platform reads the aliases `oauth` (mcp) and `oneid-token` (oneid) and returns canonical values. */
export type ConnectorAuthMode = "none" | "self" | "token" | "mcp" | "oneid";

export interface ConnectorSummary {
  /** Invalid packages remain in the admin catalog for diagnosis and deletion. */
  status?: string;
  error?: string;
  tools?: AdminToolSummary[];
  id: string;
  name: string;
  version: string;
  type: ConnectorType;
  authBrowser?: "system" | "embedded";
  authMode: ConnectorAuthMode;
  description?: string;
  icon?: string;
  iconSha256?: string;
  iconUrl?: string;
  /** token-schema.json, returned for authMode token. */
  tokenSchema?: unknown;
  /** MCP authorization settings of authMode mcp. */
  oauth?: unknown;
  builtin?: boolean;
  readOnly?: boolean;
  canDelete?: boolean;
  /** Number of distinct Agents with saved mounts; active leases are checked on deletion. */
  mountedAgentCount?: number;
  hasNative?: boolean;
  nativeTools?: string[];
  mutuallyExclusiveWith?: string[];
  hasMcp: boolean;
  hasCli: boolean;
  hasView?: boolean;
  views?: Array<{ key: string; title?: string; renderer: string; usage: string[]; source: string }>;
  hasBin: boolean;
  skills: string[];
  mcp?: ConnectorMcpStatus[];
}

export interface ConnectorListResponse {
  connectors: ConnectorSummary[];
}

export interface AdminConnectorCheck {
  kind: "cli" | "mcp" | "native" | "view" | "package";
  component?: string;
  transport?: "http" | "stdio";
  status: "passed" | "failed" | "untested";
  code: string;
  stage?: "connection" | "authorization" | "initialize" | "tools/list";
  httpStatus?: number;
  count?: number;
}

export interface AdminConnectorCheckResponse {
  connectorId: string;
  authMode: ConnectorAuthMode;
  checks: AdminConnectorCheck[];
}

export type ConnectorAvailability =
  | { state: "ready" }
  | { state: "pending"; reason: "authorization_pending" | "verification_pending" | "preparing" | "syncing" }
  | { state: "unavailable"; reason: "account_not_connected" | "account_disconnected" | "authorization_invalid" | "service_unavailable" }
  | { state: "unknown"; reason: "status_unknown" };

/** Composer catalog: only fields needed for display, search and selection. */
export interface ConnectorOption {
  id: string;
  name: string;
  description?: string;
  iconUrl?: string;
  mutuallyExclusiveWith?: string[];
  active?: boolean;
  availability: ConnectorAvailability;
  mcp?: Array<{ agentKey?: string; serverKey: string; status: ConnectorMcpStatus["status"]; toolCount: number }>;
}

export interface ConnectorOptionsResponse {
  connectors: ConnectorOption[];
  agentKey?: string;
  reloadPending?: boolean;
}

/** Public manifest metadata; credential values are never returned by Platform. */
export interface ConnectorTokenField {
  key: string;
  label: string;
  type: "text" | "password";
  required: boolean;
  placeholder?: string;
  description?: string;
  defaultValue?: string;
}
export interface ConnectorTokenSchema {
  fields: ConnectorTokenField[];
  title?: string;
  description?: string;
  docUrl?: string;
  docLabel?: string;
}

export interface ConnectorSkillSummary {
  id?: string;
  displayName?: string;
  /** Legacy servers only. */
  name?: string;
  revision?: string;
  description: string;
  version?: string;
  triggers?: string[];
  path: string;
  size: number;
  updatedAt: number;
}

export interface ConnectorSkillListResponse {
  connectorId: string;
  skills: ConnectorSkillSummary[];
}

export interface ConnectorSkillDetail {
  connectorId: string;
  skill: ConnectorSkillSummary;
  content: string;
  sha256: string;
}

export interface ConnectorDefinitionTarget {
  id: string;
  file: ConnectorDefinitionFile;
}

export interface ConnectorDefinition extends ConnectorDefinitionTarget {
  content: string;
  sha256: string;
}

export interface UpdateConnectorDefinitionRequest extends ConnectorDefinitionTarget {
  content: string;
  baseSha256: string;
}

export interface DeleteConnectorResponse {
  id: string;
  deleted: boolean;
}

export interface ImportConnectorArchiveRequest {
  file: File;
  overwrite?: boolean;
}

export interface ImportConnectorMCPRequest {
  mcpUrl: string;
  requestModelProof?: boolean;
  name: string;
  id?: string;
  description?: string;
  /** Base64 PNG data, at most 32 KiB decoded. */
  iconPng?: string;
  iconPreset?: "hub" | "database" | "terminal" | "code" | "folder" | "search" | "bolt" | "build";
  authMode?: "mcp" | "none" | "oneid" | "token";
  tokenAuth?: "bearer" | "header" | "basic";
  headerName?: string;
}

export interface ImportConnectorArchiveResponse {
  id: string;
  name: string;
  version: string;
  installed: boolean;
  authMode: ConnectorAuthMode;
}

export type ConnectorAuthStatus = "no_auth" | "configured" | "pending_verification" | "not_required" | "delegated" | "setup_required" | "unauthorized" | "preparing" | "pending" | "authorized" | "failed" | "canceled";

export interface ConnectorAuthSession {
  connectorId: string;
  sessionId: string;
  status: ConnectorAuthStatus;
  authorizationUrl?: string;
  /** CLI device-flow code the user confirms or enters at the authorization page. */
  userCode?: string;
  userCodeExpiresAt?: number;
  authBrowser?: "system" | "embedded";
  message?: string;
  /** Returned by an explicit MCP authorization discovery check. */
  discovery?: { componentId?: string; status: "passed" | "failed"; code?: string };
  /** Candidate credentials are being checked; existing active credentials may remain usable. */
  pendingVerification?: boolean;
  expiresAt?: number;
}

export interface ConnectorAuthActionResult {
  id: string;
  status: "canceled" | "unauthorized";
}
export interface AgentConnectorsResponse {
  agentKey: string;
  connectorIds: string[];
  reloadPending: boolean;
}

export interface AdminAgentConnectorsResponse extends AgentConnectorsResponse {
  privateConnectorIds?: string[];
  presetConnectorIds: string[];
  declaredConnectorIds: string[];
  activeConnectorIds: string[];
}

export interface SetAgentConnectorRequest {
  agentKey: string;
  connectorId: string;
  enabled: boolean;
}

export interface ConnectorOrderResponse {
  version: number;
  /** Pinned connector IDs, newest first; shared across the user's Agents. */
  order: string[];
  updatedAt?: number;
}

export interface UpdateConnectorOrderRequest {
  id: string;
  pinned: boolean;
}

export interface ConnectorConnection {
  connectorId: string;
  configured: boolean;
  disconnected?: boolean;
  configurationRequired: boolean;
  readiness: string;
  authentication: ConnectorAuthSession;
  capabilities: {
    canConnect: boolean;
    canDisconnect: boolean;
    canCheck: boolean;
    authMode: ConnectorAuthMode;
    authBrowser: "" | "system" | "embedded";
    hasCli: boolean;
    hasMcp: boolean;
  };
  preparation?: ConnectorPreparation;
}

export interface ConnectorPreparation {
  connectorId: string;
  updatedAt?: number;
  status: "pending" | "preparing" | "ready" | "failed" | "canceled";
  stage?: string;
  message?: string;
}
