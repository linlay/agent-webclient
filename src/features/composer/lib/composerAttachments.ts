import type { StateSetter } from "@/shared/contracts/stateInterop";
import {
	createRequestId,
	extractUploadChatId,
	extractUploadReferences,
	uploadFile,
} from "@/shared/data";
import {
	formatAttachmentSize,
	getAttachmentKind,
	getAttachmentKindLabel,
} from "@/features/artifacts/lib/attachmentUtils";
import { normalizeTimelineAttachments } from "@/features/events/lib/timelineAttachments";
import { t as runtimeT } from "@/shared/i18n";
import type { TranslateParams } from "@/shared/i18n";

type Translate = (key: string, params?: TranslateParams) => string;

export interface ComposerAttachment {
	id: string;
	name: string;
	size: number;
	type?: string;
	mimeType?: string;
	resourceUrl?: string;
	previewUrl?: string;
	status: "staged" | "uploading" | "ready" | "error";
	error: string;
	references: unknown[];
}

export interface ComposerContextReferenceInput {
	type: "chat" | "skill" | "kbase" | "space_document";
	id: string;
	name: string;
	url?: string;
	meta?: Record<string, unknown>;
}

export type { ComposerRequiredSkill } from "@/features/composer/lib/composerState";

export function createComposerContextAttachment(
	reference: ComposerContextReferenceInput,
): ComposerAttachment {
	const normalizedReference = {
		type: reference.type,
		id: String(reference.id || "").trim(),
		name: String(reference.name || reference.id || "").trim(),
		...(String(reference.url || "").trim()
			? { url: String(reference.url || "").trim() }
			: {}),
		...(reference.meta ? { meta: { ...reference.meta } } : {}),
	};
	return {
		id: `${normalizedReference.type}:${normalizedReference.id}`,
		name: normalizedReference.name,
		size: 0,
		type: normalizedReference.type,
		resourceUrl: normalizedReference.url,
		status: "ready",
		error: "",
		references: [normalizedReference],
	};
}

export function createAttachmentPreviewUrl(file: File): string {
	if (getAttachmentKind({ name: file.name, mimeType: file.type }) !== "image") {
		return "";
	}

	if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
		return "";
	}

	try {
		return URL.createObjectURL(file);
	} catch {
		return "";
	}
}

export function revokeAttachmentPreviewUrl(previewUrl?: string): void {
	if (
		!previewUrl ||
		!previewUrl.startsWith("blob:") ||
		typeof URL === "undefined" ||
		typeof URL.revokeObjectURL !== "function"
	) {
		return;
	}

	URL.revokeObjectURL(previewUrl);
}

export function getComposerAttachmentSubtitle(
	attachment: ComposerAttachment,
	showReadyMeta = false,
	t: Translate = runtimeT,
): string {
	if (attachment.type === "chat") {
		return t("composer.reference.kind.chat");
	}
	if (attachment.type === "url") {
		return t("composer.reference.kind.url");
	}
	if (attachment.status === "error") {
		return attachment.error || t("attachments.error.uploadFailed");
	}

	if (attachment.status === "uploading") {
		return t("attachments.status.uploadingWithType", {
			kind: getAttachmentKindLabel(attachment, t),
		});
	}

	const sizeText = formatAttachmentSize(attachment.size);
	if (showReadyMeta) {
		return sizeText
			? `${getAttachmentKindLabel(attachment, t)} · ${sizeText}`
			: getAttachmentKindLabel(attachment, t);
	}

	if (getAttachmentKind(attachment) === "image") {
		return "";
	}

	return sizeText
		? `${getAttachmentKindLabel(attachment, t)} · ${sizeText}`
		: getAttachmentKindLabel(attachment, t);
}

