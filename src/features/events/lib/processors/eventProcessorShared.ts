import { readViewReference } from "@/shared/contracts/view";
import type { AgentEvent } from "@/shared/contracts/agentEvents";
import type { PublishedArtifact } from "@/features/artifacts/lib/artifactsState";
import type { TimelineNode } from "@/features/timeline/lib/timelineState";
import type { ToolState } from "@/features/tools/lib/toolsState";
import type {
  EventCommand,
  EventProcessorState,
  ProjectEventNotice,
} from "@/features/events/lib/eventProcessorTypes";
import { t } from "@/shared/i18n";
import {
  readSubAgentKey,
  readTaskGroupId,
} from "@/features/tasks/lib/taskEventProtocol";
import { isTerminalStatus, safeText, toText } from "@/shared/utils/eventUtils";
import {
  pickToolName,
  resolveViewKey,
} from "@/features/events/lib/toolEvent";

export const formatEventNotice: ProjectEventNotice = (_nodeId, format) => format(t);

interface ResolvedTaskBinding {
  taskId: string;
  taskName: string;
  taskGroupId: string;
  subAgentKey?: string;
}

function resolveVisibleTaskBinding(
  event: AgentEvent,
  state: EventProcessorState,
  existing?: TimelineNode,
): ResolvedTaskBinding | null {
  const explicitTaskId = toText(event.taskId).trim();
  if (explicitTaskId) {
    const task = state.getTaskItem(explicitTaskId);
    const taskGroupId =
      readTaskGroupId(event) ||
      task?.taskGroupId ||
      existing?.taskGroupId ||
      "";
    const taskName =
      toText(event.taskName).trim() ||
      task?.taskName ||
      state.getPlanTaskDescription?.(explicitTaskId) ||
      existing?.taskName ||
      explicitTaskId;
    const subAgentKey =
      readSubAgentKey(event) ||
      task?.subAgentKey ||
      existing?.subAgentKey ||
      "";
    return {
      taskId: explicitTaskId,
      taskName,
      taskGroupId,
      subAgentKey: subAgentKey || undefined,
    };
  }

  if (existing?.taskId) {
    return {
      taskId: existing.taskId,
      taskName: existing.taskName || existing.taskId,
      taskGroupId: existing.taskGroupId || "",
      subAgentKey: existing.subAgentKey,
    };
  }

  const activeTaskIds = state.getActiveTaskIds().filter(Boolean);
  if (activeTaskIds.length !== 1) {
    return null;
  }

  const task = state.getTaskItem(activeTaskIds[0]);
  const taskId = task?.taskId || activeTaskIds[0];
  return {
    taskId,
    taskName:
      task?.taskName || state.getPlanTaskDescription?.(taskId) || taskId,
    taskGroupId: task?.taskGroupId || "",
    subAgentKey: task?.subAgentKey,
  };
}

export function ensureMappedNode(params: {
  reuseTerminal?: boolean;
  currentNodeId: string | undefined;
  getNode: (nodeId: string) => TimelineNode | undefined;
  setMapCommand: EventCommand;
  prefix: string;
  commands: EventCommand[];
  state: EventProcessorState;
}): string {
  const existingMappedNode = params.currentNodeId
    ? params.getNode(params.currentNodeId)
    : undefined;
  if (params.currentNodeId && (params.reuseTerminal || !isTerminalStatus(existingMappedNode?.status))) {
    return params.currentNodeId;
  }

  const nodeId = `${params.prefix}_${params.state.nextCounter()}`;
  params.commands.push(params.setMapCommand);
  params.commands.push({ cmd: "APPEND_TIMELINE_ORDER", nodeId });

  const setMap = params.commands[params.commands.length - 2];
  if (setMap.cmd === "SET_CONTENT_NODE_ID") {
    setMap.nodeId = nodeId;
  } else if (setMap.cmd === "SET_REASONING_NODE_ID") {
    setMap.nodeId = nodeId;
  } else if (setMap.cmd === "SET_TOOL_NODE_ID") {
    setMap.nodeId = nodeId;
  }
  return nodeId;
}

export function isEmptyRecord(value: Record<string, unknown> | null): boolean {
  return !value || Object.keys(value).length === 0;
}

export function parseToolArgsBuffer(
  nextArgsBuffer: string,
  existingToolParams: Record<string, unknown> | null,
): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(nextArgsBuffer);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Partial JSON chunks are expected while streaming tool args.
  }
  return existingToolParams;
}

function parseToolArgsObject(
  nextArgsBuffer: string,
): Record<string, unknown> | null {
  return parseToolArgsBuffer(nextArgsBuffer, null);
}

function normalizeArtifactRecord(
  record: Record<string, any>,
  timestamp: number,
): PublishedArtifact | null {
  const url = safeText(record.url).trim();
  const artifactId =
    safeText(record.artifactId).trim() ||
    safeText(record.sha256).trim() ||
    url ||
    safeText(record.name).trim();
  if (!url || !artifactId) {
    return null;
  }

  const rawSize = Number(record.sizeBytes ?? record.size);
  const storageType = record.storageType;
  return {
    artifactId,
    artifact: {
      mimeType: safeText(record.mimeType).trim() || "application/octet-stream",
      name: safeText(record.name).trim() || artifactId,
      sha256: safeText(record.sha256).trim(),
      sizeBytes: Number.isFinite(rawSize) && rawSize >= 0 ? rawSize : 0,
      type: "file",
      url,
      ...(storageType === "chat" || storageType === "pan" ? { storageType } : {}),
    },
    timestamp,
  };
}

