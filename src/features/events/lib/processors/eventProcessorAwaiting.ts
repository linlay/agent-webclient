import { isAwaitingAnswerStreamEvent } from "@/shared/contracts/agentEvents";
import type { AgentEvent } from "@/shared/contracts/agentEvents";
import {
	getAwaitingItemMeta,
	maskAwaitingAnswerParams,
} from "@/features/events/lib/awaitingQuestionMeta";
import { readAwaitingAnswerErrorInfo } from "@/features/events/lib/awaitingAnswerError";
import { t } from "@/shared/i18n";
import { safeText, toText } from "@/shared/utils/eventUtils";
import type { AwaitingAnswerEnvelope } from "@/features/timeline/lib/awaitingAnswer";

export function maskStructuredAwaitingAnswers(event: AgentEvent): unknown {
	const runId = toText(event.runId);
	const awaitingId = toText(event.awaitingId);
	const rawRecord = event as Record<string, unknown>;
	const answers = rawRecord.answers;
	const approvals = rawRecord.approvals;
	const form = rawRecord.form;
	const planning = rawRecord.planning;

	if (Array.isArray(answers)) {
		const normalizedAnswers =
			!runId || !awaitingId
				? answers
				: maskAwaitingAnswerParams(
						runId,
						awaitingId,
						answers.filter(
							(item): item is any => Boolean(item) && typeof item === "object",
						),
				  ).map((item) => {
						const meta = getAwaitingItemMeta(runId, awaitingId, item.id);
						return meta?.kind === "question"
							? {
									...item,
									header: meta.header,
									question: meta.question,
							  }
							: item;
					});
		return normalizedAnswers;
	}

	if (Array.isArray(approvals) && runId && awaitingId) {
		return approvals.map((item) => {
			if (!item || typeof item !== "object") {
				return item;
			}
			const id = toText((item as Record<string, unknown>).id);
			const meta = id ? getAwaitingItemMeta(runId, awaitingId, id) : null;
			return meta?.kind === "approval"
				? {
						...item,
						command: toText((item as Record<string, unknown>).command).trim() || meta.command,
						description: toText((item as Record<string, unknown>).description).trim() || meta.description,
						ruleKey: meta.ruleKey,
				  }
				: item;
		});
	}

	if (form && typeof form === "object" && !Array.isArray(form)) {
		const meta = runId && awaitingId ? getAwaitingItemMeta(runId, awaitingId, awaitingId) : null;
		// The wire carries one form, while the timeline envelope uses an item list.
		return [{
			...form,
			id: awaitingId,
			...(meta?.kind === "form" ? { action: meta.action, title: meta.title } : {}),
		}];
	}

	if (planning && typeof planning === "object" && !Array.isArray(planning)) {
		return {
			...planning,
		};
	}

	return answers ?? approvals ?? form ?? planning;
}

export function buildAwaitingAnswerEnvelope(event: AgentEvent): unknown {
	const rawRecord = event as Record<string, unknown>;
	const status = toText(rawRecord.status);
	if (status === "error") {
		const error = readAwaitingAnswerErrorInfo(rawRecord);
		return {
			status: "error",
			error: error.code || error.message ? error : undefined,
		} satisfies AwaitingAnswerEnvelope;
	}
	const value = maskStructuredAwaitingAnswers(event);
	if (status !== "answered") return value;
	return rawRecord.planning && value && typeof value === "object" && !Array.isArray(value)
		? { status: "answered", planning: value as Record<string, unknown> } satisfies AwaitingAnswerEnvelope
		: { status: "answered", items: Array.isArray(value) ? value : [] } satisfies AwaitingAnswerEnvelope;
}

export function readAwaitingAnswerText(event: AgentEvent): string {
	const rawRecord = event as Record<string, unknown>;
	return pickEventText(
		formatAwaitingAnswerText(buildAwaitingAnswerEnvelope(event)),
		event.text,
		rawRecord.answers,
		rawRecord.approvals,
		rawRecord.form,
		rawRecord.planning,
		event.message,
	);
}

export function awaitingAnswerTitle(event: AgentEvent, translate: typeof t = t): string {
	if (!isAwaitingAnswerStreamEvent(event.type)) {
		return translate("timeline.awaitingAnswer.submitted");
	}
	if (event.status === "answered") {
		return translate("timeline.awaitingAnswer.submitted");
	}
	if (event.status !== "error") {
		return translate("timeline.awaitingAnswer.submitted");
	}
	const errorCode = readAwaitingAnswerErrorInfo(
		event as Record<string, unknown>,
	).code;
	switch (errorCode) {
		case "user_dismissed":
			return translate("timeline.awaitingAnswer.canceled");
		case "timeout":
			return translate("timeline.awaitingAnswer.timeout");
		case "invalid_submit":
			return translate("timeline.awaitingAnswer.submitFailed");
		default:
			return translate("timeline.awaitingAnswer.error");
	}
}

function pickEventText(...candidates: Array<unknown>): string {
	for (const candidate of candidates) {
		const text = safeText(candidate);
		if (text.trim()) {
			return text;
		}
	}
	return "";
}

function formatAwaitingAnswerText(value: unknown): string {
	if (value === null || value === undefined) {
		return "";
	}
	if (typeof value === "string") {
		const trimmed = value.trim();
		if (!trimmed) {
			return "";
		}
		try {
			const parsed = JSON.parse(trimmed);
			return typeof parsed === "string"
				? parsed
				: JSON.stringify(parsed, null, 2);
		} catch {
			return value;
		}
	}
	try {
		return JSON.stringify(value, null, 2);
	} catch {
		return safeText(value);
	}
}
