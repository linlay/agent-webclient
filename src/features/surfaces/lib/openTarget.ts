import type { PublishedArtifact } from "@/features/artifacts/lib/artifactsState";
import type { TimelineSource } from "@/features/timeline/lib/timelineState";
import { classifyResourceUrl, getAgentFile, parseLocalAbsolutePath } from "@/shared/data";
import {
  buildFileViewerTarget,
  buildResourceViewerTargetFromUrl,
  type ResourceViewerTarget,
  type ViewerTarget,
} from "@/features/viewers/lib/viewerTarget";
import type {
  WorkPanelItemDescriptor,
  WorkPanelOpenDocumentInput,
  WorkPanelOpenDocumentResult,
  WorkPanelOpenResourceInput,
  WorkPanelOpenResourceResult,
} from "@/shared/contracts/generated/agentWebclientBridge";
import {
  buildSurfaceRoute,
  readSurfacePresentationContext,
  type SurfaceRouteIntent,
} from "@/features/surfaces/lib/surfaceRoutes";

type AgentIntent = { agentKey?: string };

export type OpenTargetIntent =
  | { version: 1; kind: "space-document"; referenceId: string; title?: string }
  | ({ version: 1; kind: "view"; chatId: string; runId: string; sourceId: string; viewIndex: string; title?: string } & AgentIntent)
  | ({ version: 1; kind: "overview" | "debug"; chatId: string; toggle?: boolean } & AgentIntent)
  | ({
      version: 1;
      kind: "btw";
      chatId: string;
      btwId?: string;
      instanceId?: string;
      selectionTransferTarget?: string;
      btwLaunchTarget?: string;
      title?: string;
    } & AgentIntent)
  | ({
      version: 1;
      kind: "source";
      chatId: string;
      publishId: string;
      sourceId: string;
      libraryId?: string;
      chunkId?: string;
      btwId?: string;
      source?: TimelineSource;
      title?: string;
    } & AgentIntent)
  | ({
      version: 1;
      kind: "planning";
      chatId: string;
      planningId: string;
      nodeId?: string;
      label?: string;
    } & AgentIntent)
  | ({
      version: 1;
      kind: "artifact";
      artifactId: string;
      chatId: string;
      resourceTarget?: ResourceViewerTarget;
      toggle?: boolean;
      title?: string;
    } & AgentIntent)
  | ({
      version: 1;
      kind: "reference";
      referenceId: string;
      chatId: string;
      resourceTarget?: ResourceViewerTarget;
      toggle?: boolean;
      title?: string;
    } & AgentIntent)
  | ({
      version: 1;
      kind: "resource";
      chatId: string;
      file: string;
      resourceTarget?: ResourceViewerTarget;
      toggle?: boolean;
      title?: string;
    } & AgentIntent)
  | {
      version: 1;
      kind: "file";
      agentKey: string;
      path: string;
      line?: number;
      col?: number;
      toggle?: boolean;
      title?: string;
      /** Original click only. Never included in a route or a WorkPanel descriptor. */
      chatLink?: { chatId: string; href: string };
    }
  | { version: 1; kind: "terminal"; agentKey: string; terminalKey?: string; title?: string }
  | ({ version: 1; kind: "project"; chatId?: string; runId?: string; path?: string; openFiles?: string[]; view?: "content" | "diff" } & AgentIntent)
  | ({ version: 1; kind: "file-diff"; chatId: string; runId: string; relativePath: string; title?: string } & AgentIntent)
  | { version: 1; kind: "history" }
  | { version: 1; kind: "web"; url: string; title?: string }
  | { version: 1; kind: "skill"; id: string; label?: string; title?: string };

export function clean(value: unknown): string {
  return String(value || "").trim();
}

function cleanWorkPanelFileTitle(value: unknown): string {
  const title = typeof value === "string" ? value.trim() : "";
  if (!title || /[\u0000-\u001f\u007f]/u.test(title)) return "";
  return title.slice(0, 160);
}

