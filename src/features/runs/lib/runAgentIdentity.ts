import type { AgentEvent } from "@/shared/contracts/agentEvents";
import type { Chat } from "@/features/chats/lib/chatState";
import { toText } from "@/shared/utils/eventUtils";

// Only primary query, run and usage events may supply main Chat metadata.
export function isMainRunEvent(event: Record<string, unknown>, chatId = ""): boolean {
	const lane = toText(event.lane);
	const kind = toText(event.kind);
	return (!chatId || !event.chatId || toText(event.chatId) === chatId)
		&& !event.taskId && !event.subAgentKey && !event.sideId && !event.btwId
		&& (!lane || lane === "main") && (!kind || kind === "main");
}

export function bindRunAgentKey(
	source: Map<string, string>,
	runId: string,
	agentKey: string,
): Map<string, string> {
	const normalizedRunId = toText(runId);
	const normalizedAgentKey = toText(agentKey);
	if (!normalizedRunId || !normalizedAgentKey) {
		return source;
	}
	if (source.get(normalizedRunId) === normalizedAgentKey) {
		return source;
	}
	const next = new Map(source);
	next.set(normalizedRunId, normalizedAgentKey);
	return next;
}

export function readRunAgentKeyFromEvent(
	event: AgentEvent,
): { runId: string; agentKey: string } | null {
	if (event.taskId || event.subAgentKey) return null;
	const runId = toText(event.runId);
	const agentKey = toText(event.agentKey);
	return runId && agentKey ? { runId, agentKey } : null;
}

export function resolveRunAgentKey(input: {
	runId?: unknown;
	metadataAgentKey?: unknown;
	runAgentById?: Map<string, string>;
	routingAgentKey?: unknown;
	currentRunAgentKey?: unknown;
	chatId?: unknown;
	chatAgentById?: Map<string, string>;
	chats?: Array<Partial<Chat>>;
	fallbackAgentKey?: unknown;
}): string {
	const runId = toText(input.runId);
	return (
		toText(input.metadataAgentKey)
		|| (runId ? toText(input.runAgentById?.get(runId)) : "")
		|| toText(input.routingAgentKey)
		|| toText(input.currentRunAgentKey)
		|| resolveChatAgentKey(input)
		|| toText(input.fallbackAgentKey)
	);
}

export function resolveChatAgentKey(input: {
	chatId?: unknown;
	chatAgentById?: Map<string, string>;
	chats?: Array<Partial<Chat>>;
}): string {
	const chatId = toText(input.chatId);
	if (!chatId) {
		return "";
	}
	const chat = input.chats?.find((item) => toText(item?.chatId) === chatId);
	return (
		toText(chat?.agentKey)
		|| toText(chat?.firstAgentKey)
		|| toText(input.chatAgentById?.get(chatId))
	);
}
