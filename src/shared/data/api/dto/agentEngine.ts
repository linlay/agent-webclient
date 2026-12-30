// Platform API data only; runtime and authorization belong to Platform.
export type ACPProject = {
  engine: "acp";
  runtimeConfig: { engineId: string; workspaceRoot: string };
};

export interface ConfigSelection {
  configId: string;
  value: string | boolean;
}

export interface ConfigChoice {
  value: string;
  name: string;
  group?: string;
  requiresConfirmation?: boolean;
}
export type ExternalConfigOption =
  | {
      id: string;
      name: string;
      category?: string;
      type: "select";
      currentValue: string;
      choices: ConfigChoice[];
      unavailableModel?: { value: string; cliVersion?: string; minVersion?: string };
    }
  | {
      id: string;
      name: string;
      category?: string;
      type: "boolean";
      currentValue: boolean;
    };
export interface ConfigPreview {
  engineId: string;
  configOptions: ExternalConfigOption[];
  capabilities?: EngineCapabilities;
}
export interface PreparedSession {
  chatId: string;
  engineId: string;
  preparationId: string;
  configRevision: number;
  forkRunIds?: string[];
  configOptions: ExternalConfigOption[];
  capabilities?: EngineCapabilities;
}
export interface ConfigUpdate {
  chatId: string;
  preparationId: string;
  configRevision: number;
  selections: ConfigSelection[];
  confirmed?: boolean;
}
export interface AuthMethod {
  id: string;
  name: string;
  type: "agent" | "terminal";
  available: boolean;
}
export interface AuthStatus {
  engineId: string;
  state: "unknown" | "required" | "authenticating" | "authenticated" | "error";
  methods: AuthMethod[];
  authOperationId?: string;
}
export interface AuthStart {
  engineId: string;
  methodId: string;
}
export interface AuthCancel {
  authOperationId: string;
}
// ApiError.data on the engine HTTP endpoints. Query failures use the Run protocol.
export interface EngineErrorData {
  errorCode: string;
  reason?: string;
  executionState: "not_started" | "started" | "unknown";
  retryable: false;
}
export interface EngineCapabilities {
  question: boolean;
  permission: boolean;
  configuration: boolean;
  resume: boolean;
  image: boolean;
  file: boolean;
  planning: boolean;
  access_level: boolean;
  service_tier: boolean;
  steer: boolean;
  boolean_config: boolean;
  fork_latest?: boolean;
  fork_at_message?: boolean;
}
export interface DependencyIssue {
  kind: "command" | "runtime";
  name: string;
}
export interface EngineDirectoryEntry {
  engineId: string;
  pluginId: string;
  pluginVersion: string;
  enabled: boolean;
  syncState: "pending" | "applied";
  dependencyState: "unknown" | "missing" | "ready";
  dependencyIssue?: DependencyIssue;
  authState: "unknown" | "required" | "authenticating" | "authenticated" | "error";
  runtimeState: "stopped" | "starting" | "ready" | "busy" | "draining" | "failed";
  capabilities: EngineCapabilities;
}
export interface EngineDirectory {
  apiVersion: 1;
  catalogGeneration: string;
  revision: number;
  ready: boolean;
  engines: EngineDirectoryEntry[];
}
export interface SessionPrepare {
  agentKey?: string;
  chatId: string;
}