export function resolveWorkPanelFileTitle(
  path: unknown,
  explicitTitle?: unknown,
): string {
  const title = cleanWorkPanelFileTitle(explicitTitle);
  if (title) return title;
  const normalizedPath = typeof path === "string"
    ? path.replace(/\\/g, "/").replace(/\/+$/u, "")
    : "";
  const fileName = cleanWorkPanelFileTitle(
    normalizedPath.split("/").filter(Boolean).pop(),
  );
  return fileName || "file";
}

export function normalizeWorkspaceFileRequestPath(value: unknown): string {
  const requestedPath = typeof value === "string" ? value : "";
  if (
    !requestedPath.trim() ||
    requestedPath.length > 2_048 ||
    /[\u0000-\u001f\u007f]/u.test(requestedPath)
  ) return "";
  return requestedPath.replace(/\\/g, "/");
}

export function usesAgentIdentity(intent: OpenTargetIntent): intent is OpenTargetIntent & AgentIntent {
  return intent.kind !== "web" && intent.kind !== "history" && intent.kind !== "skill" && intent.kind !== "space-document";
}

function resourceRouteIntent(input: {
  agentKey: string;
  chatId: string;
  file: string;
  sourceKind?: "artifact" | "reference";
  resourceId?: string;
  relativePath?: string;
}): SurfaceRouteIntent | null {
  const file = clean(input.file);
  const completeSource = Boolean(
    input.sourceKind && clean(input.resourceId) && clean(input.relativePath),
  );
  const classification = classifyResourceUrl(file, clean(input.chatId));
  return classification.kind === "chat"
    ? {
        kind: "resource",
        agentKey: input.agentKey,
        chatId: input.chatId,
        file,
        ...(completeSource ? {
          sourceKind: input.sourceKind,
          resourceId: clean(input.resourceId),
          relativePath: clean(input.relativePath),
        } : {}),
      }
    : null;
}

export function toSurfaceRouteIntent(intent: OpenTargetIntent): SurfaceRouteIntent | null {
  if (intent.kind === "space-document") return null;
  if (intent.kind === "web") return { kind: "web", url: intent.url, title: intent.title };
  if (intent.kind === "history") return { kind: "history" };
  if (intent.kind === "skill") return { kind: "skill", id: clean(intent.id) };
  if (intent.kind === "overview" || intent.kind === "debug") {
    return { kind: intent.kind, chatId: intent.chatId };
  }
  if (intent.kind === "btw") {
    return {
      kind: "btw",
      chatId: intent.chatId,
      btwId: intent.btwId,
      selectionTransferTarget: intent.selectionTransferTarget,
      btwLaunchTarget: intent.btwLaunchTarget,
    };
  }
  if (intent.kind === "source") {
    return {
      kind: "source",
      chatId: intent.chatId,
      sourceId: intent.sourceId,
      libraryId: intent.libraryId || intent.source?.libraryId,
      chunkId: intent.chunkId,
    };
  }
  if (intent.kind === "view") return { kind: "view", chatId: intent.chatId, runId: intent.runId, sourceId: intent.sourceId, viewIndex: intent.viewIndex };
  if (intent.kind === "planning") {
    return { kind: "planning", chatId: intent.chatId, planningId: intent.planningId };
  }
  const agentKey = clean(intent.agentKey);
  if (!agentKey) return null;
  switch (intent.kind) {
    case "artifact":
      return resourceRouteIntent({
        agentKey,
        chatId: intent.chatId,
        file: clean(intent.resourceTarget?.url),
        sourceKind: "artifact",
        resourceId: intent.artifactId,
        relativePath: decodeNativeResourceRelativePath(
          classifyResourceUrl(clean(intent.resourceTarget?.url), intent.chatId).resourceKey || "",
          "artifact",
        ),
      });
    case "reference":
      return resourceRouteIntent({
        agentKey,
        chatId: intent.chatId,
        file: clean(intent.resourceTarget?.url),
        sourceKind: "reference",
        resourceId: intent.referenceId,
        relativePath: decodeNativeResourceRelativePath(
          classifyResourceUrl(clean(intent.resourceTarget?.url), intent.chatId).resourceKey || "",
          "reference",
        ),
      });
    case "resource":
      return resourceRouteIntent({
        agentKey,
        chatId: intent.chatId,
        file: intent.file,
      });
    case "file": {
      const path = normalizeWorkspaceFileRequestPath(intent.path);
      return path ? { kind: "file", agentKey, path, line: intent.line, col: intent.col } : null;
    }
    case "terminal":
      return { kind: "terminal", agentKey, terminalKey: intent.terminalKey };
    case "project":
      return {
        kind: "project",
        agentKey,
        chatId: intent.chatId,
        runId: intent.runId,
        path: intent.path,
        openFiles: intent.openFiles,
        view: intent.view,
      };
    case "file-diff":
      return {
        kind: "project",
        agentKey,
        chatId: intent.chatId,
        runId: intent.runId,
        path: intent.relativePath,
        view: "diff",
      };
  }
}

