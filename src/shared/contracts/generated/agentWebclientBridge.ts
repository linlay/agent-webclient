// Generated from src/shared/contracts/agent-webclient-bridge.ts.
// Do not edit this mirror directly.
// sha256:95bdd46549be2c929a6ce85084c30103063abfcc12b9dfa3f57b6824a701ba4e

/**
 * Canonical Desktop <-> Agent WebClient bridge contract.
 *
 * Keep this module self-contained: the generated mirror is consumed by the
 * separately released Agent WebClient bundle and must not depend on Electron.
 */

export const AGENT_WEBCLIENT_BRIDGE_VERSION = 6 as const;
export const AGENT_WEBCLIENT_PLATFORM_FRAME_PORT_TRANSPORT_VERSION = 2 as const;
export const AGENT_WEBCLIENT_PLATFORM_FRAME_PORT_GLOBAL =
  "__AGENT_WEBCLIENT_PLATFORM_FRAME_PORT__" as const;
export const AGENT_WEBCLIENT_WORKPANEL_BRIDGE_GLOBAL =
  "__AGENT_WEBCLIENT_WORKPANEL_BRIDGE__" as const;
// DOM events carry only readiness, the public inventory (null disables collection) and a JSON-encoded report.
export const AGENT_WEBCLIENT_ERROR_READY_EVENT = "desktop:agent-webclient:error:ready";
export const AGENT_WEBCLIENT_ERROR_COLLECTION_EVENT = "desktop:agent-webclient:error:collection";
export const AGENT_WEBCLIENT_ERROR_EVENT = "desktop:agent-webclient:error:report";
export const AGENT_WEBCLIENT_ERROR_ACTIONS = ["navigate", "render", "send-message", "request"] as const;
export const AGENT_WEBCLIENT_ERROR_MAX_ITEMS = 20;
export type AgentWebclientErrorCollection = { buildId: string; files: string[] } | null;
export type AgentWebclientErrorAction = typeof AGENT_WEBCLIENT_ERROR_ACTIONS[number];
export type AgentWebclientErrorReport = {
  schemaVersion: 1;
  webclientBuildId: string;
  kind: "render" | "route" | "error" | "unhandledrejection";
  errorType: string;
  frames: { file: string; line: number; column: number }[];
  breadcrumbs?: AgentWebclientErrorAction[];
};

export const DESKTOP_COMPOSER_PARAMS = ["composerDraft", "composerSkill", "composerUrl", "composerShare", "composerDesktopLink"] as const;
export const SHARED_CONVERSATION_GLOBAL = "__AGENT_WEBCLIENT_SHARED_CONVERSATION__";
export const SHARED_CONVERSATION_CHANNEL = "agent-webclient:shared-conversation:read";
export type SharedConversationContext = {
  title: string;
  turns: { role: "user" | "assistant"; text: string }[][];
};
export type SharedConversationPointer = { chatId: string; chatName: string };
export type SharedConversationFailure = { error: "unavailable" | "too_large" | "failed" | "empty" };
export interface SharedConversationBridge {
  readSharedConversationContext(): Promise<SharedConversationContext | SharedConversationFailure>;
  importSharedConversation(): Promise<SharedConversationPointer | SharedConversationFailure>;
}

// Native share files are read only by the active Main Chat, scoped to the
// Desktop-owned batch and one-shot new Chat identity. No paths cross the bridge.
export const AGENT_WEBCLIENT_NATIVE_SHARE_READ_REQUEST_TYPE = "desktop:native-share:read" as const;
export const AGENT_WEBCLIENT_NATIVE_SHARE_READ_RESPONSE_TYPE = "desktop:native-share:read:response" as const;
export const AGENT_WEBCLIENT_NATIVE_SHARE_CHUNK_BYTES = 1024 * 1024;
export const AGENT_WEBCLIENT_NATIVE_SHARE_MAX_FILES = 16;
export const AGENT_WEBCLIENT_NATIVE_SHARE_MAX_BYTES = 256 * 1024 * 1024;
export type AgentWebclientNativeShareTarget = {
  batchId: string;
  newChat: string;
  agentKey: string;
};
export type AgentWebclientNativeShareFileDescriptor = {
  name: string;
  sizeBytes: number;
  mimeType: string;
};
export type AgentWebclientNativeShareErrorCode =
  | "unsupported_platform" | "invalid_request" | "invalid_batch" | "changed_file"
  | "not_open" | "not_active" | "stale_target" | "incomplete" | "already_completed" | "io_error";
export type AgentWebclientNativeShareReadRequest = AgentWebclientNativeShareTarget & (
  | { operation: "describe" }
  | { operation: "read"; fileIndex: number; offset: number }
  | { operation: "complete" }
);
export type AgentWebclientNativeShareReadResult =
  | { ok: true; batchId: string; files: AgentWebclientNativeShareFileDescriptor[] }
  | { ok: true; dataBase64: string; eof: boolean }
  | { ok: true; completed: true }
  | { ok: false; code: AgentWebclientNativeShareErrorCode; message: string };
// Display identity for read-only UI attribution (chat watermark). Host-only
// read: responses carry id/name only and never credentials or tokens.
export const AGENT_WEBCLIENT_USER_INFO_REQUEST_TYPE = "desktop:agent-webclient:user-info" as const;
export const AGENT_WEBCLIENT_USER_INFO_RESPONSE_TYPE = "desktop:agent-webclient:user-info:response" as const;
export const AGENT_WEBCLIENT_USER_INFO_CHANGED_MESSAGE_TYPE = "desktop:agent-webclient:user-info:changed" as const;
export const AGENT_WEBCLIENT_USER_INFO_MAX_LENGTH = 256 as const;
export type AgentWebclientUserInfo = {
  sub: string;
  name?: string;
};
export function normalizeAgentWebclientUserInfo(value: unknown): AgentWebclientUserInfo | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const sub = typeof record.sub === "string" ? record.sub.trim() : "";
  const name = typeof record.name === "string" ? record.name.trim() : "";
  if (
    !sub || sub.length > AGENT_WEBCLIENT_USER_INFO_MAX_LENGTH ||
    name.length > AGENT_WEBCLIENT_USER_INFO_MAX_LENGTH ||
    /[\u0000-\u001f\u007f]/u.test(sub) || /[\u0000-\u001f\u007f]/u.test(name)
  ) return null;
  return { sub, ...(name ? { name } : {}) };
}
// Appearance has its own version and revision; it is never a navigation or
// Platform Frame Port operation. No wallpaper bytes or filesystem paths cross it.
export const AGENT_WEBCLIENT_APPEARANCE_GLOBAL = "__AGENT_WEBCLIENT_APPEARANCE__" as const;
export const AGENT_WEBCLIENT_APPEARANCE_REQUEST_CHANNEL = "desktop:service-webview:appearance:request" as const;
export const AGENT_WEBCLIENT_APPEARANCE_SNAPSHOT_CHANNEL = "desktop:service-webview:appearance:snapshot" as const;
export const AGENT_WEBCLIENT_APPEARANCE_COLOR_TOKENS = [
  "--bg-base", "--surface", "--surface-strong", "--surface-soft", "--surface-sidebar",
  "--ink", "--ink-soft", "--ink-muted", "--line", "--line-strong",
  "--accent", "--accent-strong", "--accent-soft", "--accent-on",
  "--control-button-bg", "--control-select-bg", "--control-input-bg", "--control-border",
  "--control-hover-bg", "--control-active-bg", "--control-disabled-bg",
  "--control-icon-color", "--control-icon-hover-color", "--control-primary-bg",
  "--control-primary-hover", "--control-primary-active", "--control-popover-bg",
  "--control-tab-strip-bg", "--control-tab-active-bg", "--control-tab-hover-bg",
  "--nav-hover-bg", "--nav-selected-bg", "--nav-selected-text", "--nav-accent-selected-bg",
  "--desktop-overlay-panel-bg", "--sidebar-operation-menu-bg", "--sidebar-operation-menu-border",
  "--modal-mask-bg", "--shell-sidebar-bg", "--shell-content-bg", "--shell-titlebar-bg",
  "--new-chat-surface", "--main-chat-surface"
] as const;
export const AGENT_WEBCLIENT_APPEARANCE_RADIUS_TOKENS = [
  "--control-radius", "--control-radius-sm", "--control-radius-lg", "--overlay-radius"
] as const;
export type AgentWebclientAppearanceToken =
  | typeof AGENT_WEBCLIENT_APPEARANCE_COLOR_TOKENS[number]
  | typeof AGENT_WEBCLIENT_APPEARANCE_RADIUS_TOKENS[number]
  | "--control-disabled-opacity";