export function normalizePublishedArtifacts(
  event: AgentEvent,
): PublishedArtifact[] {
  const rawArtifacts = event.artifacts;
  if (!Array.isArray(rawArtifacts) || rawArtifacts.length === 0) {
    return [];
  }

  const timestamp = event.timestamp ?? 0;
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return [];
  }
  return rawArtifacts
    .map((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        return null;
      }
      return normalizeArtifactRecord(item as Record<string, any>, timestamp);
    })
    .filter((item): item is PublishedArtifact => Boolean(item));
}

export function resolveFinalToolArgsText(
  existingArgsText: string,
  argsBuffer: string,
  eventArgsText: string,
): string {
  const parsedBuffer = parseToolArgsObject(argsBuffer);
  if (parsedBuffer) {
    return isEmptyRecord(parsedBuffer)
      ? ""
      : JSON.stringify(parsedBuffer, null, 2);
  }

  const parsedEventArgs = parseToolArgsObject(eventArgsText);
  if (parsedEventArgs) {
    return isEmptyRecord(parsedEventArgs)
      ? ""
      : JSON.stringify(parsedEventArgs, null, 2);
  }

  const chosen = existingArgsText || argsBuffer || eventArgsText;
  if (!argsBuffer.trim()) {
    return chosen;
  }
  return `${chosen || argsBuffer}\n[incomplete tool args]`;
}

export function pickEventText(...candidates: Array<unknown>): string {
  for (const candidate of candidates) {
    const text = safeText(candidate);
    if (text.trim()) {
      return text;
    }
  }
  return "";
}

export function readToolDescription(event: AgentEvent): string {
  const raw = event as Record<string, unknown>;
  return pickEventText(raw.toolDescription, event.description);
}

export function readToolArgumentsText(event: AgentEvent): string {
  const raw = (event as Record<string, unknown>).arguments;
  if (raw === null || raw === undefined) {
    return "";
  }
  if (typeof raw === "string") {
    return raw;
  }
  try {
    return JSON.stringify(raw, null, 2);
  } catch {
    return safeText(raw);
  }
}

export function applyTaskBindingToNode(
  event: AgentEvent,
  state: EventProcessorState,
  existing: TimelineNode | undefined,
): Pick<TimelineNode, "taskId" | "taskName" | "taskGroupId" | "subAgentKey"> {
  const binding = resolveVisibleTaskBinding(event, state, existing);
  return binding
    ? {
        taskId: binding.taskId,
        taskName: binding.taskName,
        taskGroupId: binding.taskGroupId,
        subAgentKey: binding.subAgentKey,
      }
    : {
        taskId: existing?.taskId,
        taskName: existing?.taskName,
        taskGroupId: existing?.taskGroupId,
        subAgentKey: existing?.subAgentKey,
      };
}

export function buildToolTimelineNode(input: {
  nodeId: string;
  event: AgentEvent;
  existing?: TimelineNode;
  existingToolState?: ToolState;
  argsText: string;
  status: string;
  result: TimelineNode["result"];
  ts: number;
  startedAt?: number;
  endedAt?: number;
  durationMs?: number;
  state: EventProcessorState;
}): TimelineNode {
  const {
    nodeId,
    event,
    existing,
    existingToolState,
    argsText,
    result,
    status,
    ts,
    state,
  } = input;
  const taskBinding = applyTaskBindingToNode(event, state, existing);
  return {
    id: nodeId,
    kind: "tool",
    relatedChat: existing?.relatedChat,
    ...taskBinding,
    toolId:
      toText(event.toolId) ||
      existing?.toolId ||
      existingToolState?.toolId ||
      "",
    toolLabel:
      toText(event.toolLabel) ||
      existing?.toolLabel ||
      existingToolState?.toolLabel ||
      "",
    toolName: pickToolName(
      existing?.toolName,
      existingToolState?.toolName,
      event.toolName,
    ),
    ...(readViewReference(event.view) ? { view: readViewReference(event.view), viewError: toText(event.viewError), viewChatId: toText(event.chatId) } : existing?.view ? { view: existing.view, viewError: existing.viewError, viewChatId: existing.viewChatId } : {}),
    viewKey:
      resolveViewKey(event) ||
      existing?.viewKey ||
      existingToolState?.viewKey ||
      "",
    description: pickEventText(
      readToolDescription(event),
      existing?.description,
      existingToolState?.description,
    ),
    argsText,
    status,
    result,
    toolOutput: existing?.toolOutput,
    ts,
    startedAt: input.startedAt ?? existing?.startedAt,
    endedAt: input.endedAt ?? existing?.endedAt,
    durationMs: input.durationMs ?? existing?.durationMs,
  };
}