/**
 * A host absolute path names a Workspace file only once Platform resolves it
 * inside the agent Workspace, by the Platform host's own path rules. The
 * viewer then opens the canonical relative path, so the same file has one
 * identity whichever way it was linked. Other intents are returned unchanged.
 */
export async function resolveWorkspaceFileIntent(
  intent: OpenTargetIntent,
  readFile: typeof getAgentFile = getAgentFile,
): Promise<OpenTargetIntent> {
  if (intent.kind !== "file") return intent;
  const localPath = parseLocalAbsolutePath(intent.path);
  if (localPath?.kind !== "local") return intent;
  const response = await readFile({ agentKey: intent.agentKey, path: localPath.path });
  const path = normalizeProjectRelativePath(response.data?.path);
  if (!path) throw new Error("Platform returned no Workspace path for the file.");
  return { ...intent, path };
}

export function buildStandaloneOpenTargetUrl(
  intent: OpenTargetIntent,
  currentSearch = "",
): string {
  if (intent.version !== 1) return "";
  const routeIntent = toSurfaceRouteIntent(intent);
  return routeIntent
    ? buildSurfaceRoute(routeIntent, readSurfacePresentationContext(currentSearch))
    : "";
}

export function normalizeProjectRelativePath(
  value: unknown,
  workspaceDir = "",
): string {
  let path = clean(value).replace(/\\/g, "/");
  const configuredWorkspace = clean(workspaceDir).replace(/\\/g, "/").replace(/\/$/, "");
  const workspace = configuredWorkspace || (
    path === "/workspace" || path.startsWith("/workspace/") ? "/workspace" : ""
  );
  const absolute = path.startsWith("/") || /^[a-z]:\//i.test(path) || path.startsWith("//");
  if (absolute) {
    if (!workspace || (path !== workspace && !path.startsWith(`${workspace}/`))) return "";
    path = path.slice(workspace.length).replace(/^\/+/, "");
  }
  const parts = path.split("/").filter((part) => part && part !== ".");
  if (parts.length === 0 || parts.some((part) => part === "..")) return "";
  return parts.join("/");
}

function resourceWorkPanelIdentity(file: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < file.length; index += 1) {
    hash ^= file.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `resource:${file.length}:${(hash >>> 0).toString(36)}`;
}