export type AgentWebclientAppearanceTokens = Partial<Record<AgentWebclientAppearanceToken, string>>;
export type AgentWebclientAppearanceSnapshot = {
  schemaVersion: "1.1";
  revision: number;
  resolvedTheme: "light" | "dark";
  skinId: string;
  tokens: AgentWebclientAppearanceTokens;
  background: { mode: "host" | "opaque" };
};
export type AgentWebclientAppearanceBridge = {
  readonly version: "1.1";
  getSnapshot(): Promise<AgentWebclientAppearanceSnapshot | null>;
  subscribe(listener: (snapshot: AgentWebclientAppearanceSnapshot | null) => void): () => void;
};

function appearanceRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

// Shared by the ZIP manifest parser and live bridge. Derived values such as
// --accent-rgb are owned by each renderer and are intentionally not transmitted.
export function parseAgentWebclientAppearanceTokens(value: unknown): AgentWebclientAppearanceTokens | null {
  if (!appearanceRecord(value) || Object.keys(value).length >
    AGENT_WEBCLIENT_APPEARANCE_COLOR_TOKENS.length + AGENT_WEBCLIENT_APPEARANCE_RADIUS_TOKENS.length + 1) return null;
  const tokens: AgentWebclientAppearanceTokens = {};
  for (const [key, raw] of Object.entries(value)) {
    if (typeof raw !== "string" || raw.length > 64 || /[\x00-\x1f\x7f]/.test(raw)) return null;
    const color = (AGENT_WEBCLIENT_APPEARANCE_COLOR_TOKENS as readonly string[]).includes(key);
    if (color) {
      const text = raw.trim();
      if (text !== "transparent" && !/^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(text)) {
        const match = /^(rgb|rgba)\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*(0|1|0?\.\d{1,4}))?\s*\)$/.exec(text);
        if (!match || [match[2], match[3], match[4]].some((part) => Number(part) > 255) ||
          (match[1] === "rgba") !== (match[5] !== undefined)) return null;
      }
      tokens[key as AgentWebclientAppearanceToken] = text;
    } else if ((AGENT_WEBCLIENT_APPEARANCE_RADIUS_TOKENS as readonly string[]).includes(key)) {
      if (!/^\d{1,2}px$/.test(raw) || Number.parseInt(raw) > 32) return null;
      tokens[key as AgentWebclientAppearanceToken] = raw;
    } else if (key === "--control-disabled-opacity") {
      if (!/^(0|1|0?\.\d{1,3})$/.test(raw)) return null;
      tokens[key] = raw;
    } else return null;
  }
  return tokens;
}

export function parseAgentWebclientAppearanceSnapshot(value: unknown): AgentWebclientAppearanceSnapshot | null {
  if (!appearanceRecord(value) || value.schemaVersion !== "1.1" ||
    !Number.isSafeInteger(value.revision) || Number(value.revision) < 1 ||
    (value.resolvedTheme !== "light" && value.resolvedTheme !== "dark") ||
    typeof value.skinId !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,95}$/.test(value.skinId) ||
    Object.keys(value).some((key) => !["schemaVersion", "revision", "resolvedTheme", "skinId", "tokens", "background"].includes(key)) ||
    !appearanceRecord(value.background) || Object.keys(value.background).length !== 1 ||
    (value.background.mode !== "host" && value.background.mode !== "opaque")) return null;
  const tokens = parseAgentWebclientAppearanceTokens(value.tokens);
  return tokens ? {
    schemaVersion: "1.1", revision: Number(value.revision), resolvedTheme: value.resolvedTheme,
    skinId: value.skinId, tokens, background: { mode: value.background.mode }
  } : null;
}
export const AGENT_WEBCLIENT_WORKPANEL_RESOURCE_DOWNLOAD_ACTION =
  "workPanel.resource.downloadCurrent" as const;
export const AGENT_WEBCLIENT_WORKPANEL_RESOURCE_DOWNLOAD_VERSION = 1 as const;
export const AGENT_WEBCLIENT_WORKPANEL_PREVIEW_REVIEW_ACTION =
  "workPanel.previewReview.dispatch" as const;
export const AGENT_WEBCLIENT_WORKPANEL_PREVIEW_REVIEW_VERSION = 1 as const;
export const AGENT_WEBCLIENT_WORKPANEL_PREVIEW_REVIEW_PAGE_EVENT =
  "__agentWebclientWorkPanelPreviewReviewEvent" as const;
export const AGENT_WEBCLIENT_WORKPANEL_DOCUMENT_EDIT_MODE_ACTION =
  "workPanel.document.editMode" as const;
export const AGENT_WEBCLIENT_WORKPANEL_DOCUMENT_EDIT_MODE_VERSION = 1 as const;
export const AGENT_WEBCLIENT_WORKPANEL_FILE_LOCATION_ACTION =
  "workPanel.file.revealLine" as const;
export const AGENT_WEBCLIENT_WORKPANEL_FILE_LOCATION_VERSION = 1 as const;
export const AGENT_WEBCLIENT_WORKPANEL_BTW_ACTION =
  "workPanel.btw.dispatch" as const;
export const AGENT_WEBCLIENT_WORKPANEL_BTW_VERSION = 1 as const;
export const AGENT_WEBCLIENT_COMPOSER_DRAFT_ACTION =
  "workPanel.composer.insertDraft" as const;
export const AGENT_WEBCLIENT_COMPOSER_DRAFT_VERSION = 1 as const;
export const AGENT_WEBCLIENT_SELECTION_ACTION =
  "selectionToolbar.execute" as const;
export const AGENT_WEBCLIENT_SELECTION_ACTION_VERSION = 1 as const;
export const AGENT_WEBCLIENT_SELECTION_ACTION_RESULT_PAGE_EVENT =
  "__agentWebclientSelectionActionResult" as const;

export type AgentWebclientSelectionActionId = "add-to-chat" | "ask-in-side-chat";

export function isAgentWebclientSelectionActionId(value: unknown): value is AgentWebclientSelectionActionId {
  return value === "add-to-chat" || value === "ask-in-side-chat";
}

export type AgentWebclientSelectionTargetKind = "message" | "code";

export type AgentWebclientSelectionPoint = {
  x: number;
  y: number;
};

export type AgentWebclientSelectionAction = {
  action: typeof AGENT_WEBCLIENT_SELECTION_ACTION;
  version: typeof AGENT_WEBCLIENT_SELECTION_ACTION_VERSION;
  requestId: string;
  selectionId: string;
  operation: AgentWebclientSelectionActionId;
  targetId: string;
  targetKind: AgentWebclientSelectionTargetKind;
  start: AgentWebclientSelectionPoint;
  end: AgentWebclientSelectionPoint;
};

export type AgentWebclientSelectionActionErrorCode =
  | "stale_selection"
  | "chat_required"
  | "selection_too_large"
  | "surface_not_ready";

export type AgentWebclientSelectionActionResult = {
  version: typeof AGENT_WEBCLIENT_SELECTION_ACTION_VERSION;
  requestId: string;
  ok: boolean;
  code?: AgentWebclientSelectionActionErrorCode;
};

export type AgentWebclientWorkPanelResourceDownloadAction = {
  action: typeof AGENT_WEBCLIENT_WORKPANEL_RESOURCE_DOWNLOAD_ACTION;
  version: typeof AGENT_WEBCLIENT_WORKPANEL_RESOURCE_DOWNLOAD_VERSION;
};

