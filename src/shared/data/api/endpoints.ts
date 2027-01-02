import type { SendUserMessageRequest } from "./dto/mailbox";
import { queryReferences } from "@/shared/contracts/references";
import {
  compactPayload,
  createEndpointRegistry,
  defineEndpoint,
} from "@/shared/data/api/endpointRegistry";
import type { ArchivesRequest } from "@/shared/data/api/dto/archives";
import type {
  AttachStreamParams,
  AccessLevelUpdateParams,
  CompactChatParams,
  CompactSettingsRequest,
  QueryLikeParams,
  SteerParams,
  QueryStreamParams,
  BTWStreamParams,
} from "@/shared/data/api/dto/commands";
import type { DeriveChatRequest, GetChatsOptions, ChatSystemPromptRequest } from "@/shared/data/api/dto/chats";
import type { GetAgentsOptions } from "@/shared/data/api/dto/agents";
import type {
  AgentFileRequest,
  DocumentCommitRequest,
  DocumentPreviewRequest,
  ProjectGitBranchRequest,
  ProjectChangesRequest,
  ProjectDiffRequest,
  ProjectTreeRequest,
} from "@/shared/data/api/dto/resources";
import type { AdminSourceTarget } from "@/shared/data/api/dto/admin";
import type { ConnectorDefinitionTarget } from "@/shared/data/api/dto/connectors";
import type { QueryModelOverride, QueryServiceTier } from "@/shared/data/api/dto/models";
import { normalizeQueryReasoningEffort } from "@/shared/data/api/reasoningEffort";
import { runOwnerPayload } from "@/shared/data/runOwner";

type RunSubmitParams = {
  runId: string;
  owner: import("@/shared/data/runOwner").RunOwner;
  chatId?: string;
  toolId?: string;
  awaitingId?: string;
  submitId?: string;
  /** planning/form answer; exclusive with params. */
  param?: unknown;
  params?: unknown;
};

export function buildRunControlPayload(options: QueryLikeParams & { references?: unknown[] }): Record<string, unknown> {
  return compactPayload({
    requestId: options.requestId,
    chatId: options.chatId,
    runId: options.runId,
    steerId: options.steerId,
    references: options.references,
    ...runOwnerPayload(options.owner),
    message: options.message,
  });
}

export function buildAccessLevelPayload(options: AccessLevelUpdateParams): Record<string, unknown> {
  return compactPayload({
    chatId: options.chatId,
    requestId: options.requestId,
    runId: options.runId,
    ...runOwnerPayload(options.owner),
    accessLevel: options.accessLevel,
    reason: options.reason,
  });
}

export function buildRunSubmitPayload(options: RunSubmitParams): Record<string, unknown> {
  return compactPayload({
    chatId: options.chatId,
    runId: options.runId,
    ...runOwnerPayload(options.owner),
    toolId: options.toolId,
    awaitingId: options.awaitingId,
    submitId: options.submitId,
    param: options.param,
    params: options.param === undefined ? options.params : undefined,
  });
}

export function compactQueryModelOverride(
  model: QueryModelOverride | undefined,
): QueryModelOverride | null {
  if (!model) {
    return null;
  }
  const key = String(model.key || "").trim();
  const reasoningEffort = normalizeQueryReasoningEffort(
    model.reasoningEffort,
  );
  const serviceTier = String(model.serviceTier || "").trim().toUpperCase() as
    | QueryServiceTier
    | "";
  if (!key && !reasoningEffort && (!serviceTier || serviceTier === "STANDARD")) {
    return null;
  }
  return {
    ...(key ? { key } : {}),
    ...(reasoningEffort ? { reasoningEffort } : {}),
    ...(serviceTier && serviceTier !== "STANDARD" ? { serviceTier } : {}),
  };
}

export function buildQueryPayload(options: QueryStreamParams): Record<string, unknown> {
  const body: Record<string, unknown> = {
    requestId: options.requestId,
    message: options.message,
  };

  // Omitted means false on the Platform; the entry decides whether it is set.
  if (options.planningMode === true) {
    body.planningMode = true;
  }
  if (options.memoryOff) body.memoryOff = true;
  if (typeof options.editingMode === "boolean") {
    body.editingMode = options.editingMode;
  }
  Object.assign(body, runOwnerPayload(options.owner));
  if (options.chatId) body.chatId = options.chatId;
  if (options.accessLevel) body.accessLevel = options.accessLevel;
  const model = compactQueryModelOverride(options.model);
  if (model) body.model = model;
  if (options.role) body.role = options.role;
  if (typeof options.hidden === "boolean") body.hidden = options.hidden;
  if (options.references !== undefined) body.references = queryReferences(options.references);
  if (options.params !== undefined) {
    const { editingMode: _editingMode, ...params } = options.params;
    if (Object.keys(params).length > 0) {
      body.params = params;
    }
  }
  if (options.scene) body.scene = options.scene;
  if (options.stream !== undefined) body.stream = options.stream;

  return body;
}

export function buildBTWPayload(options: BTWStreamParams): Record<string, unknown> {
  const body: Record<string, unknown> = {
    requestId: options.requestId,
    chatId: options.chatId,
    message: options.message,
  };

  if (options.runId) body.runId = options.runId;
  if (options.btwId) body.sideId = options.btwId;
  if (options.accessLevel) body.accessLevel = options.accessLevel;
  const model = compactQueryModelOverride(options.model);
  if (model) body.model = model;
  if (options.references !== undefined) body.references = queryReferences(options.references);
  if (options.params !== undefined) body.params = options.params;
  if (options.scene !== undefined) body.scene = options.scene;
  if (options.stream !== undefined) body.stream = options.stream;
  if (options.includeUsage) body.includeUsage = true;
  if (options.includeFullText) body.includeFullText = true;

  return body;
}