export function buildDesktopWorkPanelDescriptor(
  intent: OpenTargetIntent,
  currentSearch = "",
  workspaceDir = "",
): WorkPanelItemDescriptor | null {
  if (intent.version !== 1 || intent.kind === "history" || intent.kind === "space-document") return null;
  if (intent.kind === "web") {
    try {
      const url = new URL(intent.url);
      if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) return null;
      return {
        kind: "web",
        url: url.toString(),
        ...(intent.title ? { title: intent.title } : {}),
      };
    } catch {
      return null;
    }
  }

  const route = buildStandaloneOpenTargetUrl(intent, currentSearch);
  if (!route) return null;

  if (intent.kind === "skill") {
    const key = clean(intent.id);
    if (!key) return null;
    return {
      kind: "webclient",
      module: "skill",
      route,
      context: { id: key },
      ...(intent.title || intent.label
        ? { title: intent.title || intent.label }
        : {}),
    };
  }

  if (intent.kind === "view") {
    return { kind: "webclient", module: "view", route,
      context: { chatId: intent.chatId, runId: intent.runId, sourceId: intent.sourceId, viewIndex: intent.viewIndex },
      title: intent.title || "VIEW" };
  }
  if (intent.kind === "planning") {
    const chatId = clean(intent.chatId);
    const planningId = clean(intent.planningId);
    if (!chatId || !planningId) return null;
    return {
      kind: "webclient",
      module: "planning",
      route,
      context: { chatId, planningId },
      ...(intent.label ? { title: intent.label } : {}),
    };
  }

  const agentKey = clean(intent.agentKey);
  if (!agentKey) return null;

  if (intent.kind === "terminal") {
    return {
      kind: "webclient",
      module: "terminal",
      route,
      context: {
        agentKey,
        ...(clean(intent.terminalKey) ? { terminalKey: clean(intent.terminalKey) } : {}),
      },
      ...(intent.title ? { title: intent.title } : {}),
    };
  }

  if (intent.kind === "overview" || intent.kind === "debug") {
    const chatId = clean(intent.chatId);
    if (!chatId) return null;
    return {
      kind: "webclient",
      module: intent.kind,
      route,
      context: { agentKey, chatId },
    };
  }
  if (intent.kind === "btw") {
    const chatId = clean(intent.chatId);
    if (!chatId) return null;
    return {
      kind: "webclient",
      module: "btw",
      route,
      context: {
        agentKey,
        chatId,
        ...(clean(intent.btwId) ? { btwId: clean(intent.btwId) } : {}),
        ...(clean(intent.instanceId) ? { instanceId: clean(intent.instanceId) } : {}),
      },
      ...(intent.title ? { title: intent.title } : {}),
    };
  }
  if (intent.kind === "source") {
    const chatId = clean(intent.chatId);
    const publishId = clean(intent.publishId);
    const sourceId = clean(intent.sourceId);
    if (!chatId || !publishId || !sourceId) return null;
    return {
      kind: "webclient",
      module: "source",
      route,
      context: {
        agentKey,
        chatId,
        publishId,
        sourceId,
        ...(intent.libraryId || intent.source?.libraryId ? {libraryId: intent.libraryId || intent.source?.libraryId} : {}),
        ...(clean(intent.btwId) ? { btwId: clean(intent.btwId) } : {}),
      },
      ...(intent.title ? { title: intent.title } : {}),
    };
  }
  if (intent.kind === "resource") {
    const chatId = clean(intent.chatId);
    const file = clean(intent.file);
    if (!chatId || !file) return null;
    return {
      kind: "webclient",
      module: "artifact",
      route,
      context: {
        agentKey,
        chatId,
        artifactId: resourceWorkPanelIdentity(file),
      },
      ...(intent.title || intent.resourceTarget?.name
        ? { title: intent.title || intent.resourceTarget?.name }
        : {}),
    };
  }
  if (intent.kind === "artifact") {
    const chatId = clean(intent.chatId);
    const artifactId = clean(intent.artifactId);
    if (!chatId || !artifactId) return null;
    const nativeIdentity = buildDesktopNativeResourceRequest(intent);
    return {
      kind: "webclient",
      module: "artifact",
      route,
      context: {
        agentKey,
        chatId,
        artifactId,
        ...(nativeIdentity?.relativePath ? { relativePath: nativeIdentity.relativePath } : {}),
      },
      ...(intent.title || intent.resourceTarget?.name ? { title: intent.title || intent.resourceTarget?.name } : {}),
    };
  }
  if (intent.kind === "reference") {
    const chatId = clean(intent.chatId);
    const referenceId = clean(intent.referenceId);
    if (!chatId || !referenceId) return null;
    const nativeIdentity = buildDesktopNativeResourceRequest(intent);
    return {
      kind: "webclient",
      module: "reference",
      route,
      context: {
        agentKey,
        chatId,
        referenceId,
        ...(nativeIdentity?.relativePath ? { relativePath: nativeIdentity.relativePath } : {}),
      },
      ...(intent.title || intent.resourceTarget?.name ? { title: intent.title || intent.resourceTarget?.name } : {}),
    };
  }
  if (intent.kind === "file") {
    const path = normalizeWorkspaceFileRequestPath(intent.path);
    if (!path) return null;
    const fileRoute = buildStandaloneOpenTargetUrl({ ...intent, path }, currentSearch);
    if (!fileRoute) return null;
    return {
      kind: "webclient",
      module: "file",
      route: fileRoute,
      context: { agentKey, path },
      title: resolveWorkPanelFileTitle(path, intent.title),
    };
  }
  if (intent.kind === "project") {
    return {
      kind: "webclient",
      module: "project",
      route,
      context: {
        agentKey,
        ...(clean(intent.chatId) ? { chatId: clean(intent.chatId) } : {}),
        ...(clean(intent.runId) ? { runId: clean(intent.runId) } : {}),
        ...(clean(intent.path) ? { path: clean(intent.path) } : {}),
      },
    };
  }

  if (intent.kind !== "file-diff") return null;

  const relativePath = normalizeProjectRelativePath(intent.relativePath, workspaceDir);
  if (!clean(intent.chatId) || !clean(intent.runId) || !relativePath) return null;
  const fileRoute = buildStandaloneOpenTargetUrl({ ...intent, relativePath }, currentSearch);
  if (!fileRoute) return null;
  return {
    kind: "webclient",
    module: "file-diff",
    route: fileRoute,
    context: {
      agentKey,
      chatId: clean(intent.chatId),
      runId: clean(intent.runId),
      path: relativePath,
    },
    ...(intent.title ? { title: intent.title } : {}),
  };
}