export type AgentWebclientWorkPanelPreviewReviewAction = {
  action: typeof AGENT_WEBCLIENT_WORKPANEL_PREVIEW_REVIEW_ACTION;
  version: typeof AGENT_WEBCLIENT_WORKPANEL_PREVIEW_REVIEW_VERSION;
  requestId: string;
  operation: "capabilities" | "initialize" | "sync" | "export-image";
  enabled?: boolean;
  kind?: "html" | "image";
  annotations?: unknown[];
};

/** Host-owned read-only/edit switch for a text WorkPanel tab. */
export type AgentWebclientWorkPanelDocumentEditModeAction = {
  action: typeof AGENT_WEBCLIENT_WORKPANEL_DOCUMENT_EDIT_MODE_ACTION;
  version: typeof AGENT_WEBCLIENT_WORKPANEL_DOCUMENT_EDIT_MODE_VERSION;
  enabled: boolean;
};

export type AgentWebclientWorkPanelBtwOperation =
  | "copy-latest-answer"
  | "new-branch";

export type AgentWebclientWorkPanelBtwAction = {
  action: typeof AGENT_WEBCLIENT_WORKPANEL_BTW_ACTION;
  version: typeof AGENT_WEBCLIENT_WORKPANEL_BTW_VERSION;
  operation: AgentWebclientWorkPanelBtwOperation;
};

export type WorkPanelFileLocation = { line: number; revision: number };

export type AgentWebclientWorkPanelFileLocationAction = WorkPanelFileLocation & {
  action: typeof AGENT_WEBCLIENT_WORKPANEL_FILE_LOCATION_ACTION;
  version: typeof AGENT_WEBCLIENT_WORKPANEL_FILE_LOCATION_VERSION;
  targetKey: string;
};

export function parseAgentWebclientWorkPanelFileLocationAction(
  value: unknown,
): AgentWebclientWorkPanelFileLocationAction | null {
  if (!value || typeof value !== "object") return null;
  const input = value as Record<string, unknown>;
  if (input.action !== AGENT_WEBCLIENT_WORKPANEL_FILE_LOCATION_ACTION ||
    input.version !== AGENT_WEBCLIENT_WORKPANEL_FILE_LOCATION_VERSION ||
    typeof input.targetKey !== "string" || !input.targetKey.startsWith("file:") ||
    input.targetKey.length > 4096 ||
    typeof input.line !== "number" || !Number.isSafeInteger(input.line) || input.line < 1 ||
    typeof input.revision !== "number" || !Number.isSafeInteger(input.revision) || input.revision < 1 ||
    Object.keys(input).length !== 5) return null;
  return {
    action: input.action,
    version: input.version,
    targetKey: input.targetKey,
    line: input.line,
    revision: input.revision,
  };
}

export type AgentWebclientComposerDraftAction = {
  action: typeof AGENT_WEBCLIENT_COMPOSER_DRAFT_ACTION;
  version: typeof AGENT_WEBCLIENT_COMPOSER_DRAFT_VERSION;
  requestId: string;
  ownerChatId: string;
  text: string;
  attachment?: {
    name: string;
    mimeType: "image/png";
    dataBase64: string;
    sizeBytes: number;
  };
  reviewData: {
    version: 1;
    sourceKind: "workspace-file" | "artifact" | "reference" | "web";
    kind: "html" | "image" | "markdown" | "text" | "code";
    source: {
      fileName: string;
      revision: string;
      relativePath?: string;
      resourceId?: string;
      url?: string;
    };
    annotations: unknown[];
  };
};

export const AGENT_WEBCLIENT_PLATFORM_FRAME_PORT_OPEN_CHANNEL =
  "agentWebclient.platformFramePort.open" as const;
export const AGENT_WEBCLIENT_PLATFORM_FRAME_PORT_SEND_CHANNEL =
  "agentWebclient.platformFramePort.send" as const;
export const AGENT_WEBCLIENT_PLATFORM_FRAME_PORT_CLOSE_CHANNEL =
  "agentWebclient.platformFramePort.close" as const;
export const AGENT_WEBCLIENT_PLATFORM_FRAME_PORT_EVENT_CHANNEL =
  "agentWebclient.platformFramePort.event" as const;
export const AGENT_WEBCLIENT_WORKPANEL_INVOKE_CHANNEL =
  "agentWebclient.workpanel.invoke" as const;

export const AGENT_WEBCLIENT_BRIDGE_ERROR_CODES = [
  "bridge_unavailable",
  "version_mismatch",
  "invalid_request",
  "duplicate_id",
  "connection_unavailable",
  "connection_lost_before_acceptance",
  "capability_denied",
  "surface_unavailable",
  "target_unavailable",
  "unsupported_in_current_view",
  "unsupported_native_surface",
  "unsupported_native_type",
  "local_app_query_failed",
  "local_app_unavailable",
  "unsupported_document_type",
  "document_save_failed",
  "application_launch_failed",
  "seq_expired",
  "replay_required",
  "protocol_error",
  "backpressure",
] as const;

export type AgentWebclientBridgeErrorCode =
  (typeof AGENT_WEBCLIENT_BRIDGE_ERROR_CODES)[number];

export type AgentWebclientSurfaceKind =
  | "agent-chat"
  | "agent-copilot"
  | "agent-overview"
  | "agent-debug"
  | "agent-btw"
  | "agent-project"
  | "agent-management";

export type AgentWebclientSurfaceCapability =
  | "run.query"
  | "run.attach"
  | "run.control"
  | "run.visible.read"
  | "push.subscribe"
  | "workpanel.open"
  | "workpanel.activate"
  | "workpanel.close";

export type AgentWebclientConnectionPhase =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "closing"
  | "closed"
  | "error";

export type AgentWebclientBridgeError = {
  code: AgentWebclientBridgeErrorCode;
  message: string;
  retryable?: boolean;
  details?: Record<string, unknown>;
};

export type AgentWebclientRunOwner =
  { kind: "agent"; agentKey: string };

export type AgentWebclientBridgeFailure = {
  ok: false;
  error: AgentWebclientBridgeError;
};


export type AgentPlatformRequestFrame = {
  /** Link target for native payload IDs. Desktop returns device-qualified stream identities. */
  targetDeviceId?: string;
  frame: "request";
  type: string;
  id: string;
  /** History-read level of /api/chat; omitted reads at the Agent's default.
   * A Run is delivered at its Agent's configured level, so Platform rejects
   * detail on every other frame. */
  detail?: "simple" | "detailed" | "summary";
  payload?: unknown;
};

export type AgentPlatformResponseFrame = {
  frame: "response";
  type?: string;
  id?: string;
  code?: number | string;
  status?: number;
  msg?: string;
  data?: unknown;
};

export type AgentPlatformStreamFrame = {
  frame: "stream";
  id?: string;
  streamId?: string;
  event?: Record<string, unknown>;
  reason?: string;
  lastSeq?: number;
};

export type AgentPlatformPushFrame = {
  frame: "push";
  type?: string;
  payload?: unknown;
  data?: unknown;
  [key: string]: unknown;
};

export type AgentPlatformErrorFrame = {
  frame: "error";
  id?: string;
  type?: string;
  code?: number | string;
  status?: number;
  msg?: string;
  data?: unknown;
};

export type AgentPlatformRealtimeFrame =
  | AgentPlatformRequestFrame
  | AgentPlatformResponseFrame
  | AgentPlatformStreamFrame
  | AgentPlatformPushFrame
  | AgentPlatformErrorFrame;

export type DesktopPlatformConnectionState = {
  phase: "connecting" | "connected" | "reconnecting" | "closed";
  logicalGeneration: number;
  physicalGeneration: number;
  reconnectCount: number;
  retryable: boolean;
  physicalSessionId?: string;
  lastInboundAt?: number;
  lastHeartbeatAt?: number;
  error?: { code: string; message: string };
};

export type DesktopPlatformSessionClose = {
  reason: "surface_inactive" | "disposed" | "identity_invalidated" | "protocol_mismatch" | "app_shutdown";
  error?: { code: string; message: string };
};

export type AgentWebclientPlatformFramePortEvent =
  | { sessionId: string; type: "frame"; frame: AgentPlatformRealtimeFrame }
  | { sessionId: string; type: "state"; state: DesktopPlatformConnectionState }
  | { sessionId: string; type: "close"; event: DesktopPlatformSessionClose };

