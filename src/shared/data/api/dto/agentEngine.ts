// Platform API data only; runtime and authorization belong to Platform.
export interface ConfigSelection {
  configId: string;
  value: string | boolean;
}

export interface ConfigChoice {
  value: string;
  name: string;
  group?: string;
}
export type ExternalConfigOption =
  | {
      id: string;
      name: string;
      category?: string;
      type: "select";
      currentValue: string;
      choices: ConfigChoice[];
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
}
export interface PreparedSession {
  chatId: string;
  engineId: string;
  preparationId: string;
  configRevision: number;
  configOptions: ExternalConfigOption[];
}
export interface ConfigUpdate {
  chatId: string;
  preparationId: string;
  configRevision: number;
  selections: ConfigSelection[];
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
}
export interface EngineDirectoryEntry {
  engineId: string;
  pluginId: string;
  pluginVersion: string;
  enabled: boolean;
  syncState: "pending" | "applied";
  dependencyState: "unknown" | "missing" | "ready";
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