type DesktopWorkPanelTargetOpener = {
  openDescriptor(descriptor: WorkPanelItemDescriptor): Promise<unknown>;
  supportsNativeDocument?: () => boolean;
  openNativeDocument?: (
    input: Omit<WorkPanelOpenDocumentInput, "version">,
  ) => Promise<WorkPanelOpenDocumentResult | null>;
  supportsNativeResource?: () => boolean;
  openNativeResource?: (
    input: Omit<WorkPanelOpenResourceInput, "version">,
  ) => Promise<WorkPanelOpenResourceResult | null>;
};

export function decodeNativeResourceRelativePath(
  value: unknown,
  profile: "artifact" | "reference",
): string {
  const source = clean(value);
  if (!source || source.length > 2_048 || source.startsWith("/") || source.includes("\\")) return "";
  const rawSegments = source.split("/");
  const segments: string[] = [];
  for (const rawSegment of rawSegments) {
    if (!rawSegment) return "";
    let segment = "";
    try {
      segment = decodeURIComponent(rawSegment);
    } catch {
      return "";
    }
    if (
      !segment || segment === "." || segment === ".." ||
      segment.includes("/") || segment.includes("\\") ||
      /[\u0000-\u001f\u007f]/u.test(segment)
    ) return "";
    let probe = segment;
    for (let depth = 0; depth < 4; depth += 1) {
      try {
        const next = decodeURIComponent(probe);
        if (next === "." || next === ".." || next.includes("/") || next.includes("\\")) return "";
        if (next === probe) break;
        probe = next;
      } catch {
        break;
      }
    }
    segments.push(segment);
  }
  const expectedRoot = profile === "artifact" ? "artifacts" : "references";
  const rootReference = profile === "reference" && segments.length === 1;
  return rootReference || (segments.length >= 2 && segments[0] === expectedRoot) ? segments.join("/") : "";
}