export type AgentWebclientPlatformFramePortOpenInput = { sessionId: string };
export type AgentWebclientPlatformFramePortSendInput = {
  sessionId: string;
  frame: AgentPlatformRequestFrame;
};
export type AgentWebclientPlatformFramePortCloseInput = {
  sessionId: string;
  reason?: "surface_inactive" | "disposed";
};

export type DesktopPlatformSession = {
  send(frame: AgentPlatformRequestFrame): void;
  close(reason?: "surface_inactive" | "disposed"): void;
  onFrame(listener: (frame: Exclude<AgentPlatformRealtimeFrame, AgentPlatformRequestFrame>) => void): () => void;
  onState(listener: (state: DesktopPlatformConnectionState) => void): () => void;
  onClose(listener: (event: DesktopPlatformSessionClose) => void): () => void;
};

export type DesktopPlatformFramePort = {
  readonly transportVersion: typeof AGENT_WEBCLIENT_PLATFORM_FRAME_PORT_TRANSPORT_VERSION;
  createSession(): DesktopPlatformSession;
};

export type WorkPanelChatContext = { agentKey: string; chatId: string };
export type WorkPanelBTWContext = WorkPanelChatContext & {
  btwId?: string;
  instanceId?: string;
};
export type WorkPanelSourceContext = WorkPanelChatContext & {
  btwId?: string;
  publishId: string;
  sourceId: string;
};
export type WorkPanelViewContext = { chatId: string; runId: string; sourceId: string; viewIndex: string };
export type WorkPanelPlanningContext = { chatId: string; planningId: string };
export type WorkPanelArtifactContext = WorkPanelChatContext & { artifactId: string; relativePath?: string };
export type WorkPanelReferenceContext = WorkPanelChatContext & { referenceId: string; relativePath?: string };
export type WorkPanelFileContext = { agentKey: string; path: string };
export type WorkPanelProjectContext = {
  agentKey: string;
  chatId?: string;
  runId?: string;
  path?: string;
};
export type WorkPanelFileDiffContext = WorkPanelChatContext & { runId: string; path: string };
export type WorkPanelAgentContext = { agentKey: string; chatId?: string };
export type WorkPanelSkillContext = { id: string };
export type WorkPanelTerminalContext = { agentKey: string; terminalKey?: string };

export type WorkPanelContext =
  | WorkPanelChatContext
  | WorkPanelBTWContext
  | WorkPanelSourceContext
  | WorkPanelPlanningContext
  | WorkPanelArtifactContext
  | WorkPanelReferenceContext
  | WorkPanelFileContext
  | WorkPanelProjectContext
  | WorkPanelFileDiffContext
  | WorkPanelAgentContext
  | WorkPanelSkillContext
  | WorkPanelTerminalContext;

export type WorkPanelWebclientModule =
  | "overview"
  | "debug"
  | "btw"
  | "source"
  | "project"
  | "file-diff"
  | "artifact"
  | "reference"
  | "file"
  | "planning"
  | "view"
  | "agent"
  | "copilot"
  | "skill"
  | "terminal";

type WorkPanelWebclientDescriptorBase = {
  kind: "webclient";
  route: string;
  title?: string;
  pinned?: boolean;
  closable?: boolean;
};

export type WorkPanelWebclientDescriptor = WorkPanelWebclientDescriptorBase & (
  | { module: "overview" | "debug"; context: WorkPanelChatContext }
  | { module: "btw"; context: WorkPanelBTWContext }
  | { module: "source"; context: WorkPanelSourceContext }
  | { module: "project"; context: WorkPanelProjectContext }
  | { module: "file-diff"; context: WorkPanelFileDiffContext }
  | { module: "artifact"; context: WorkPanelArtifactContext }
  | { module: "reference"; context: WorkPanelReferenceContext }
  | { module: "file"; context: WorkPanelFileContext }
  | { module: "planning"; context: WorkPanelPlanningContext }
  | { module: "view"; context: WorkPanelViewContext }
  | { module: "agent" | "copilot"; context: WorkPanelAgentContext }
  | { module: "skill"; context: WorkPanelSkillContext }
  | { module: "terminal"; context: WorkPanelTerminalContext }
);

export type WorkPanelItemDescriptor =
  | WorkPanelWebclientDescriptor
  | {
      kind: "native";
      surfaceKey: string;
      context: Record<string, string | number | boolean>;
      title?: string;
      pinned?: boolean;
      closable?: boolean;
    }
  | {
      kind: "web";
      url: string;
      title?: string;
      pinned?: boolean;
      closable?: boolean;
    }
  | {
      kind: "webapp-ref";
      webappId: string;
      title: string;
      pinned?: boolean;
      closable?: boolean;
    }
  | {
      kind: "local-file";
      handleId: string;
      fileName: string;
      previewKind: "html" | "pdf" | "office" | "image" | "text" | "audio" | "video" | "unsupported";
      chatRelativePath?: string;
      uploadChatId?: string;
      reviewKind?: "html" | "image";
      workspaceRelativePath?: string;
      reviewRevision?: string;
      title?: string;
      pinned?: boolean;
      closable?: boolean;
    };

export type WorkPanelItem = {
  itemId: string;
  stableKey: string;
  descriptor: WorkPanelItemDescriptor;
  fileLocation?: WorkPanelFileLocation;
  title: string;
  closable: boolean;
  pinned: boolean;
  createdAt: number;
};

export type WorkPanelWorkspace = {
  workspaceId: string;
  ownerChatId: string;
  items: WorkPanelItem[];
  activeItemId: string | null;
};

export type WorkPanelOpenItemInput = {
  version: typeof AGENT_WEBCLIENT_BRIDGE_VERSION;
  descriptor: WorkPanelItemDescriptor;
};

export type WorkPanelOpenResourceInput = {
  version: typeof AGENT_WEBCLIENT_BRIDGE_VERSION;
  profile: "artifact" | "reference";
  agentKey: string;
  chatId: string;
  resourceId: string;
  relativePath: string;
  title?: string;
};

export type WorkPanelOpenResourceResult =
  | {
      ok: true;
      workspaceId: string;
      itemId: string;
      renderer: "native-image";
    }
  | AgentWebclientBridgeFailure;

export const AGENT_WEBCLIENT_HTML_DRAFT_MAX_BYTES = 4 * 1024 * 1024;
export const AGENT_WEBCLIENT_HTML_DRAFT_MAX_NAME_CHARS = 96;

export type WorkPanelHtmlDraftSource = {
  kind: "html-draft"; agentKey: string; chatId: string;
  name: string; sha256: string; html: string;
};

export type WorkPanelDocumentSource =
  | WorkPanelHtmlDraftSource
  | { kind: "workspace-file"; agentKey: string; path: string }
  | {
      kind: "artifact" | "reference";
      agentKey: string;
      chatId: string;
      resourceId: string;
      relativePath: string;
    };

export type WorkPanelOpenDocumentInput = {
  version: typeof AGENT_WEBCLIENT_BRIDGE_VERSION;
  source: WorkPanelDocumentSource;
  title?: string;
};

export type WorkPanelOpenDocumentResult =
  | {
      ok: true;
      workspaceId: string;
      itemId: string;
      renderer: "native-html" | "native-image" | "native-office";
    }
  | AgentWebclientBridgeFailure;

/** Display-only projection. Application paths and launch arguments remain in Main. */
export type WorkPanelLocalApplication = {
  id: string;
  name: string;
  isDefault: boolean;
  iconDataUrl?: string;
};

export type WorkPanelDocumentOpenOptionsInput = {
  version: typeof AGENT_WEBCLIENT_BRIDGE_VERSION;
  source: WorkPanelDocumentSource;
};

export type WorkPanelDocumentOpenOptionsResult =
  | { ok: true; applications: WorkPanelLocalApplication[] }
  | AgentWebclientBridgeFailure;

export type WorkPanelDocumentPreviewOfficeResult =
  | { ok: true; url: string }
  | AgentWebclientBridgeFailure;

/** Limit per user turn, shared by the picker and composer. */
export const MAX_SPACE_REFERENCES = 8;