export function createPendingComposerAttachments(
	files: File[],
): ComposerAttachment[] {
	return files.map((file) => ({
		id: createRequestId("upload"),
		name: file.name,
		size: file.size,
		type: getAttachmentKind({
			name: file.name,
			mimeType: file.type,
		}),
		mimeType: file.type || undefined,
		resourceUrl: "",
		previewUrl: createAttachmentPreviewUrl(file),
		status: "uploading",
		error: "",
		references: [],
	}));
}

function getAttachmentNameKey(name: string): string {
	return String(name || "").trim();
}

export function keepLatestFilesByName(files: File[]): File[] {
	const seen = new Set<string>();
	const latestFiles: File[] = [];

	for (let index = files.length - 1; index >= 0; index -= 1) {
		const file = files[index];
		const nameKey = getAttachmentNameKey(file.name);
		if (!nameKey || seen.has(nameKey)) {
			continue;
		}
		seen.add(nameKey);
		latestFiles.push(file);
	}

	return latestFiles.reverse();
}

export function getComposerAttachmentNameKey(
	attachment: Pick<ComposerAttachment, "name">,
): string {
	return getAttachmentNameKey(attachment.name);
}

export interface ComposerUploadDraft { first?: ReturnType<typeof uploadFile> }

export async function uploadComposerAttachments(input: {
	files: File[];
	nextAttachments: ComposerAttachment[];
	attachmentChatId: string;
	agentKey?: string;
	draft?: ComposerUploadDraft;
	setAttachments: StateSetter<ComposerAttachment[]>;
	setAttachmentChatId: (chatId: string) => void;
	isLatestAttachment?: (attachment: ComposerAttachment) => boolean;
}): Promise<boolean> {
	const {
		files,
		nextAttachments,
		attachmentChatId,
		agentKey,
		draft,
		setAttachments,
		setAttachmentChatId,
		isLatestAttachment,
	} = input;

	let nextChatId = String(attachmentChatId || "").trim();
	let allSucceeded = true;
	for (const [index, attachment] of nextAttachments.entries()) {
		const file = files[index];
		try {
			if (!nextChatId && draft?.first) nextChatId = extractUploadChatId((await draft.first).data);
			if (isLatestAttachment && !isLatestAttachment(attachment)) { allSucceeded = false; continue; }
			const pending = uploadFile({
				file, agentKey, filename: file.name, requestId: attachment.id, chatId: nextChatId || undefined,
			});
			if (!nextChatId && draft) {
				draft.first = pending;
				pending.catch(() => { if (draft.first === pending) delete draft.first; });
			}
			const response = await pending;
			if (isLatestAttachment && !isLatestAttachment(attachment)) { allSucceeded = false; continue; }
			nextChatId = extractUploadChatId(response.data);
			setAttachmentChatId(nextChatId);
			const references = extractUploadReferences(response.data);
			const [normalizedAttachment] = normalizeTimelineAttachments(references);
			const attachmentType = getAttachmentKind({
				name: normalizedAttachment?.name || attachment.name,
				mimeType: normalizedAttachment?.mimeType || attachment.mimeType,
				type: normalizedAttachment?.type || attachment.type,
			});
			setAttachments((current) =>
				current.map((item) =>
					item.id === attachment.id
						? {
								...item,
								size: normalizedAttachment?.size ?? item.size,
								type: attachmentType,
								mimeType: normalizedAttachment?.mimeType || item.mimeType,
								resourceUrl: normalizedAttachment?.url || item.resourceUrl,
								status: "ready",
								error: "",
								references,
						  }
						: item,
				),
			);
		} catch (error) {
			if (isLatestAttachment && !isLatestAttachment(attachment)) { allSucceeded = false; continue; }
			allSucceeded = false;
			setAttachments((current) =>
				current.map((item) =>
					item.id === attachment.id
						? {
								...item,
								status: "error",
								error: (error as Error).message || runtimeT("attachments.error.uploadFailed"),
								references: [],
						  }
						: item,
				),
			);
		}
	}
	return allSucceeded;
}
