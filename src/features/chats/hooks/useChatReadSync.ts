import { useCallback, useEffect, useMemo, useRef } from "react";
import { useAppContext } from "@/app/state/AppContext";
import type { Chat } from "@/features/chats/lib/chatState";
import { resolveStorageIdentity } from "@/shared/data/auth/storageIdentity";
import { markChatRead } from "@/shared/data";
import {
	normalizeChatReadState,
	upsertAgentUnreadCount,
} from "@/features/chats/lib/chatReadState";

function isObjectRecord(value: unknown): value is Record<string, unknown> {
	return value != null && typeof value === "object";
}

export function shouldAutoMarkChatRead(
	chat: Pick<Chat, "chatId" | "read"> | null | undefined,
): boolean {
	return Boolean(String(chat?.chatId || "").trim()) && chat?.read?.isRead === false;
}

export function getAutoReadTriggerKey(
	chat:
		| Pick<Chat, "chatId" | "lastRunId" | "updatedAt" | "read">
		| null
		| undefined,
): string {
	if (!shouldAutoMarkChatRead(chat)) {
		return "";
	}

	return [
		String(chat?.chatId || "").trim(),
		String(chat?.lastRunId || "").trim(),
		String(chat?.read?.readRunId || "").trim(),
	].join("|");
}

export function isChatContentCommitted(input: {
	chatId: string;
	blocked?: boolean;
	transition: { targetChatId?: string; phase?: string } | null | undefined;
}): boolean {
	const chatId = String(input.chatId || "").trim();
	if (!chatId || input.blocked) return false;
	if (!input.transition) return true;
	return (
		String(input.transition.targetChatId || "").trim() === chatId &&
		input.transition.phase === "ready"
	);
}

export function useChatReadSync(visible = true): void {
	const { state, dispatch, stateRef } = useAppContext();
	const lastAutoReadTriggerKeyRef = useRef("");

	const syncMarkReadResult = useCallback(
		(chatId: string, data: unknown) => {
			if (!isObjectRecord(data)) {
				return;
			}

			const read = normalizeChatReadState(data.read);
			if (read) {
				dispatch({ type: "UPSERT_CHAT", chat: { chatId, read } });
			}

			const agentKey = String(data.agentKey || "").trim();
			const agentUnreadCount = Number(data.agentUnreadCount);
			if (!agentKey || !Number.isFinite(agentUnreadCount) || agentUnreadCount < 0) {
				return;
			}
			const nextAgents = upsertAgentUnreadCount(
				stateRef.current.agents,
				agentKey,
				agentUnreadCount,
			);
			if (nextAgents !== stateRef.current.agents) {
				dispatch({ type: "SET_AGENTS", agents: nextAgents });
			}
		},
		[dispatch, stateRef],
	);

	const autoMarkReadIfNeeded = useCallback(
		async (chat: Chat | undefined) => {
			if (!shouldAutoMarkChatRead(chat)) {
				return;
			}
			const identity = resolveStorageIdentity(stateRef.current.accessToken);
			try {
				const response = await markChatRead({
					chatId: String(chat?.chatId || "").trim(),
					runId: String(chat?.lastRunId || "").trim() || undefined,
				});
				const current = stateRef.current.chats.find(row => row.chatId === chat?.chatId);
				if (identity !== resolveStorageIdentity(stateRef.current.accessToken) || !current ||
					current.read?.isRead || current.lastRunId !== chat?.lastRunId || current.read?.manualUnreadAt !== chat?.read?.manualUnreadAt) return;
				syncMarkReadResult(String(chat?.chatId || "").trim(), response.data);
			} catch (error) {
				dispatch({
					type: "APPEND_DEBUG",
					line: `[markRead error] ${(error as Error).message}`,
				});
			}
		},
		[dispatch, stateRef, syncMarkReadResult],
	);

	const activeChat = useMemo(
		() =>
			state.chats.find(
				(chat) => String(chat?.chatId || "") === String(state.chatId || ""),
			),
		[state.chatId, state.chats],
	);
	const autoReadTriggerKey = useMemo(
		() => isChatContentCommitted({
			chatId: String(state.chatId || ""),
			blocked: !visible || state.chatSurfaceBlocked || (state.manuallyUnreadId === state.chatId && activeChat?.read?.manualUnreadAt !== undefined),
			transition: state.chatTransition,
		})
			? getAutoReadTriggerKey(activeChat)
			: "",
		[visible, activeChat, state.manuallyUnreadId, state.chatId, state.chatSurfaceBlocked, state.chatTransition],
	);

	useEffect(() => {
		// A later visit can have the same Run and cursor after a manual reset.
		if (!autoReadTriggerKey) lastAutoReadTriggerKeyRef.current = "";
		if (
			!autoReadTriggerKey ||
			!activeChat ||
			lastAutoReadTriggerKeyRef.current === autoReadTriggerKey
		) {
			return;
		}
		lastAutoReadTriggerKeyRef.current = autoReadTriggerKey;
		void autoMarkReadIfNeeded(activeChat);
	}, [activeChat, autoMarkReadIfNeeded, autoReadTriggerKey]);
}