/** Selected by the Desktop host, never a grant. No path, content or credentials. */
export type WorkPanelSpaceDocument = { id: string; name: string; location: string; editable: boolean };
export type WorkPanelSpaceDocumentResult =
  | { ok: true; document?: WorkPanelSpaceDocument; documents?: WorkPanelSpaceDocument[] }
  | AgentWebclientBridgeFailure;

export type WorkPanelDocumentOpenCopyInput = WorkPanelDocumentOpenOptionsInput & {
  applicationId: string;
};

export type WorkPanelDocumentOpenCopyResult =
  | { ok: true; status: "cancelled" | "launch-requested" }
  | AgentWebclientBridgeFailure;

export type WorkPanelItemTargetInput = {
  version: typeof AGENT_WEBCLIENT_BRIDGE_VERSION;
  itemId: string;
};

export type WorkPanelBridgeResult =
  | { ok: true; workspaceId: string; item?: WorkPanelItem; state?: WorkPanelWorkspace }
  | AgentWebclientBridgeFailure;

export type WorkPanelCapability =
  | "workpanel.space.pick-document"
  | "workpanel.view"
  | "workpanel.open"
  | "workpanel.document.open-draft-html"
  | "workpanel.document.open-local"
  | "workpanel.document.open-local-direct"
  | "workpanel.document.preview-office"
  | "workpanel.activate"
  | "workpanel.close";

export type WorkPanelCapabilityResult =
  | { ok: true; capabilities: WorkPanelCapability[] }
  | AgentWebclientBridgeFailure;

export type AgentWebclientWorkPanelBridge = {
  getCapabilities(): Promise<WorkPanelCapabilityResult>;
  pickSpaceDocument?(): Promise<WorkPanelSpaceDocumentResult>;
  /** No guest-supplied targets. On cancellation neither result field is returned. */
  pickSpaceDocuments?(): Promise<WorkPanelSpaceDocumentResult>;
  /** Open the referenced node in the host's read-only viewer. Never returns document contents. */
  openSpaceDocument?(input: { referenceId: string; title?: string }): Promise<WorkPanelBridgeResult>;
  getDocumentOpenOptions?(input: WorkPanelDocumentOpenOptionsInput): Promise<WorkPanelDocumentOpenOptionsResult>;
  /** Opaque local viewer URL for the registered Office document. No path or document bytes cross this bridge. */
  previewDocumentOffice?(input: WorkPanelDocumentOpenOptionsInput): Promise<WorkPanelDocumentPreviewOfficeResult>;
  openDocumentCopy?(input: WorkPanelDocumentOpenCopyInput): Promise<WorkPanelDocumentOpenCopyResult>;
  /** Opens a local original directly; remote resources use a host-owned cache without a save dialog. */
  openDocumentInLocalApp?(input: WorkPanelDocumentOpenCopyInput): Promise<WorkPanelDocumentOpenCopyResult>;
  openDocument(input: WorkPanelOpenDocumentInput): Promise<WorkPanelOpenDocumentResult>;
  openResource(input: WorkPanelOpenResourceInput): Promise<WorkPanelOpenResourceResult>;
  openItem(input: WorkPanelOpenItemInput): Promise<WorkPanelBridgeResult>;
  activateItem(input: WorkPanelItemTargetInput): Promise<WorkPanelBridgeResult>;
  closeItem(input: WorkPanelItemTargetInput): Promise<WorkPanelBridgeResult>;
};

export function isAgentWebclientBridgeVersion(
  value: unknown,
): value is typeof AGENT_WEBCLIENT_BRIDGE_VERSION {
  return value === AGENT_WEBCLIENT_BRIDGE_VERSION;
}

export function isPlainBridgeRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function isAgentWebclientSurfaceKind(value: unknown): value is AgentWebclientSurfaceKind {
  return [
    "agent-chat",
    "agent-copilot",
    "agent-overview",
    "agent-debug",
    "agent-btw",
    "agent-project",
    "agent-management",
  ].includes(String(value));
}
// Connector authorization is independent of WorkPanel and Platform Frame Port versions.
export const CONNECTOR_AUTH_BROWSER_GLOBAL = "__AGENT_WEBCLIENT_CONNECTOR_AUTH_BROWSER__";
export const CONNECTOR_AUTH_BROWSER_CHANNEL = "connectorAuth.browser";
export const CONNECTOR_AUTH_BROWSER_EVENT = "connectorAuth.browser.event";
export const CONNECTOR_AUTH_BROWSER_HOST_EVENT = "connectorAuth.browser.host";
export const CONNECTOR_AUTH_BROWSER_HOST_CLOSE = "connectorAuth.browser.hostClose";
export interface ConnectorAuthBrowserIdentity { connectorId: string; sessionId: string; }
export interface ConnectorAuthBrowserBridge {
  readonly version: 1;
  open(input: ConnectorAuthBrowserIdentity): Promise<void>;
  close(input: ConnectorAuthBrowserIdentity): Promise<void>;
  subscribe(listener: (event: ConnectorAuthBrowserIdentity) => void): () => void;
}
export interface ConnectorAuthBrowserDialog extends ConnectorAuthBrowserIdentity {
  dialogId: string;
  url: string;
  partition: string;
}