export function buildAttachPayload(options: AttachStreamParams): {
  chatId?: string;
  runId: string;
  agentKey?: string;

  lastSeq: number;
} {
  const lastSeq = Number(options.lastSeq ?? 0);
  return {
    // Link requires the Chat as well as the Run. Local attach uses the existing Run binding.
    ...(options.chatId?.startsWith("~") ? { chatId: options.chatId } : {}),
    runId: String(options.runId || "").trim(),
    ...runOwnerPayload(options.owner),
    lastSeq: Number.isFinite(lastSeq) && lastSeq >= 0 ? lastSeq : 0,
  };
}

const PLATFORM_WS_BACKENDS = ["platform"] as const;
const PLATFORM_AND_GATEWAY_WS_BACKENDS = ["platform", "gateway"] as const;

export const dataEndpoints = createEndpointRegistry({
  mailDetail: defineEndpoint<{mailId: string}>({ key: "mailbox.detail", path: "/api/mails/detail", method: "GET", transport: "http" }),
  mails: defineEndpoint<import("./dto/mailbox").MailListParams>({ key: "mailbox.list", path: "/api/mails", method: "GET", transport: "http" }),
  mailAction: defineEndpoint<import("./dto/mailbox").MailActionParams>({ key: "mailbox.action", path: "/api/mails/action", method: "POST", transport: "http" }),
  execute: defineEndpoint<import("./dto/execute").ExecuteRequest>({
    key: "agents.execute", path: "/api/execute", method: "POST", transport: "http",
  }),
  accessLevelUpdate: defineEndpoint<AccessLevelUpdateParams, Record<string, unknown>>({
    key: "accessLevel.update",
    path: "/api/access-level",
    method: "POST",
    transport: "auto",
    wsBackends: PLATFORM_WS_BACKENDS,
    payload: buildAccessLevelPayload,
  }),
  adminAgentCreate: defineEndpoint({
    key: "admin.agents.create",
    path: "/api/admin/agents/create",
    method: "POST",
    transport: "http",
  }),
  adminAgentImport: defineEndpoint({
    key: "admin.agents.import",
    path: "/api/admin/agents/import",
    method: "POST",
    transport: "http",
  }),
  adminAgentDelete: defineEndpoint({
    key: "admin.agents.delete",
    path: "/api/admin/agents/delete",
    method: "POST",
    transport: "http",
  }),
  adminAgentPrivateSkillImport: defineEndpoint({
    key: "admin.agents.privateSkills.import",
    path: "/api/admin/agents/skills/import",
    method: "POST",
    transport: "http",
  }),
  adminAgentPrivateSkillDelete: defineEndpoint({
    key: "admin.agents.privateSkills.delete",
    path: "/api/admin/agents/skills/delete",
    method: "POST",
    transport: "http",
  }),
  adminAgentDetail: defineEndpoint({
    key: "admin.agents.detail",
    path: "/api/admin/agent",
    method: "GET",
    transport: "http",
    payload: (agentKey: string) => ({ agentKey }),
  }),
  adminAgentConnectors: defineEndpoint({
    key: "admin.agents.connectors",
    path: "/api/admin/agent",
    method: "GET",
    transport: "http",
    payload: (agentKey: string) => ({ agentKey }),
  }),
  agentConnectorUpdate: defineEndpoint({
    key: "agents.connectors.update", path: "/api/agents/connectors", method: "PUT", transport: "auto",
    wsBackends: PLATFORM_WS_BACKENDS,
  }),
  adminSource: defineEndpoint({
    key: "admin.source",
    path: "/api/admin/source",
    method: "GET",
    transport: "http",
    payload: (target: AdminSourceTarget) => ({
      type: target.type,
      ...(target.key ? { key: target.key } : {}),
      ...(target.id ? { id: target.id } : {}),
      ...(target.path ? { path: target.path } : {}),
      ...(target.category ? { category: target.category } : {}),
      ...(target.file ? { file: target.file } : {}),
    }),
  }),
  adminSourceUpdate: defineEndpoint({
    key: "admin.source.update",
    path: "/api/admin/source",
    method: "PUT",
    transport: "http",
  }),
  adminSourceDelete: defineEndpoint({
    key: "admin.source.delete",
    path: "/api/admin/source",
    method: "DELETE",
    transport: "http",
  }),
  adminAgentEditorOptions: defineEndpoint({
    key: "admin.agents.editorOptions",
    path: "/api/admin/agents/editor-options",
    method: "GET",
    transport: "http",
    cache: { ttlMs: 60_000, dedupe: true },
  }),
  agentEngines: defineEndpoint({ key: "agentEngines.list", path: "/api/external-engines", method: "GET", transport: "http" }),
  engineConfigPreview: defineEndpoint({ key: "agentEngines.engineConfigPreview", path: "/api/external-engines/sessions/preview", method: "GET", transport: "http" }),
  engineConfigRefresh: defineEndpoint({ key: "agentEngines.engineConfigRefresh", path: "/api/external-engines/sessions/preview", method: "POST", transport: "http" }),
  engineSessionPrepare: defineEndpoint({ key: "agentEngines.engineSessionPrepare", path: "/api/external-engines/sessions/prepare", method: "POST", transport: "http" }),
  engineSessionSnapshot: defineEndpoint({ key: "agentEngines.engineSessionSnapshot", path: "/api/external-engines/sessions/config", method: "GET", transport: "http" }),
  engineSessionConfig: defineEndpoint({ key: "agentEngines.engineSessionConfig", path: "/api/external-engines/sessions/config", method: "PUT", transport: "http" }),
  engineAuthStatus: defineEndpoint({ key: "agentEngines.engineAuthStatus", path: "/api/external-engines/auth/status", method: "GET", transport: "http" }),
  engineAuthRefresh: defineEndpoint({ key: "agentEngines.engineAuthRefresh", path: "/api/external-engines/auth/refresh", method: "POST", transport: "http" }),
  engineAuthStart: defineEndpoint({ key: "agentEngines.engineAuthStart", path: "/api/external-engines/auth/start", method: "POST", transport: "http" }),
  engineAuthCancel: defineEndpoint({ key: "agentEngines.engineAuthCancel", path: "/api/external-engines/auth/cancel", method: "POST", transport: "http" }),
  adminAgentCreationDefaults: defineEndpoint({
    key: "admin.agents.creationDefaults",
    path: "/api/admin/agents/creation-defaults",
    method: "GET",
    transport: "http",
  }),
  adminHostDirectories: defineEndpoint({
    key: "admin.host.directories",
    path: "/api/admin/host/directories",
    method: "GET",
    transport: "http",
  }),
  adminAgentOrderUpdate: defineEndpoint({
    key: "admin.agents.order.update",
    path: "/api/admin/agents/order",
    method: "PUT",
    transport: "http",
  }),
  adminAgents: defineEndpoint({
    key: "admin.agents.list",
    path: "/api/admin/agents",
    method: "GET",
    transport: "http",
    cache: { ttlMs: 10_000, dedupe: true },
  }),
  adminAgentUpdate: defineEndpoint({
    key: "admin.agents.update",
    path: "/api/admin/agents/update",
    method: "POST",
    transport: "http",
  }),
  adminAgentUpdateName: defineEndpoint({
    key: "admin.agents.updateName",
    path: "/api/admin/agents/update-name",
    method: "POST",
    transport: "http",
  }),
  adminRegistries: defineEndpoint({
    key: "admin.registries.list",
    path: "/api/admin/registries",
    method: "GET",
    transport: "http",
  }),
  adminConnectors: defineEndpoint({
    key: "admin.connectors.list",
    path: "/api/admin/connectors",
    method: "GET",
    transport: "http",
  }),
  connectors: defineEndpoint({
    key: "connectors.list", path: "/api/connectors", method: "GET", transport: "auto",
    wsBackends: PLATFORM_WS_BACKENDS,
    payload: (agentKey: string) => ({ ...(agentKey ? { agentKey } : {}) }),
  }),
  connectorIcon: defineEndpoint({
    key: "connectors.icon",
    path: "/api/connectors/icon",
    method: "GET",
    transport: "resource",
  }),
  adminConnectorDetail: defineEndpoint({
    key: "admin.connectors.detail",
    path: "/api/admin/connectors/detail",
    method: "GET",
    transport: "http",
    payload: (target: ConnectorDefinitionTarget) => ({ id: target.id, file: target.file }),
  }),
  adminConnectorUpdate: defineEndpoint({
    key: "admin.connectors.update",
    path: "/api/admin/connectors/detail",
    method: "PUT",
    transport: "http",
  }),
  adminConnectorDelete: defineEndpoint({
    key: "admin.connectors.delete",
    path: "/api/admin/connectors/detail",
    method: "DELETE",
    transport: "http",
    payload: (id: string) => ({ id }),
  }),
  adminConnectorImport: defineEndpoint({
    key: "admin.connectors.import",
    path: "/api/admin/connectors/import",
    method: "POST",
    transport: "http",
  }),
  adminConnectorMCPImport: defineEndpoint({
    key: "admin.connectors.import-mcp",
    path: "/api/admin/connectors/import-mcp",
    method: "POST",
    transport: "http",
  }),
  adminConnectorSkills: defineEndpoint<{ id: string }, { id: string }>({
    key: "admin.connectors.skills",
    path: "/api/admin/connectors/skills",
    method: "GET",
    transport: "http",
    payload: ({ id }) => ({ id }),
  }),
  adminConnectorSkillDetail: defineEndpoint<{ id: string; skillId: string }, { id: string; skillId: string }>({
    key: "admin.connectors.skills.detail",
    path: "/api/admin/connectors/skills/detail",
    method: "GET",
    transport: "http",
    payload: ({ id, skillId }) => ({ id, skillId }),
  }),
  connectorConnection: defineEndpoint({ key: "connectorConnection", path: "/api/connectors/connection", method: "GET", transport: "http", payload: (id: string) => ({ id }) }),
  adminConnectorPrepare: defineEndpoint({ key: "admin.connectors.prepare", path: "/api/admin/connectors/prepare", method: "POST", transport: "http", payload: (id: string) => ({ id }) }),
  adminConnectorCheck: defineEndpoint({ key: "admin.connectors.check", path: "/api/admin/connectors/check", method: "POST", transport: "http", payload: (id: string) => ({ id }) }),
  adminConnectorCredentials: defineEndpoint({ key: "admin.connectors.credentials", path: "/api/admin/connectors/auth", method: "PUT", transport: "http", payload: (id: string) => ({ id }) }),
  connectorConnect: defineEndpoint({ key: "connectorConnect", path: "/api/connectors/connect", method: "POST", transport: "http", payload: (id: string) => ({ id }) }),
  connectorCheck: defineEndpoint({ key: "connectorCheck", path: "/api/connectors/check", method: "POST", transport: "http", payload: (id: string) => ({ id }) }),
  adminConnectorAuthStatus: defineEndpoint({
    key: "admin.connectors.auth.status",
    path: "/api/admin/connectors/auth",
    method: "GET",
    transport: "http",
    payload: (id: string) => ({ id }),
  }),
  adminConnectorAuthStart: defineEndpoint({
    key: "admin.connectors.auth.start",
    path: "/api/admin/connectors/auth",
    method: "POST",
    transport: "http",
    payload: (id: string) => ({ id }),
  }),
  adminConnectorAuthCancel: defineEndpoint({
    key: "admin.connectors.auth.cancel",
    path: "/api/admin/connectors/auth/cancel",
    method: "POST",
    transport: "http",
    payload: (id: string) => ({ id }),
  }),
  adminConnectorAuthLogout: defineEndpoint({
    key: "admin.connectors.auth.logout",
    path: "/api/admin/connectors/auth",
    method: "DELETE",
    transport: "http",
    payload: (id: string) => ({ id }),
  }),
  adminRegistryValidate: defineEndpoint({
    key: "admin.registries.validate",
    path: "/api/admin/registries/validate",
    method: "POST",
    transport: "http",
  }),
  adminSkillPackageDelete: defineEndpoint({
    key: "admin.skillPackages.delete",
    path: "/api/admin/skill-packages/delete",
    method: "POST",
    transport: "http",
  }),
  adminSkillPackageMemberDelete: defineEndpoint({
    key: "admin.skillPackages.members.delete",
    path: "/api/admin/skill-packages/skills/delete",
    method: "POST",
    transport: "http",
  }),
  adminSkillPinUpdate: defineEndpoint({
    key: "admin.skills.pin", path: "/api/admin/skills/pin", method: "PUT", transport: "http",
  }),
  knowledgeSourceRead: defineEndpoint({ key: "chat.sources.read", path: "/api/chat/sources/read", method: "POST", transport: "http" }),
  knowledgeSourceFile: defineEndpoint({ key: "chat.sources.file", path: "/api/chat/sources/file", method: "POST", transport: "http" }),
  kbases: defineEndpoint<{ agentKey: string }, { agentKey: string }>({ key: "kbases.list", path: "/api/kbases", method: "GET", transport: "auto", wsBackends: ["platform"], payload: input => ({ agentKey: input.agentKey }) }),
  adminKBases: defineEndpoint({ key: "admin.kbases", path: "/api/admin/kbases", method: "GET", transport: "http" }),
  adminSkills: defineEndpoint<void, Record<string, unknown>>({
    key: "admin.skills.list",
    path: "/api/admin/skills",
    method: "GET",
    transport: "http",
  }),
  adminSkillDetail: defineEndpoint<
    { id: string; openPath?: string },
    { id: string; openPath?: string }
  >({
    key: "admin.skills.detail",
    path: "/api/admin/skills/detail",
    method: "GET",
    transport: "http",
    payload: (params) => ({
      id: params.id,
      ...(params.openPath ? { openPath: params.openPath } : {}),
    }),
  }),
  adminSkillCreateFile: defineEndpoint({
    key: "admin.skills.createFile",
    path: "/api/admin/skills/file/create",
    method: "POST",
    transport: "http",
  }),
  adminSkillMkdir: defineEndpoint({
    key: "admin.skills.mkdir",
    path: "/api/admin/skills/file/mkdir",
    method: "POST",
    transport: "http",
  }),
  adminSkillRename: defineEndpoint({
    key: "admin.skills.rename",
    path: "/api/admin/skills/file/rename",
    method: "POST",
    transport: "http",
  }),
  adminSkillDeleteFile: defineEndpoint({
    key: "admin.skills.deleteFile",
    path: "/api/admin/skills/file/delete",
    method: "POST",
    transport: "http",
  }),
  adminSkillUpload: defineEndpoint({
    key: "admin.skills.upload",
    path: "/api/admin/skills/file/upload",
    method: "POST",
    transport: "http",
  }),
  adminSkillFileDownload: defineEndpoint<
    { id: string; path: string },
    { id: string; path: string }
  >({
    key: "admin.skills.file.download",
    path: "/api/admin/skills/file/download",
    method: "GET",
    transport: "http",
    payload: (params) => ({ id: params.id, path: params.path }),
  }),
  adminSkillDownload: defineEndpoint<{ id: string }, { id: string }>({
    key: "admin.skills.download",
    path: "/api/admin/skills/download",
    method: "GET",
    transport: "http",
    payload: (params) => ({ id: params.id }),
  }),
  adminSkillValidate: defineEndpoint({
    key: "admin.skills.validate",
    path: "/api/admin/skills/validate",
    method: "POST",
    transport: "http",
  }),
  adminSkillCreate: defineEndpoint({
    key: "admin.skills.create",
    path: "/api/admin/skills/create",
    method: "POST",
    transport: "http",
  }),
  adminSkillImport: defineEndpoint({
    key: "admin.skills.import",
    path: "/api/admin/skills/import",
    method: "POST",
    transport: "http",
  }),
  adminSkillDelete: defineEndpoint({
    key: "admin.skills.delete",
    path: "/api/admin/skills/delete",
    method: "POST",
    transport: "http",
  }),
  adminTools: defineEndpoint<void, Record<string, unknown>>({
    key: "admin.tools.list",
    path: "/api/admin/tools",
    method: "GET",
    transport: "http",
  }),
  agent: defineEndpoint<string, { agentKey: string }>({
    key: "agent.detail",
    path: "/api/agent",
    method: "GET",
    transport: "auto",
    wsBackends: PLATFORM_AND_GATEWAY_WS_BACKENDS,
    cache: { ttlMs: 30_000, dedupe: true },
    payload: (agentKey) => ({ agentKey }),
  }),
  skillPackageIcon: defineEndpoint({
    key: "skill.package.icon",
    path: "/api/skill-packages/icon",
    method: "GET",
    transport: "http",
  }),
  agentSkillIcon: defineEndpoint({
    key: "agent.skill.icon",
    path: "/api/skills/icon",
    method: "GET",
    transport: "http",
  }),
  agentSkills: defineEndpoint<string, { agentKey: string }>({
    key: "agent.skills",
    path: "/api/skills",
    method: "GET",
    transport: "auto",
    wsBackends: PLATFORM_WS_BACKENDS,
    cache: { ttlMs: 30_000, dedupe: true },
    payload: (agentKey) => ({ agentKey: String(agentKey || "").trim() }),
  }),
  connectorOrder: defineEndpoint({
    key: "connectors.order",
    path: "/api/connectors/order",
    method: "GET",
    transport: "auto",
    wsBackends: PLATFORM_WS_BACKENDS,
  }),
  connectorOrderUpdate: defineEndpoint({
    key: "connectors.order.update",
    path: "/api/connectors/order",
    method: "PUT",
    transport: "auto",
    wsBackends: PLATFORM_WS_BACKENDS,
  }),
  skillPinUpdate: defineEndpoint({
    key: "skills.pins.update",
    path: "/api/skills",
    method: "PUT",
    transport: "auto",
    wsBackends: PLATFORM_WS_BACKENDS,
  }),
  agentModelConfig: defineEndpoint({
    key: "agent.modelConfig.update",
    path: "/api/agent/model-config",
    method: "POST",
    transport: "ws",
  }),
  chatModelUpdate: defineEndpoint<
    import("./dto/chats").UpdateChatModelRequest,
    Record<string, unknown>
  >({
    key: "chat.model.update",
    path: "/api/chat/model",
    method: "POST",
    transport: "ws",
    payload: ({ chatId, model }) => ({
      chatId,
      model: {
        key: model.key,
        reasoningEffort: model.reasoningEffort,
      },
    }),
  }),
  agentOpenDirectory: defineEndpoint({
    key: "agent.openDirectory",
    path: "/api/agent/open-directory",
    method: "POST",
    transport: "http",
  }),
  agentOrder: defineEndpoint({
    key: "agents.order",
    path: "/api/agents/order",
    method: "GET",
    transport: "http",
  }),
  agentOrderUpdate: defineEndpoint({
    key: "agents.order.update",
    path: "/api/agents/order",
    method: "PUT",
    transport: "http",
  }),
  agents: defineEndpoint<GetAgentsOptions, Record<string, unknown>>({
    key: "agents.list",
    path: "/api/agents",
    method: "GET",
    transport: "auto",
    wsBackends: PLATFORM_AND_GATEWAY_WS_BACKENDS,
    cache: { ttlMs: 8_000, dedupe: true },
    payload: (options = {}) =>
      compactPayload({
        includeChats: options.includeChats,
        chatsPinned: options.chatsPinned,

        hasWorkspace: options.hasWorkspace,
        scope: options.scope,
        mode: options.mode,
      }),
  }),
  archive: defineEndpoint<
    { chatId: string; includeRawMessages?: boolean },
    Record<string, unknown>
  >({
    key: "archive.detail",
    path: "/api/archive",
    method: "GET",
    transport: "auto",
    wsBackends: PLATFORM_AND_GATEWAY_WS_BACKENDS,
    payload: ({ chatId, includeRawMessages }) =>
      compactPayload({
        chatId,
        includeRawMessages: includeRawMessages ? true : undefined,
      }),
  }),
  archiveDelete: defineEndpoint<{ chatId: string }, { chatId: string }>({
    key: "archive.delete",
    path: "/api/archive/delete",
    method: "POST",
    transport: "auto",
    wsBackends: PLATFORM_AND_GATEWAY_WS_BACKENDS,
    payload: ({ chatId }) => ({ chatId }),
  }),
  archiveRestore: defineEndpoint({
    key: "archive.restore",
    path: "/api/archive/restore",
    method: "POST",
    transport: "auto",
    wsBackends: PLATFORM_AND_GATEWAY_WS_BACKENDS,
  }),
  archives: defineEndpoint<ArchivesRequest, Record<string, unknown>>({
    key: "archives.list",
    path: "/api/archives",
    method: "GET",
    transport: "auto",
    wsBackends: PLATFORM_AND_GATEWAY_WS_BACKENDS,
    payload: (params = {}) =>
      compactPayload({
        agentKey: params.agentKey,
        limit: params.limit,
        offset: params.offset,
      }),
  }),
  archivesSearch: defineEndpoint({
    key: "archives.search",
    path: "/api/archives/search",
    method: "POST",
    transport: "auto",
    wsBackends: PLATFORM_AND_GATEWAY_WS_BACKENDS,
  }),
  attach: defineEndpoint<AttachStreamParams>({
    key: "runs.attach",
    path: "/api/attach",
    method: "GET",
    transport: "ws",
    payload: buildAttachPayload,
  }),
  automation: defineEndpoint({
    key: "automation.detail",
    path: "/api/automation",
    method: "POST",
    transport: "http",
  }),
  automationCreate: defineEndpoint({
    key: "automation.create",
    path: "/api/automation/create",
    method: "POST",
    transport: "http",
  }),
  automationDelete: defineEndpoint({
    key: "automation.delete",
    path: "/api/automation/delete",
    method: "POST",
    transport: "http",
  }),
  automationExecutions: defineEndpoint({
    key: "automation.executions",
    path: "/api/automation/executions",
    method: "POST",
    transport: "http",
  }),
  automationExecution: defineEndpoint({
    key: "automation.execution",
    path: "/api/automation/execution",
    method: "POST",
    transport: "http",
  }),
  automationToggle: defineEndpoint({
    key: "automation.toggle",
    path: "/api/automation/toggle",
    method: "POST",
    transport: "http",
  }),
  automationTrigger: defineEndpoint({
    key: "automation.trigger",
    path: "/api/automation/trigger",
    method: "POST",
    transport: "http",
  }),
  automationUpdate: defineEndpoint({
    key: "automation.update",
    path: "/api/automation/update",
    method: "POST",
    transport: "http",
  }),
  automations: defineEndpoint({
    key: "automations.list",
    path: "/api/automations",
    method: "POST",
    transport: "http",
  }),
  chat: defineEndpoint<
    { chatId: string; includeRawMessages?: boolean },
    Record<string, unknown>
  >({
    key: "chat.detail",
    path: "/api/chat",
    method: "GET",
    transport: "auto",
    wsBackends: PLATFORM_AND_GATEWAY_WS_BACKENDS,
    cache: { ttlMs: 0, dedupe: true },
    payload: ({ chatId, includeRawMessages }) =>
      compactPayload({
        chatId,
        includeRawMessages: includeRawMessages ? true : undefined,
      }),
  }),
  chatArchive: defineEndpoint({
    key: "chat.archive",
    path: "/api/chat/archive",
    method: "POST",
    transport: "auto",
    wsBackends: PLATFORM_AND_GATEWAY_WS_BACKENDS,
  }),
  chatDelete: defineEndpoint<{ chatId: string }, { chatId: string }>({
    key: "chat.delete",
    path: "/api/chat/delete",
    method: "POST",
    transport: "auto",
    wsBackends: PLATFORM_AND_GATEWAY_WS_BACKENDS,
    payload: ({ chatId }) => ({ chatId }),
  }),
  chatDerive: defineEndpoint<DeriveChatRequest, Record<string, unknown>>({
    key: "chat.derive",
    path: "/api/chat/derive",
    method: "POST",
    transport: "auto",
    wsBackends: PLATFORM_AND_GATEWAY_WS_BACKENDS,
    payload: (params) =>
      compactPayload({
        sourceChatId: params.sourceChatId,
        sourceRunId: params.sourceRunId,
        chatId: params.chatId,
        chatName: params.chatName,
      }),
  }),
  chatExport: defineEndpoint({
    key: "chat.export",
    path: "/api/chat/export",
    method: "GET",
    transport: "resource",
  }),
  chatJsonl: defineEndpoint<{ chatId: string }, { chatId: string }>({
    key: "chat.jsonl",
    path: "/api/chat/jsonl",
    method: "GET",
    transport: "auto",
    wsBackends: PLATFORM_WS_BACKENDS,
    payload: ({ chatId }) => ({ chatId }),
  }),
  chatSystemPrompt: defineEndpoint<
    ChatSystemPromptRequest,
    ChatSystemPromptRequest
  >({
    key: "chat.systemPrompt",
    path: "/api/chat/system-prompt",
    method: "GET",
    transport: "auto",
    wsBackends: PLATFORM_WS_BACKENDS,
    payload: ({ chatId, runId, agentKey }) => ({ chatId, runId, agentKey }),
  }),
  chatLlmTrace: defineEndpoint<{ file: string }, { file: string }>({
    key: "chat.llmTrace",
    path: "/api/chat/llm-trace",
    method: "GET",
    transport: "auto",
    wsBackends: PLATFORM_WS_BACKENDS,
    payload: ({ file }) => ({ file }),
  }),
  chatRename: defineEndpoint({
    key: "chat.rename",
    path: "/api/chat/rename",
    method: "POST",
    transport: "auto",
    wsBackends: PLATFORM_AND_GATEWAY_WS_BACKENDS,
  }),
  chatOrder: defineEndpoint({
    key: "chats.order",
    path: "/api/chats/order",
    method: "GET",
    transport: "auto",
    wsBackends: PLATFORM_WS_BACKENDS,
  }),
  chatOrderUpdate: defineEndpoint({
    key: "chats.order.update",
    path: "/api/chats/order",
    method: "PUT",
    transport: "auto",
    wsBackends: PLATFORM_WS_BACKENDS,
  }),
  chats: defineEndpoint<GetChatsOptions, Record<string, unknown>>({
    key: "chats.list",
    path: "/api/chats",
    method: "GET",
    transport: "auto",
    wsBackends: PLATFORM_AND_GATEWAY_WS_BACKENDS,
    cache: { ttlMs: 5_000, dedupe: true },
    payload: (options = {}) =>
      compactPayload({
        agentKey: options.agentKey,
        agentKeys: options.agentKeys,
        openedBy: options.openedBy,
        primary: options.primary,
        lastRunId: options.lastRunId,
        mode: options.mode,
        hasWorkspace: options.hasWorkspace,
        pinned: options.pinned,
        limit: options.limit,
      }),
  }),
  compact: defineEndpoint<CompactChatParams, Record<string, unknown>>({
    key: "chat.compact",
    path: "/api/compact",
    method: "POST",
    transport: "auto",
    wsBackends: PLATFORM_WS_BACKENDS,
    payload: ({ requestId, chatId, level, focus }) => ({
      requestId,
      chatId,
      trigger: "manual",
      level: level || "summary",
      ...(focus?.trim() ? { focus: focus.trim() } : {}),
    }),
  }),
  compactSettings: defineEndpoint<CompactSettingsRequest>({
    key: "chat.compactSettings",
    path: "/api/compact/settings",
    method: "POST",
    transport: "auto",
    wsBackends: PLATFORM_WS_BACKENDS,
  }),
  detach: defineEndpoint({
    key: "runs.detach",
    path: "/api/detach",
    method: "POST",
    transport: "ws",
  }),
  feedback: defineEndpoint({
    key: "feedback.submit",
    path: "/api/feedback",
    method: "POST",
    transport: "auto",
    wsBackends: PLATFORM_AND_GATEWAY_WS_BACKENDS,
  }),
  fileHistory: defineEndpoint<
    {
      chatId?: string;
      runId: string;
      filePath: string;
      version: "original" | "current";
    },
    Record<string, unknown>
  >({
    key: "file.history",
    path: "/api/file/history",
    method: "GET",
    transport: "http",
    payload: (params) =>
      compactPayload({
        chatId: params.chatId,
        runId: params.runId,
        filePath: params.filePath,
        version: params.version,
      }),
  }),
  agentFile: defineEndpoint<
    AgentFileRequest,
    Record<string, unknown>
  >({
    key: "file.detail",
    path: "/api/file",
    method: "GET",
    transport: "auto",
    wsBackends: PLATFORM_WS_BACKENDS,
    payload: (params) =>
      compactPayload({
        agentKey: params.agentKey,
        path: params.path,
        encoding: params.encoding,
      }),
  }),
  agentFileContent: defineEndpoint<Pick<AgentFileRequest, "agentKey" | "path">, Record<string, unknown>>({
    key: "file.content",
    path: "/api/file",
    method: "GET",
    transport: "http",
    payload: (params) => ({ agentKey: params.agentKey, path: params.path, response: "content" }),
  }),
  documentPreviewCapabilities: defineEndpoint<Record<string, never>, Record<string, never>>({
    key: "document.preview.capabilities", path: "/api/document/preview/capabilities", method: "GET", transport: "http",
    payload: (params) => params,
  }),
  documentPreview: defineEndpoint<DocumentPreviewRequest, DocumentPreviewRequest>({
    key: "document.preview", path: "/api/document/preview", method: "POST", transport: "http",
    payload: (params) => params,
  }),
  documentCommit: defineEndpoint<DocumentCommitRequest, DocumentCommitRequest>({
    key: "document.commit",
    path: "/api/document/commit",
    method: "POST",
    transport: "http",
    payload: (params) => params,
  }),
  projectGitBranches: defineEndpoint<{ agentKey: string }, { agentKey: string }>({
    key: "project.git.branches", path: "/api/project/git/branches", method: "GET", transport: "auto", wsBackends: PLATFORM_WS_BACKENDS,
    payload: ({ agentKey }) => ({ agentKey }),
  }),
  projectGitBranchChange: defineEndpoint<ProjectGitBranchRequest, ProjectGitBranchRequest>({
    key: "project.git.branchChange", path: "/api/project/git/branches", method: "POST", transport: "auto", wsBackends: PLATFORM_WS_BACKENDS,
    payload: (params) => params,
  }),
  projectGit: defineEndpoint<{ agentKey: string }, { agentKey: string }>({
    key: "project.git",
    path: "/api/project/git",
    method: "GET",
    transport: "auto",
    wsBackends: PLATFORM_WS_BACKENDS,
    payload: ({ agentKey }) => ({ agentKey }),
  }),
  projectTree: defineEndpoint<ProjectTreeRequest, Record<string, unknown>>({
    key: "project.tree",
    path: "/api/project/tree",
    method: "GET",
    transport: "http",
    payload: (params) => compactPayload(params),
  }),
  projectChanges: defineEndpoint<ProjectChangesRequest, Record<string, unknown>>({
    key: "project.changes",
    path: "/api/project/changes",
    method: "GET",
    transport: "http",
    payload: (params) => compactPayload(params),
  }),
  projectDiff: defineEndpoint<ProjectDiffRequest, Record<string, unknown>>({
    key: "project.diff",
    path: "/api/project/diff",
    method: "GET",
    transport: "http",
    payload: (params) => compactPayload(params),
  }),
  interrupt: defineEndpoint<QueryLikeParams, Record<string, unknown>>({
    key: "runs.interrupt",
    path: "/api/interrupt",
    method: "POST",
    transport: "auto",
    wsBackends: PLATFORM_AND_GATEWAY_WS_BACKENDS,
    payload: buildRunControlPayload,
  }),
  memoryAgents: defineEndpoint({ key: "memory.agents", path: "/api/memory/agents", method: "GET", transport: "http" }),
  memoryRemoveAgent: defineEndpoint({ key: "memory.agents.delete", path: "/api/memory/agents/delete", method: "POST", transport: "http" }),
  memoryFollowups: defineEndpoint({ key: "memory.followups", path: "/api/memory/followups", method: "GET", transport: "http" }),
  changeMemoryFollowup: defineEndpoint({ key: "memory.followups.change", path: "/api/memory/followups", method: "POST", transport: "http" }),
  memoryConclusions: defineEndpoint({ key: "memory.conclusions", path: "/api/memory/conclusions", method: "GET", transport: "http" }),
  memoryRevise: defineEndpoint({ key: "memory.revise", path: "/api/memory/revise", method: "POST", transport: "http" }),
  memoryEntries: defineEndpoint({ key: "memory.global.entries", path: "/api/memory/global/entries", method: "GET", transport: "http" }),
  memoryReviews: defineEndpoint({ key: "memory.reviews", path: "/api/memory/reviews", method: "GET", transport: "http" }),
  memoryResolve: defineEndpoint({ key: "memory.reviews.resolve", path: "/api/memory/reviews/resolve", method: "POST", transport: "http" }),
  memoryUpdate: defineEndpoint({ key: "memory.update", path: "/api/memory/update", method: "POST", transport: "http" }),
  memoryStatus: defineEndpoint({ key: "memory.status", path: "/api/memory/status", method: "GET", transport: "http" }),
  memoryCancel: defineEndpoint({ key: "memory.cancel", path: "/api/memory/cancel", method: "POST", transport: "http" }),
  memoryFile: defineEndpoint({ key: "memory.file", path: "/api/memory/file", method: "GET", transport: "http" }),
  memoryFileSave: defineEndpoint({ key: "memory.file.save", path: "/api/memory/file", method: "PUT", transport: "http" }),
  memoryFileDelete: defineEndpoint({ key: "memory.file.delete", path: "/api/memory/file", method: "DELETE", transport: "http" }),
  memoryDaily: defineEndpoint({ key: "memory.daily", path: "/api/memory/daily", method: "GET", transport: "http" }),
  memorySearch: defineEndpoint({ key: "memory.search", path: "/api/memory/search", method: "GET", transport: "http" }),
  modelOptions: defineEndpoint({
    key: "model.options",
    path: "/api/model-options",
    method: "GET",
    transport: "ws",
    cache: { ttlMs: 60_000, dedupe: true },
    payload: (agentKey?: string) =>
      compactPayload({ agentKey: String(agentKey || "").trim() }),
  }),
  btwHistory: defineEndpoint<{ chatId: string; sideId: string }>({
    key: "runs.btwHistory",
    path: "/api/btw/history",
    method: "GET",
    transport: "ws",
  }),
  btw: defineEndpoint<BTWStreamParams>({
    key: "runs.btw",
    path: "/api/btw",
    method: "POST",
    transport: "ws",
    payload: buildBTWPayload,
  }),
  send: defineEndpoint<SendUserMessageRequest>({
    key: "mail.send",
    path: "/api/send",
    method: "POST",
    transport: "auto",
    wsBackends: PLATFORM_WS_BACKENDS,
  }),
  query: defineEndpoint<QueryStreamParams>({
    key: "runs.query",
    path: "/api/query",
    method: "POST",
    transport: "ws",
    payload: buildQueryPayload,
  }),
  unread: defineEndpoint({
    key: "chat.unread",
    path: "/api/chat/unread",
    method: "POST",
    transport: "auto",
    wsBackends: PLATFORM_AND_GATEWAY_WS_BACKENDS,
  }),
  read: defineEndpoint({
    key: "chat.read",
    path: "/api/read",
    method: "POST",
    transport: "auto",
    wsBackends: PLATFORM_AND_GATEWAY_WS_BACKENDS,
  }),
  resource: defineEndpoint<{ file: string }, { file: string }>({
    key: "resource.read",
    path: "/api/resource",
    method: "GET",
    transport: "resource",
    payload: ({ file }) => ({ file }),
  }),
  search: defineEndpoint({
    key: "global.search",
    path: "/api/chats/search",
    method: "POST",
    transport: "auto",
    wsBackends: PLATFORM_AND_GATEWAY_WS_BACKENDS,
  }),
  steer: defineEndpoint<SteerParams, Record<string, unknown>>({
    key: "runs.steer",
    path: "/api/steer",
    method: "POST",
    transport: "auto",
    wsBackends: PLATFORM_AND_GATEWAY_WS_BACKENDS,
    payload: buildRunControlPayload,
  }),
  submit: defineEndpoint<RunSubmitParams, Record<string, unknown>>({
    key: "runs.submit",
    path: "/api/submit",
    method: "POST",
    transport: "auto",
    wsBackends: PLATFORM_AND_GATEWAY_WS_BACKENDS,
    payload: buildRunSubmitPayload,
  }),
  terminalStatus: defineEndpoint({
    key: "terminal.status",
    path: "/api/terminal/status",
    method: "POST",
    transport: "ws-stream",
  }),
  terminalStatusDetach: defineEndpoint({
    key: "terminal.status.detach",
    path: "/api/terminal/status/detach",
    method: "POST",
    transport: "ws",
  }),
  terminalWs: defineEndpoint({
    key: "terminal.ws",
    path: "/api/terminal/ws",
    method: "GET",
    transport: "terminal-ws",
  }),
  upload: defineEndpoint({
    key: "upload.file",
    path: "/api/upload",
    method: "POST",
    transport: "http",
  }),
  view: defineEndpoint<import("@/shared/contracts/view").ViewRequest>({
    key: "view.detail",
    path: "/api/view",
    method: "GET",
    transport: "auto",
    wsBackends: PLATFORM_AND_GATEWAY_WS_BACKENDS,
    payload: (params) => ({ ...params }),
  }),
  viewQuery: defineEndpoint<import("@/shared/contracts/view").ViewQueryRequest, import("@/shared/contracts/view").ViewQueryRequest>({
    key: "view.query",
    path: "/api/view/query",
    method: "POST",
    transport: "auto",
    wsBackends: PLATFORM_WS_BACKENDS,
    payload: (params) => params,
  }),
  viewInvoke: defineEndpoint<import("@/shared/contracts/view").ViewActionRequest, import("@/shared/contracts/view").ViewActionRequest>({
    key: "view.invoke", path: "/api/view/invoke", method: "POST", transport: "auto",
    wsBackends: PLATFORM_WS_BACKENDS, payload: params => params,
  }),
  dictationCapabilities: defineEndpoint({
    key: "dictation.capabilities",
    path: "/api/dictation/capabilities",
    method: "GET",
    transport: "http",
  }),
  voiceCapabilities: defineEndpoint({
    key: "voice.capabilities",
    path: "/api/voice/capabilities",
    method: "GET",
    transport: "http",
  }),
});

export type DataEndpointKey = keyof typeof dataEndpoints;