export function buildDesktopNativeResourceRequest(
  intent: OpenTargetIntent,
): Omit<WorkPanelOpenResourceInput, "version"> | null {
  if (intent.kind !== "artifact" && intent.kind !== "reference") return null;
  const profile = intent.kind;
  const agentKey = clean(intent.agentKey);
  const chatId = clean(intent.chatId);
  const resourceId = clean(intent.kind === "artifact" ? intent.artifactId : intent.referenceId);
  const resourceTarget = intent.resourceTarget;
  if (!agentKey || !chatId || !resourceId || !resourceTarget) return null;
  const classification = classifyResourceUrl(resourceTarget.url, chatId);
  if (classification.kind !== "chat" || !classification.resourceKey) return null;
  const relativePath = decodeNativeResourceRelativePath(classification.resourceKey, profile);
  if (!relativePath) return null;
  return {
    profile,
    agentKey,
    chatId,
    resourceId,
    relativePath,
    ...(clean(intent.title || resourceTarget.name)
      ? { title: clean(intent.title || resourceTarget.name) }
      : {}),
  };
}

export function buildDesktopOpenDocumentRequest(
  intent: OpenTargetIntent,
): Omit<WorkPanelOpenDocumentInput, "version"> | null {
  if (intent.kind === "file") {
    const agentKey = clean(intent.agentKey);
    const path = normalizeWorkspaceFileRequestPath(intent.path);
    return agentKey && path
      ? {
          source: { kind: "workspace-file", agentKey, path },
          ...(clean(intent.title) ? { title: clean(intent.title) } : {}),
        }
      : null;
  }
  const resource = buildDesktopNativeResourceRequest(intent);
  return resource
    ? {
        source: {
          kind: resource.profile,
          agentKey: resource.agentKey,
          chatId: resource.chatId,
          resourceId: resource.resourceId,
          relativePath: resource.relativePath,
        },
        ...(resource.title ? { title: resource.title } : {}),
      }
    : null;
}

function bridgeFailureMessage(result: WorkPanelOpenResourceResult | WorkPanelOpenDocumentResult): string {
  return result.ok ? "" : result.error.message;
}

export function openDesktopWorkPanelTarget(input: {
  intent: OpenTargetIntent;
  workPanel: DesktopWorkPanelTargetOpener | null | undefined;
  currentSearch?: string;
  workspaceDir?: string;
  onError?: (message: string) => void;
}): boolean {
  if (!input.workPanel) return false;
  const descriptor = buildDesktopWorkPanelDescriptor(
    input.intent,
    input.currentSearch,
    input.workspaceDir,
  );
  if (!descriptor) {
    input.onError?.(`[workpanel] invalid or unsupported ${input.intent.kind} target`);
    return false;
  }
  const nativeCandidate = input.intent.kind === "file" || input.intent.kind === "artifact" || input.intent.kind === "reference";
  const openNativeDocument = input.workPanel.openNativeDocument?.bind(input.workPanel);
  // DesktopWorkPanelTransport implements this as a class method and reads `this`.
  // Keep its receiver when handing the operation into the async native/fallback flow.
  const openNativeResource = input.workPanel.openNativeResource?.bind(input.workPanel);
  const canOpenDocument = input.workPanel.supportsNativeDocument?.() === true && typeof openNativeDocument === "function";
  const canOpenLegacyResource = input.intent.kind !== "file" &&
    input.workPanel.supportsNativeResource?.() === true && typeof openNativeResource === "function";
  if (!nativeCandidate || (!canOpenDocument && !canOpenLegacyResource)) {
    void input.workPanel.openDescriptor(descriptor).catch((error) => {
      input.onError?.(`[workpanel] ${error instanceof Error ? error.message : String(error)}`);
    });
    return true;
  }

  const nativeRequest = canOpenDocument
    ? buildDesktopOpenDocumentRequest(input.intent)
    : buildDesktopNativeResourceRequest(input.intent);
  if (!nativeRequest) {
    input.onError?.(`[workpanel] invalid native ${input.intent.kind} resource target`);
    return true;
  }
  const nativeOpen = canOpenDocument
    ? openNativeDocument!(nativeRequest as Omit<WorkPanelOpenDocumentInput, "version">)
    : openNativeResource!(nativeRequest as Omit<WorkPanelOpenResourceInput, "version">);
  void nativeOpen.then(async (result) => {
    if (result?.ok) return;
    if (result === null || result.error.code === "unsupported_native_type") {
      await input.workPanel?.openDescriptor(descriptor);
      return;
    }
    input.onError?.(`[workpanel] ${bridgeFailureMessage(result)}`);
  }).catch((error) => {
    input.onError?.(`[workpanel] ${error instanceof Error ? error.message : String(error)}`);
  });
  return true;
}