// A small, closed SVG grammar shared by the installer, preload and WebClient.
// Consume the entire input and rebuild tags. No generic XML, text, entities,
// CSS, external references, event handlers or arbitrary animation targets.
export const COMPOSER_DECORATION_SLOTS = ["composer.top", "composer.topRight", "composer.bottomLeft"] as const;
export const COMPOSER_SVG_BYTES = 32768;
export function isComposerDecoration(slot: string) {
  return (COMPOSER_DECORATION_SLOTS as readonly string[]).includes(slot);
}
const decorationGeometry: Record<string, readonly string[]> = {
  path: ["d"], circle: ["cx", "cy", "r"], ellipse: ["cx", "cy", "rx", "ry"],
  rect: ["x", "y", "width", "height", "rx", "ry"], g: []
};
const decorationPaint = ["fill", "stroke", "stroke-width", "stroke-linecap", "opacity", "fill-opacity", "stroke-opacity"];
function decorationNumber(value: string, min = -4096, max = 4096) {
  return /^-?(?:\d{1,4}(?:\.\d{1,5})?|\.\d{1,5})$/.test(value) && Number(value) >= min && Number(value) <= max;
}
function decorationAttribute(key: string, value: string) {
  switch (key) {
    case "xmlns": return value === "http://www.w3.org/2000/svg";
    case "viewBox": {
      const parts = value.split(" ");
      return parts.length === 4 && parts.every((n, i) => i < 2 ? decorationNumber(n) : decorationNumber(n, 1, 2048));
    }
    case "preserveAspectRatio": return /^(none|x(Min|Mid|Max)Y(Min|Mid|Max) meet)$/.test(value);
    case "d": return value.length <= 4096 && /^[Mm][MmLlHhVvCcSsQqTtAaZz0-9., \-]+$/.test(value) && !/\d{6}/.test(value);
    case "id": return /^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(value);
    case "fill": case "stroke": case "stop-color":
      return /^(none|#[\da-fA-F]{3}(?:[\da-fA-F]{3})?|url\(#[A-Za-z][A-Za-z0-9_-]{0,31}\))$/.test(value);
    case "clip-path": return /^url\(#[A-Za-z][A-Za-z0-9_-]{0,31}\)$/.test(value);
    case "stroke-linecap": return /^(round|butt|square)$/.test(value);
    case "opacity": case "fill-opacity": case "stroke-opacity": case "stop-opacity": case "offset":
      return decorationNumber(value, 0, 1);
    case "r": case "rx": case "ry": case "width": case "height": case "stroke-width":
      return decorationNumber(value, 0);
    default: return decorationNumber(value);
  }
}
function validDecorationMotion(tag: string, attrs: Record<string, string>) {
  const { attributeName, type, values, dur, begin = "0s", repeatCount } = attrs;
  if (!dur?.endsWith("s") || !decorationNumber(dur.slice(0, -1), 0.5, 120) ||
      !begin.endsWith("s") || !decorationNumber(begin.slice(0, -1), -120, 120) ||
      (repeatCount !== undefined && repeatCount !== "indefinite")) return false;
  const transform = tag === "animateTransform";
  if (transform ? attributeName !== "transform" || !["translate", "rotate", "scale"].includes(type)
    : !["opacity", "cx", "cy", "x", "y"].includes(attributeName)) return false;
  const frames = values?.split(";");
  if (!frames || frames.length < 2 || frames.length > 16) return false;
  const arity = frames[0].split(" ").length;
  if (arity !== 1 && !(transform && arity === (type === "rotate" ? 3 : 2))) return false;
  return frames.every(frame => {
    const numbers = frame.split(" ");
    return numbers.length === arity && numbers.every(n => attributeName === "opacity" ? decorationNumber(n, 0, 1)
      : type === "scale" ? decorationNumber(n, -8, 8) : decorationNumber(n));
  });
}

export function parseComposerDecorationSvg(source: string, still = false): string | null {
  if (!source || source.length > COMPOSER_SVG_BYTES || /[^\x20-\x7e\t\n\r]|[&!?]/.test(source)) return null;
  const start = /<([a-zA-Z]+)/y, attr = /\s+([a-zA-Z0-9-]+)="([^"<>]*)"/y, end = /\s*(\/?)>/y;
  const stack: string[] = [], output: string[] = [];
  let cursor = 0, nodes = 0, animations = 0;
  while (cursor < source.length) {
    if (/\s/.test(source[cursor])) { cursor++; continue; }
    const parent = stack.at(-1);
    if (parent && source.startsWith("</" + parent + ">", cursor)) {
      stack.pop(); output.push("</" + parent + ">"); cursor += parent.length + 3; continue;
    }
    start.lastIndex = cursor;
    const name = start.exec(source)?.[1];
    if (!name || ++nodes > 384 || stack.length >= 10) return null;
    const motion = name === "animate" || name === "animateTransform";
    let keys: string[];
    if (!parent) {
      if (nodes !== 1 || name !== "svg") return null;
      keys = ["xmlns", "viewBox", "preserveAspectRatio"];
    } else if (name === "defs" && parent === "svg") keys = [];
    else if (name === "clipPath" && parent === "defs") keys = ["id"];
    else if (name === "linearGradient" && parent === "defs") keys = ["id", "x1", "y1", "x2", "y2"];
    else if (name === "radialGradient" && parent === "defs") keys = ["id", "cx", "cy", "r"];
    else if (name === "stop" && (parent === "linearGradient" || parent === "radialGradient")) keys = ["offset", "stop-color", "stop-opacity"];
    else if (motion && Object.hasOwn(decorationGeometry, parent)) {
      if (++animations > 40) return null;
      keys = ["attributeName", "values", "dur", "begin", "repeatCount"];
      if (name === "animateTransform") keys.push("type");
    } else if (Object.hasOwn(decorationGeometry, name) && (parent === "svg" || parent === "g" || (parent === "clipPath" && name !== "g"))) {
      keys = [...decorationGeometry[name], ...decorationPaint];
      if (name === "g") keys.push("clip-path");
    } else return null;
    const attrs: Record<string, string> = Object.create(null);
    cursor = start.lastIndex;
    for (;;) {
      attr.lastIndex = cursor;
      const match = attr.exec(source);
      if (!match) break;
      const [, key, value] = match;
      if (!keys.includes(key) || key in attrs || (!motion && !decorationAttribute(key, value))) return null;
      attrs[key] = value;
      cursor = attr.lastIndex;
    }
    end.lastIndex = cursor;
    const finish = end.exec(source);
    if (!finish || (name === "svg" && (!attrs.xmlns || !attrs.viewBox || finish[1]))) return null;
    cursor = end.lastIndex;
    if (motion) {
      if (!finish[1] || !validDecorationMotion(name, attrs)) return null;
      if (still) continue;
    }
    if (!finish[1]) stack.push(name);
    output.push("<" + name + Object.entries(attrs).map(([k, v]) => ' ' + k + '="' + v + '"').join("") + finish[1] + ">");
  }
  return nodes && !stack.length ? output.join("") : null;
}
export const COMPOSER_SVG_PREFIX = "data:image/svg+xml;base64,";
export function composerDecorationDataUrl(value: unknown, still = false): string | null {
  if (typeof value !== "string" || !value.startsWith(COMPOSER_SVG_PREFIX) ||
      value.length > COMPOSER_SVG_PREFIX.length + Math.ceil(COMPOSER_SVG_BYTES / 3) * 4) return null;
  try {
    const svg = parseComposerDecorationSvg(atob(value.slice(COMPOSER_SVG_PREFIX.length)), still);
    return svg ? COMPOSER_SVG_PREFIX + btoa(svg) : null;
  } catch { return null; }
}

