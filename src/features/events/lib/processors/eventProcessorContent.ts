import { streamEndFailure } from "./streamEndFailure";
import { isAwaitingAnswerStreamEvent } from "@/shared/contracts/agentEvents";
import type { AgentEvent } from "@/shared/contracts/agentEvents";
import type {
  EventCommand,
  EventProcessorState,
  ProjectEventNotice,
} from "@/features/events/lib/eventProcessorTypes";
import { parseContentSegments } from "@/features/events/lib/contentSegments";
import {
  awaitingAnswerTitle,
  readAwaitingAnswerText,
} from "@/features/events/lib/processors/eventProcessorAwaiting";
import { toText } from "@/shared/utils/eventUtils";
import {
  applyTaskBindingToNode,
  ensureMappedNode,
  formatEventNotice,
} from "@/features/events/lib/processors/eventProcessorShared";
import type { ContentViewBinding } from "@/shared/contracts/contentSegments";
import { readViewReference } from "@/shared/contracts/view";

/** Reads content.view payloads or content.snapshot.views entries. */
function readViewBindings(values: unknown[]): ContentViewBinding[] {
  const bindings: ContentViewBinding[] = [];
  for (const value of values) {
    if (!value || typeof value !== "object") continue;
    const item = value as Record<string, unknown>;
    if (typeof item.index !== "number" || !Number.isInteger(item.index) || item.index < 0) continue;
    const view = readViewReference(item.view);
    const viewError = typeof item.viewError === "string" ? item.viewError : undefined;
    if (!view && !viewError) continue;
    bindings.push({ index: item.index, ...(view ? { view } : {}), ...(viewError ? { viewError } : {}) });
  }
  return bindings;
}

