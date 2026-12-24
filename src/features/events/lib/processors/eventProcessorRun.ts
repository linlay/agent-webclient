import { readReferences, readRequestQueryText } from "@/features/events/lib/eventFields";
import { classifyInput } from "@/features/events/lib/inputSource";
import { MODEL_RETRY_NODE_ID, RUN_ACTIVITY_NODE_ID } from "@/shared/ui/modelRetry";
import type { AgentEvent, AIContextCompactEvent } from "@/shared/contracts/agentEvents";
import type {
  EventCommand,
  EventProcessorConfig,
  EventProcessorState,
} from "@/features/events/lib/eventProcessorTypes";
import { hasTimelineAttachmentContent, normalizeTimelineAttachments } from "@/features/events/lib/timelineAttachments";
import { safeText, toText } from "@/shared/utils/eventUtils";
import { applyTaskBindingToNode, formatEventNotice } from "@/features/events/lib/processors/eventProcessorShared";
import { formatCompactStats } from "@/shared/utils/contextCompactStats";
import { formatPlatformErrorForDisplay, normalizePlatformError } from "@/shared/data/errors/platformError";

export function processRunEvent(
  event: AgentEvent,
  state: EventProcessorState,
  config: EventProcessorConfig,
): EventCommand[] {
  const commands: EventCommand[] = [];
  const timestamp = event.timestamp ?? 0;
  const type = toText(event.type);
  const projectNotice = config.projectNotice ?? formatEventNotice;

  if (type === "run.activity") {
    const retry = event.retry as Record<string, unknown> | undefined;
    if (!retry) {
      // A progress activity replaces the previous one; it is live only. An
      // empty message means the user is reading output, so the line goes.
      const text = toText(event.message);
      if (config.mode === "replay") return commands;
      if (!text) {
        commands.push({cmd: "SET_RUN_ACTIVITY"});
        return commands;
      }
      commands.push({cmd: "SET_RUN_ACTIVITY", node: {
        id: RUN_ACTIVITY_NODE_ID, kind: "message", role: "system", systemMessageLevel: "activity",
        runId: toText(event.runId) || state.runId, taskId: toText(event.taskId), ts: timestamp, text,
      }});
      return commands;
    }
    const delayMs = Number(retry?.delayMs);
    const attempt = Number(retry?.attempt);
    const maxAttempts = Number(retry?.maxAttempts);
    if (!Number.isFinite(delayMs) || delayMs <= 0 || !Number.isInteger(attempt) || attempt < 2 ||
        !Number.isInteger(maxAttempts) || maxAttempts < attempt) return commands;
    // Old Platform versions only provide reason; retain a useful code-based fallback.
    const reason = toText(retry?.reason);
    const error = retry?.error && typeof retry.error === "object"
      ? retry.error as Record<string, unknown>
      : {code: reason.startsWith("stream_ended_") ? "provider_stream_failed" : reason === "model_stream_idle_timeout" ? "provider_timeout" : reason,
         diagnostics: {reason}};
    const tooltip = normalizePlatformError(error).technicalText;
    commands.push({cmd: "SET_MODEL_RETRY", node: {
      id: MODEL_RETRY_NODE_ID, kind: "message", role: "system", systemMessageLevel: "info",
      runId: toText(event.runId) || state.runId, taskId: toText(event.taskId), ts: timestamp,
      ...projectNotice(MODEL_RETRY_NODE_ID, (t) => {
        const display = formatPlatformErrorForDisplay({...error, retryable: false}, t);
        const waiting = t("modelRetry.waiting", {attempt: attempt - 1, total: maxAttempts - 1, seconds: delayMs / 1000});
        return { text: `${display.message} ${waiting}`, tooltip };
      }),
    }});
    return commands;
  }

  if (type === "request.query") {
    const display = classifyInput(event, state.agentKey);
    const automationLetter = display.kind === "inbound" && display.inbound.automation;
    if (event.hidden === true && (!automationLetter || (event.lane && event.lane !== "main"))) return commands;
    const text = readRequestQueryText(event);
    const attachments = normalizeTimelineAttachments(
      readReferences(event),
    );
    if (!text && attachments.length === 0) return commands;
    const counter = state.nextCounter();
    const suffix = toText(event.requestId) || String(counter);
    // Attach snapshots and live delivery can echo the same request again.
    // Match request.steer: the request identity owns a single timeline node.
    if (state.getTimelineNode(`user_${suffix}`)) return commands;
    const taskBinding = applyTaskBindingToNode(event, state, undefined);
    // A child Chat's reply is only marked; its body never enters the timeline.
    const childInbound = display.kind === "inbound" && display.inbound.child;
    commands.push({
      cmd: "USER_MESSAGE",
      ...(display.kind === "ask" ? { mail: display.mail } : {}),
      ...(display.kind === "inbound" ? { inbound: display.inbound } : {}),
      references: childInbound ? undefined : readReferences(event),
      nodeId: `user_${suffix}`,
      text: childInbound ? "" : text,
      ts: timestamp,
      variant: "default",
      attachments: !childInbound && attachments.length > 0 ? attachments : undefined,
      ...(taskBinding.taskId ? taskBinding : {}),
    });
    return commands;
  }

  if (type === "request.steer") {
    const text = safeText(event.message);
    const attachments = normalizeTimelineAttachments(event.references);
    if (!text.trim() && !hasTimelineAttachmentContent(attachments)) return commands;
    const counter = config.mode === "replay" ? state.nextCounter() : null;
    // A steer joins the running Run whichever entry sent it; JSONL replay
    // carries the same steerId, so live and history share one node.
    const variant = "steer";
    const prefix = "steer";
    const suffix =
      toText(event.steerId) || toText(event.requestId) || String(counter ?? Date.now());
    if (state.getTimelineNode(`${prefix}_${suffix}`)) return commands;
    if (event.chatId) commands.push({ cmd: "SET_CHAT_ID", chatId: event.chatId });
    if (event.runId) commands.push({ cmd: "SET_RUN_ID", runId: String(event.runId) });
    const display = classifyInput(event, state.agentKey);
    const childInbound = display.kind === "inbound" && display.inbound.child;
    commands.push({
      cmd: "USER_MESSAGE",
      ...(display.kind === "ask" ? { mail: display.mail } : {}),
      ...(display.kind === "inbound" ? { inbound: display.inbound } : {}),
      references: childInbound ? undefined : readReferences(event),
      nodeId: `${prefix}_${suffix}`,
      text: childInbound ? "" : text,
      ts: timestamp,
      variant,
      steerId: variant === "steer" ? toText(event.steerId) || suffix : undefined,
      attachments: childInbound ? undefined : attachments,
    });
    return commands;
  }

  if (type === "compact.complete") {
    const compactId = toText(event.compactId) || String(config.mode === "replay" ? state.nextCounter() : Date.now());
    const nodeId = `compact_${compactId}`;
    if (state.getTimelineNode(nodeId)) return commands;
    const source = toText(event.summarySource) || "unknown";
    const level = toText(event.level) || "summary";
    commands.push({
      cmd: "SYSTEM_MESSAGE",
      variant: "compact",
      nodeId,
      ...projectNotice(nodeId, (t) => {
        if (level === "reset") return { text: t("work.resetDone") };
        const textParts = [
          level === "l1_tools"
            ? t("contextCompact.toolsCompleted")
            : t("contextCompact.summaryCompleted"),
        ];
        if (level === "summary") {
          textParts.push(t("contextCompact.summarySource", {
            source: source === "deterministic_fallback"
              ? t("contextCompact.source.deterministicFallback")
              : t("contextCompact.source.model"),
          }));
        }
        const stats = formatCompactStats(event as AIContextCompactEvent, t);
        return {
          text: [...textParts, ...stats].join(" · "),
          ...(stats.length > 0 ? { tooltip: t("contextCompact.reductionTooltip") } : {}),
        };
      }),
      ts: timestamp,
    });
    return commands;
  }

  if (type === "compact.failed") {
    const compactId = toText(event.compactId) || String(config.mode === "replay" ? state.nextCounter() : Date.now());
    const nodeId = `compact_failed_${compactId}`;
    if (state.getTimelineNode(nodeId)) return commands;
    commands.push({
      cmd: "SYSTEM_ERROR",
      nodeId,
      ...projectNotice(nodeId, (t) => ({
        text: t("contextCompact.failed", {
          detail:
            toText((event as AIContextCompactEvent).error?.message) ||
            (event.detail === "summary_input_too_large"
              ? t("contextCompact.summaryInputTooLargeDetail")
              : safeText((event as Record<string, unknown>).detail)) ||
            safeText((event as Record<string, unknown>).error) ||
            t("contextCompact.unknownError"),
        }),
      })),
      errorDetail: event.error ? normalizePlatformError(event) : undefined,
      ts: timestamp,
    });
    return commands;
  }

  if (type === "compact.start") {
    return commands;
  }

  if (type === "run.start") {
    if (event.runId) commands.push({ cmd: "SET_RUN_ID", runId: event.runId });
    if (event.chatId) commands.push({ cmd: "SET_CHAT_ID", chatId: event.chatId });
    if (event.agentKey && (event.chatId || state.chatId)) {
      commands.push({
        cmd: "SET_CHAT_AGENT",
        chatId: event.chatId || state.chatId,
        agentKey: String(event.agentKey),
      });
    }
    return commands;
  }

  if (type === "run.error" || type === "run.complete" || type === "run.cancel") {
    if (type === "run.error" && event.error) {
      const nodeId = `sys_${config.mode === "replay" ? state.nextCounter() : Date.now()}`;
      commands.push({
        cmd: "SYSTEM_ERROR",
        nodeId,
        ...projectNotice(nodeId, (t) => ({ text: formatPlatformErrorForDisplay(event, t).message })),
        errorDetail: normalizePlatformError(event),
        ts: timestamp,
      });
    }
    return commands;
  }

  return commands;
}