// Appearance 1.1 transfers metadata separately from on-demand image bytes.
// Only current trusted documents may read the active skin resources.
export const SKIN_VISUAL_SLOTS = [
  ...COMPOSER_DECORATION_SLOTS,
  "composer.particle",
  "navigation.search", "navigation.back", "navigation.forward", "navigation.sidebar_left", "navigation.sidebar_right",
  "navigation.refresh", "navigation.more_actions", "entry.kanban", "entry.automation",
  "entry.chat", "entry.project", "entry.website", "chat.send", "chat.stop", "chat.attach", "chat.expand", "chat.collapse", "chat.voice",
  "heading.pinned.zh-CN", "heading.pinned.en-US",
  "heading.work.zh-CN", "heading.work.en-US",
  "heading.chats.zh-CN", "heading.projects.zh-CN", "heading.websites.zh-CN",
  "heading.chats.en-US", "heading.projects.en-US", "heading.websites.en-US"
] as const;
export type SkinVisualSlot = typeof SKIN_VISUAL_SLOTS[number];
export type SkinVisualStyles = {
  unread?: string; unreadText?: string; pending?: string; pendingText?: string;
  unreadShape?: "circle" | "heart";
  /** Optional 3–64 polygon vertices in percentage coordinates; overrides unreadShape. */
  unreadOutline?: [number, number][];
  badgeShape?: "round" | "pill";
  headingStyle?: "default" | "rounded";
  /** Client-drawn artwork. Packages never supply executable SVG. */
  sendIcon?: "plane" | "kite" | "rocket";
};
export type SkinVisuals = { images: Partial<Record<SkinVisualSlot, string>>; styles: SkinVisualStyles };
export const SKIN_VISUAL_LIMITS = { assetBytes: 256 * 1024, totalBytes: 4 * 1024 * 1024, maxDimension: 1024 } as const;
function isDiscardedSkinVisualSlot(key: string) {
  return key === "chat.screenshot" || key === "entry.new_chat" || key === "entry.new_project" || key.startsWith("agent.");
}
// Only allow the original, exact PNG references in archives. They never become runtime resources.
export function discardedSkinPackageResources(value: unknown, validatePath: (path: unknown) => string): string[] {
  if (!appearanceRecord(value) || !appearanceRecord(value.variants)) return [];
  const paths = new Set<string>();
  for (const mode of ["light", "dark"]) {
    const variant = value.variants[mode];
    if (!appearanceRecord(variant) || !appearanceRecord(variant.visuals) || !appearanceRecord(variant.visuals.images)) continue;
    for (const [slot, raw] of Object.entries(variant.visuals.images)) {
      if (!isDiscardedSkinVisualSlot(slot)) continue;
      try {
        const path = validatePath(raw);
        if (/\.png$/i.test(path)) paths.add(path);
      } catch { /* Invalid ignored fields cannot authorize any archive entry. */ }
    }
  }
  return [...paths];
}
export function parseSkinVisuals(value: unknown, parseImage: (value: unknown, slot: SkinVisualSlot) => string | null): SkinVisuals | null {
  if (!appearanceRecord(value) || Object.keys(value).some(key => !["images", "styles"].includes(key))) return null;
  const images = value.images ?? {}, styles = value.styles ?? {};
  if (!appearanceRecord(images) || !appearanceRecord(styles) || Object.keys(images).filter(key => !isDiscardedSkinVisualSlot(key)).length > SKIN_VISUAL_SLOTS.length) return null;
  const result: SkinVisuals = { images: {}, styles: {} };
  for (const [key, raw] of Object.entries(images)) {
    // Discard legacy declarations before reading or validating any image.
    if (isDiscardedSkinVisualSlot(key)) continue;
    if (!(SKIN_VISUAL_SLOTS as readonly string[]).includes(key)) return null;
    const image = parseImage(raw, key as SkinVisualSlot);
    if (!image) return null;
    result.images[key as SkinVisualSlot] = image;
  }
  for (const [key, raw] of Object.entries(styles)) {
    if (["unread", "unreadText", "pending", "pendingText"].includes(key)) {
      const color = parseAgentWebclientAppearanceTokens({ "--accent": raw })?.["--accent"];
      // Indicators must remain visible; alpha/transparent are intentionally excluded.
      if (!color || !/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(color)) return null;
      result.styles[key as "unread"] = color;
    } else if (key === "unreadShape" && typeof raw === "string" && ["circle", "heart"].includes(raw)) result.styles.unreadShape = raw as "circle" | "heart";
    else if (key === "unreadOutline") {
      if (!Array.isArray(raw) || raw.length < 3 || raw.length > 64 || raw.some(point =>
        !Array.isArray(point) || point.length !== 2 || point.some(n => typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 100))) return null;
      result.styles.unreadOutline = raw.map(point => [point[0], point[1]]);
    }
    else if (key === "badgeShape" && typeof raw === "string" && ["round", "pill"].includes(raw)) result.styles.badgeShape = raw as "round" | "pill";
    else if (key === "headingStyle" && typeof raw === "string" && ["default", "rounded"].includes(raw)) result.styles.headingStyle = raw as "default" | "rounded";
    else if (key === "sendIcon" && (raw === "plane" || raw === "kite" || raw === "rocket")) result.styles.sendIcon = raw;
    else return null;
  }
  return result;
}
export function skinVisualStyleVariables(styles: SkinVisualStyles): Record<string, string> {
  const result: Record<string, string> = {};
  for (const key of ["unread", "unreadText", "pending", "pendingText"] as const) {
    if (styles[key]) result[`--skin-${key.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)}`] = styles[key]!;
  }
  if (styles.badgeShape) result["--skin-badge-radius"] = styles.badgeShape === "pill" ? "6px" : "999px";
  if (styles.badgeShape) result["--skin-badge-padding"] = "3px";
  if (styles.headingStyle === "rounded") result["--skin-heading-font"] = 'ui-rounded, "Arial Rounded MT Bold", system-ui, sans-serif';
  if (styles.unreadShape) result["--skin-unread-clip"] = styles.unreadShape === "heart"
    ? "polygon(50% 95%, 5% 48%, 0% 25%, 12% 8%, 30% 5%, 50% 23%, 70% 5%, 88% 8%, 100% 25%, 95% 48%)" : "none";
  if (styles.unreadOutline) result["--skin-unread-clip"] = `polygon(${styles.unreadOutline.map(([x, y]) => `${x}% ${y}%`).join(", ")})`;
  return result;
}
export const AGENT_WEBCLIENT_VISUALS_GLOBAL = "__AGENT_WEBCLIENT_VISUALS__" as const;
export const AGENT_WEBCLIENT_VISUALS_CHANNEL = "desktop:service-webview:visuals" as const;
export const AGENT_WEBCLIENT_VISUAL_ASSET_CHANNEL = "desktop:service-webview:visual-asset" as const;
export type AgentWebclientVisualSnapshot = { schemaVersion: "1.1"; revision: number; resourceSet: string; visuals: SkinVisuals };
export type AgentWebclientVisualBridge = {
  readonly version: "1.1";
  getSnapshot(): Promise<AgentWebclientVisualSnapshot | null>;
  subscribe(listener: (value: AgentWebclientVisualSnapshot | null) => void): () => void;
  getAsset(resourceSet: string, slot: SkinVisualSlot): Promise<string | null>;
};
export function parseAgentWebclientVisualSnapshot(value: unknown): AgentWebclientVisualSnapshot | null {
  if (!appearanceRecord(value) || value.schemaVersion !== "1.1" || !Number.isSafeInteger(value.revision) || Number(value.revision) < 1 ||
    typeof value.resourceSet !== "string" || !/^[a-f\d-]{36}$/i.test(value.resourceSet) ||
    Object.keys(value).some(key => !["schemaVersion", "revision", "resourceSet", "visuals"].includes(key))) return null;
  const visuals = parseSkinVisuals(value.visuals, raw => typeof raw === "string" && (SKIN_VISUAL_SLOTS as readonly string[]).includes(raw) ? raw : null);
  if (!visuals || Object.entries(visuals.images).some(([slot, id]) => slot !== id)) return null;
  return { schemaVersion: "1.1", revision: Number(value.revision), resourceSet: value.resourceSet, visuals };
}
export function isSkinVisualDataUrl(value: unknown, slot?: string): value is string {
  if (slot && isComposerDecoration(slot)) return typeof value === "string" && composerDecorationDataUrl(value) === value;
  if (typeof value !== "string" || value.length > Math.ceil(SKIN_VISUAL_LIMITS.assetBytes / 3) * 4 + 22 ||
    (value.length - 22) % 4 !== 0 || !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(value)) return false;
  try {
    // Inspect the PNG header before an image element can allocate a bitmap.
    const header = atob(value.slice(22, 66));
    if (header.length < 33 || header.slice(12, 16) !== "IHDR") return false;
    const integer = (offset: number) => [0, 1, 2, 3].reduce((total, index) => total * 256 + header.charCodeAt(offset + index), 0);
    const width = integer(16), height = integer(20);
    return integer(8) === 13 && width > 0 && height > 0 && width <= SKIN_VISUAL_LIMITS.maxDimension && height <= SKIN_VISUAL_LIMITS.maxDimension;
  } catch { return false; }
}
// Presentation-only state for the Desktop controls above Main Chat. This is
// independent of business navigation, appearance and Platform transport.
export const AGENT_WEBCLIENT_HEADER_LAYOUT_GLOBAL = "__AGENT_WEBCLIENT_HEADER_LAYOUT__" as const;
export const AGENT_WEBCLIENT_HEADER_LAYOUT_REQUEST_CHANNEL = "desktop:service-webview:header-layout:request" as const;
export const AGENT_WEBCLIENT_HEADER_LAYOUT_SNAPSHOT_CHANNEL = "desktop:service-webview:header-layout:snapshot" as const;
export type AgentWebclientHeaderLayout = {
  sidebarCollapsed: boolean;
  headerLeftInset: number;
  /** Live only. The original Main Chat is presented over its WorkPanel. */
  floatingChat?: "compact" | "expanded";
};
export type AgentWebclientHeaderLayoutSnapshot = AgentWebclientHeaderLayout & { schemaVersion: "1.0"; revision: number };
export type AgentWebclientHeaderLayoutBridge = {
  version: "1.0";
  getSnapshot(): AgentWebclientHeaderLayoutSnapshot | null;
  subscribe(listener: (snapshot: AgentWebclientHeaderLayoutSnapshot | null) => void): () => void;
};
export function parseAgentWebclientHeaderLayoutSnapshot(value: unknown): AgentWebclientHeaderLayoutSnapshot | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  const floating = Object.hasOwn(data, "floatingChat");
  if (Object.keys(data).length !== (floating ? 5 : 4) || data.schemaVersion !== "1.0" ||
    !Number.isSafeInteger(data.revision) || Number(data.revision) < 0 ||
    typeof data.sidebarCollapsed !== "boolean" || !Number.isSafeInteger(data.headerLeftInset) ||
    Number(data.headerLeftInset) < 0 || Number(data.headerLeftInset) > 256 ||
    (!data.sidebarCollapsed && data.headerLeftInset !== 0)) return null;
  const snapshot: AgentWebclientHeaderLayoutSnapshot = {
    schemaVersion: "1.0", revision: Number(data.revision), sidebarCollapsed: data.sidebarCollapsed,
    headerLeftInset: Number(data.headerLeftInset),
  };
  if (floating) {
    if (data.headerLeftInset !== 0 || (data.floatingChat !== "compact" && data.floatingChat !== "expanded")) return null;
    snapshot.floatingChat = data.floatingChat;
  }
  return snapshot;
}
export function readAgentWebclientHeaderLayoutBootstrap(search: string): AgentWebclientHeaderLayout | null {
  const query = new URLSearchParams(search);
  if (query.getAll("desktopSidebarCollapsed").length !== 1 || query.getAll("desktopHeaderLeftInset").length !== 1) return null;
  const collapsed = query.get("desktopSidebarCollapsed");
  const inset = query.get("desktopHeaderLeftInset") ?? "";
  if ((collapsed !== "0" && collapsed !== "1") || !/^\d{1,3}$/.test(inset)) return null;
  const snapshot = parseAgentWebclientHeaderLayoutSnapshot({ schemaVersion: "1.0", revision: 0,
    sidebarCollapsed: collapsed === "1", headerLeftInset: Number(inset) });
  return snapshot ? { sidebarCollapsed: snapshot.sidebarCollapsed, headerLeftInset: snapshot.headerLeftInset } : null;
}