export function processContentEvent(
  event: AgentEvent,
  state: EventProcessorState,
  projectNotice: ProjectEventNotice = formatEventNotice,
): EventCommand[] {
  const commands: EventCommand[] = [];
  const timestamp = event.timestamp ?? 0;
  const type = toText(event.type);
  const priorId = typeof event.contentId === "string" ? state.getContentNodeId(event.contentId) : undefined;
  const prior = priorId ? state.getTimelineNode(priorId) : undefined;
  if (prior?.status === "failed" && prior.errorDetail) return [];


  if (type === "content.start" && event.contentId) {
    const contentId = String(event.contentId);
    const nodeId = ensureMappedNode({
      reuseTerminal: event.status === "failed",
      currentNodeId: state.getContentNodeId(contentId),
      getNode: state.getTimelineNode,
      setMapCommand: { cmd: "SET_CONTENT_NODE_ID", contentId, nodeId: "" },
      prefix: "content",
      commands,
      state,
    });
    const text = typeof event.text === "string" ? event.text : "";
    const existing = state.getTimelineNode(nodeId);
    if (existing?.status === "failed" || existing?.status === "completed") return [];
    commands.push({
      cmd: "SET_TIMELINE_NODE",
      id: nodeId,
      node: {
        id: nodeId,
        kind: "content",
        ...applyTaskBindingToNode(event, state, existing),
        contentId,
        text,
        segments: text ? parseContentSegments(contentId, text) : [],
        viewBindings: existing?.viewBindings,
        ts: timestamp,
      },
    });
    return commands;
  }

  if (type === "content.delta" && event.contentId) {
    const contentId = String(event.contentId);
    const nodeId = ensureMappedNode({
      reuseTerminal: event.status === "failed",
      currentNodeId: state.getContentNodeId(contentId),
      getNode: state.getTimelineNode,
      setMapCommand: { cmd: "SET_CONTENT_NODE_ID", contentId, nodeId: "" },
      prefix: "content",
      commands,
      state,
    });
    const existing = state.getTimelineNode(nodeId);
    if (existing?.status === "failed" || existing?.status === "completed") return [];
    const newText = `${state.getNodeText(nodeId)}${
      typeof event.delta === "string" ? event.delta : ""
    }`;
    commands.push({
      cmd: "SET_TIMELINE_NODE",
      id: nodeId,
      node: {
        id: nodeId,
        kind: "content",
        ...applyTaskBindingToNode(event, state, existing),
        contentId,
        text: newText,
        segments: parseContentSegments(contentId, newText),
        viewBindings: existing?.viewBindings,
        ts: timestamp,
      },
    });
    return commands;
  }

  if (type === "content.end" && event.contentId) {
    const contentId = String(event.contentId);
    const nodeId = ensureMappedNode({
      reuseTerminal: event.status === "failed",
      currentNodeId: state.getContentNodeId(contentId),
      getNode: state.getTimelineNode,
      setMapCommand: { cmd: "SET_CONTENT_NODE_ID", contentId, nodeId: "" },
      prefix: "content",
      commands,
      state,
    });
    const existing = state.getTimelineNode(nodeId);

    const finalText =
      typeof event.text === "string" && event.text.trim()
        ? event.text
        : state.getNodeText(nodeId);
    commands.push({
      cmd: "SET_TIMELINE_NODE",
      id: nodeId,
      node: {
        id: nodeId,
        kind: "content",
        ...applyTaskBindingToNode(event, state, existing),
        contentId,
        text: finalText,
        segments: parseContentSegments(contentId, finalText),
        viewBindings: existing?.viewBindings,
        status: "completed",
        ...streamEndFailure(event, existing),
        ts: timestamp,
      },
    });
    return commands;
  }

  if (type === "content.snapshot" && event.contentId) {
    const contentId = String(event.contentId);
    const nodeId = ensureMappedNode({
      reuseTerminal: event.status === "failed",
      currentNodeId: state.getContentNodeId(contentId),
      getNode: state.getTimelineNode,
      setMapCommand: { cmd: "SET_CONTENT_NODE_ID", contentId, nodeId: "" },
      prefix: "content",
      commands,
      state,
    });
    const text = typeof event.text === "string" ? event.text : "";
    const existing = state.getTimelineNode(nodeId);

    commands.push({
      cmd: "SET_TIMELINE_NODE",
      id: nodeId,
      node: {
        id: nodeId,
        kind: "content",
        ...applyTaskBindingToNode(event, state, existing),
        contentId,
        text,
        segments: parseContentSegments(contentId, text),
        viewBindings: Array.isArray(event.views)
          ? Object.fromEntries(readViewBindings(event.views).map((binding) => [binding.index, binding]))
          : existing?.viewBindings,
        status: "completed",
        ...streamEndFailure(event, existing),
        ts: timestamp,
      },
    });
    return commands;
  }

  if (type === "content.view" && event.contentId) {
    const contentId = String(event.contentId);
    const nodeId = ensureMappedNode({
      reuseTerminal: false,
      currentNodeId: state.getContentNodeId(contentId),
      getNode: state.getTimelineNode,
      setMapCommand: { cmd: "SET_CONTENT_NODE_ID", contentId, nodeId: "" },
      prefix: "content",
      commands,
      state,
    });
    const binding = readViewBindings([event])[0];
    const existing = state.getTimelineNode(nodeId);
    if (!binding) return commands;
    const text = state.getNodeText(nodeId);
    commands.push({
      cmd: "SET_TIMELINE_NODE",
      id: nodeId,
      node: {
        ...(existing || { id: nodeId, kind: "content", ...applyTaskBindingToNode(event, state, existing), contentId, text, segments: parseContentSegments(contentId, text), ts: timestamp }),
        viewBindings: { ...existing?.viewBindings, [binding.index]: binding },
      },
    });
    return commands;
  }

  if (type === "request.submit") {
    const origin = event.origin as Record<string, unknown> | undefined;
    if (origin?.type !== "agent") return [];
    const nodeId = `awaiting_answer_${toText(event.runId) || "run"}_${toText(event.awaitingId)}`;
    const existing = state.getTimelineNode(nodeId);
    if (!existing) commands.push({cmd: "APPEND_TIMELINE_ORDER", nodeId});
    const grant = event.accessGrant as Record<string, unknown> | undefined;
    commands.push({
      cmd: "SET_TIMELINE_NODE",
      id: nodeId,
      node: {
        ...(existing || {id: nodeId, kind: "awaiting-answer", text: "", ts: timestamp}),
        delegatedBy: toText(origin.agentKey),
        delegatedLevel: toText(grant?.accessLevel),
      },
    });
    return commands;
  }
  if (isAwaitingAnswerStreamEvent(type)) {
    const runId = toText(event.runId);
    const awaitingId = toText(event.awaitingId);
    const nodeId = awaitingId
      ? `awaiting_answer_${runId || "run"}_${awaitingId}`
      : `awaiting_answer_${state.nextCounter()}`;
    const existing = state.getTimelineNode(nodeId);
    const answer = readAwaitingAnswerText(event);

    if (!existing) {
      commands.push({ cmd: "APPEND_TIMELINE_ORDER", nodeId });
    }
    commands.push({
      cmd: "SET_TIMELINE_NODE",
      id: nodeId,
      node: {
        id: nodeId,
        kind: "awaiting-answer",
        delegatedBy: existing?.delegatedBy,
        delegatedLevel: existing?.delegatedLevel,
        ...applyTaskBindingToNode(event, state, existing),
        awaitingId,
        ...projectNotice(nodeId, (t) => ({
          title: awaitingAnswerTitle(event, t),
          text: answer || t("timeline.awaitingAnswer.noAnswer"),
        })),
        status: "completed",
        ...streamEndFailure(event, existing),
        expanded: existing?.expanded ?? false,
        ts: timestamp,
      },
    });
    return commands;
  }

  return commands;
}