export function viewerTargetFromIntent(intent: OpenTargetIntent): ViewerTarget | null {
  if (intent.kind === "file") {
    return buildFileViewerTarget({
      agentKey: intent.agentKey,
      path: normalizeWorkspaceFileRequestPath(intent.path),
      line: intent.line,
    });
  }
  if (intent.kind === "resource") {
    return intent.resourceTarget || buildResourceViewerTargetFromUrl(intent.file);
  }
  if (intent.kind === "artifact" || intent.kind === "reference") {
    if (!intent.resourceTarget) return null;
    const nativeIdentity = buildDesktopNativeResourceRequest(intent);
    return nativeIdentity
      ? {
          ...intent.resourceTarget,
          source: {
            kind: nativeIdentity.profile,
            agentKey: nativeIdentity.agentKey,
            chatId: nativeIdentity.chatId,
            resourceId: nativeIdentity.resourceId,
            relativePath: nativeIdentity.relativePath,
          },
        }
      : intent.resourceTarget;
  }
  return null;
}

// Resource links carry a URL, while native documents require the published identity.
// Only recover it from the current Chat's authoritative artifact projection.
export function resolvePublishedArtifactIntent(
  intent: OpenTargetIntent,
  ownerChatId: string,
  artifacts: PublishedArtifact[],
): OpenTargetIntent {
  if (intent.kind !== "resource" || intent.chatId !== ownerChatId) return intent;
  const requested = classifyResourceUrl(intent.file, ownerChatId);
  if (requested.kind !== "chat" || !requested.resourceKey) return intent;
  const relativePath = decodeNativeResourceRelativePath(requested.resourceKey, "artifact");
  if (!relativePath) return intent;
  const matches = artifacts.filter((entry) => {
    const candidate = classifyResourceUrl(entry.artifact.url, ownerChatId);
    return clean(entry.artifactId) && candidate.kind === "chat" &&
      decodeNativeResourceRelativePath(candidate.resourceKey, "artifact") === relativePath;
  });
  if (matches.length === 0) return intent;
  // Re-publishing a path creates a new artifactId. Resolve the URL to its latest
  // publication; equal timestamps follow the projection's publication order.
  const published = matches.reduce((latest, entry) =>
    entry.timestamp >= latest.timestamp ? entry : latest);
  const target = buildResourceViewerTargetFromUrl(published.artifact.url);
  if (!target) return intent;
  return {
    version: 1, kind: "artifact", artifactId: published.artifactId,
    chatId: intent.chatId, agentKey: intent.agentKey,
    title: intent.title, toggle: intent.toggle,
    resourceTarget: { ...target, name: published.artifact.name, mimeType: published.artifact.mimeType },
  };
}