// Independent native export capability; pages exchange identities and opaque leases, never paths.
// A single physical click in the active Desktop main Chat can preview its literal host file link.
export const HOST_FILE_LINK_GLOBAL = "__AGENT_WEBCLIENT_HOST_FILE_LINK__" as const;
export const HOST_FILE_LINK_CHANNEL = "chatWorkPanel.openClickedHostFile" as const;
export interface HostFileLinkBridge {
  open(href: string, chatId: string, agentKey: string): Promise<boolean>;
}

export const ARTIFACT_DRAG_GLOBAL = "__AGENT_WEBCLIENT_ARTIFACT_DRAG__" as const;
export const ARTIFACT_DRAG_PREPARE_CHANNEL = "artifacts.drag.prepare" as const;
export const ARTIFACT_DRAG_START_CHANNEL = "artifacts.drag.start" as const;
export type ArtifactDragIdentity = { chatId: string; artifactId?: string; runId?: string; relativePath?: string };
export type ArtifactDragPreparation = { ok: true; token: string; expiresAt: number } | { ok: false };
export interface ArtifactDragBridge {
  readonly version: 1;
  prepare(input: ArtifactDragIdentity): Promise<ArtifactDragPreparation>;
  start(token: string): void;
}

// File saving is a separate, sender-bound capability, not a Platform request.
export const DESKTOP_FILE_SAVE_GLOBAL = "__DESKTOP_FILE_SAVE__" as const;
export const DESKTOP_FILE_SAVE_CHANNEL = "desktop.fileSave" as const;
export const DESKTOP_FILE_SAVE_CHUNK_BYTES = 256 * 1024;
export type DesktopFileSaveRequest =
  | { operation: "begin"; taskId: string; filename: string; sizeBytes?: number }
  | { operation: "chunk"; taskId: string; sequence: number; dataBase64: string }
  | { operation: "commit" | "cancel" | "status"; taskId: string };
export type DesktopFileSaveResult = {
  status: "ready" | "writing" | "committing" | "saved" | "canceled" | "failed";
  message?: string;
};
export type DesktopFileSaveBridge = {
  version: 1;
  request(input: DesktopFileSaveRequest): Promise<DesktopFileSaveResult>;
};

// Independent native host bridge for interactive WorkPanel terminals.
export const AGENT_WEBCLIENT_TERMINAL_HOST_GLOBAL = "__AGENT_WEBCLIENT_TERMINAL_HOST__" as const;
export const AGENT_WEBCLIENT_TERMINAL_CONTEXT_MENU_CHANNEL = "desktop.terminal.contextMenu" as const;
export const AGENT_WEBCLIENT_TERMINAL_REVEAL_CWD_CHANNEL = "desktop.terminal.revealCwd" as const;
export const AGENT_WEBCLIENT_TERMINAL_SHORTCUT_EVENT = "desktop.terminal.shortcut" as const;

export type AgentWebclientTerminalContextMenuAction =
  | "copy"
  | "paste"
  | "clear"
  | "restart"
  | "reveal-cwd";

export type AgentWebclientTerminalContextMenuRequest = {
  hasSelection: boolean;
  cwd?: string;
};

export type AgentWebclientTerminalContextMenuResult = {
  action: AgentWebclientTerminalContextMenuAction | null;
};

export type AgentWebclientTerminalShortcutAction =
  | "clear"
  | "search"
  | "copy"
  | "paste";

export type AgentWebclientTerminalShortcutEvent = {
  action: AgentWebclientTerminalShortcutAction;
};

export type AgentWebclientTerminalHostBridge = {
  readonly version: 1;
  showContextMenu(
    input: AgentWebclientTerminalContextMenuRequest,
  ): Promise<AgentWebclientTerminalContextMenuResult>;
  revealCwd(cwd: string): Promise<{ ok: boolean; message?: string }>;
  readClipboardText?(): string;
  writeClipboardText?(text: string): void;
  getFilePath?(file: File): string;
  onShortcut?(
    listener: (event: AgentWebclientTerminalShortcutEvent) => void,
  ): () => void;
};

// Independent native host bridge for fullscreen media/diagram lightbox preview.
export const DESKTOP_MEDIA_PREVIEW_GLOBAL = "__DESKTOP_MEDIA_PREVIEW__" as const;
export const DESKTOP_MEDIA_PREVIEW_CHANNEL = "desktop.mediaPreview.open" as const;
export const DESKTOP_MEDIA_PREVIEW_EVENT_CHANNEL = "desktop.mediaPreview.opened" as const;
export const DESKTOP_MEDIA_PREVIEW_MAX_DATA_URL_LENGTH = 8 * 1024 * 1024;

export type DesktopMediaPreviewRequest = {
  dataUrl: string;
  mimeType: "image/svg+xml" | "image/png";
  width?: number;
  height?: number;
  backgroundColor?: string;
  title?: string;
};

export type DesktopMediaPreviewResult = {
  ok: boolean;
  message?: string;
};

export type DesktopMediaPreviewBridge = {
  readonly version: 1;
  open(input: DesktopMediaPreviewRequest): Promise<DesktopMediaPreviewResult>;
};

export function parseDesktopMediaPreviewRequest(
  value: unknown,
): DesktopMediaPreviewRequest | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const allowedKeys = new Set(["dataUrl", "mimeType", "width", "height", "backgroundColor", "title"]);
  if (Object.keys(input).some((key) => !allowedKeys.has(key))) return null;

  const mimeType = input.mimeType;
  if (mimeType !== "image/svg+xml" && mimeType !== "image/png") return null;

  const dataUrl = input.dataUrl;
  if (
    typeof dataUrl !== "string" ||
    dataUrl.length === 0 ||
    dataUrl.length > DESKTOP_MEDIA_PREVIEW_MAX_DATA_URL_LENGTH
  ) {
    return null;
  }
  const expectedPrefix =
    mimeType === "image/svg+xml" ? "data:image/svg+xml;" : "data:image/png;base64,";
  if (!dataUrl.startsWith(expectedPrefix)) return null;

  const result: DesktopMediaPreviewRequest = { dataUrl, mimeType };

  for (const dimensionKey of ["width", "height"] as const) {
    const rawDimension = input[dimensionKey];
    if (rawDimension !== undefined) {
      if (
        typeof rawDimension !== "number" ||
        !Number.isFinite(rawDimension) ||
        rawDimension <= 0 ||
        rawDimension > 32768
      ) {
        return null;
      }
      result[dimensionKey] = Math.ceil(rawDimension);
    }
  }

  if (input.backgroundColor !== undefined) {
    if (
      typeof input.backgroundColor !== "string" ||
      !/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(input.backgroundColor.trim())
    ) {
      return null;
    }
    result.backgroundColor = input.backgroundColor.trim();
  }

  if (input.title !== undefined) {
    if (typeof input.title !== "string" || input.title.length > 200) return null;
    const trimmed = input.title.trim();
    if (trimmed) result.title = trimmed;
  }

  return result;
}
