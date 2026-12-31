import { useCallback } from "react";
import type { AppAction } from "@/app/state/AppContext";
import type { AppState } from "@/app/state/AppContext";
import {
	type SlashCommandAvailability,
	type SlashCommandId,
	isSlashCommandDisabled,
	isSlashCommandFeatureEnabled,
} from "@/features/composer/lib/slashCommands";
import { useSettingsOverlayActions } from "@/features/settings/components/SettingsOverlayProvider";
import { useOpenTarget } from "@/features/surfaces/hooks/useOpenTarget";

export function useSlashCommandExecution(input: {
	slashAvailability: SlashCommandAvailability;
	closeMention: () => void;
	latestQueryText: string;
	resetForNewConversation: () => void;
	dispatch: (action: AppAction) => void;
	toggleVoiceMode: () => void;
	submitCompactCommand: () => Promise<void>;
	inputValue?: string;
	setInputValue: (value: string) => void;
	setSlashDismissed: (dismissed: boolean) => void;
	openBTW: () => void | Promise<void>;
	showChatDetails: () => void;
	state: Pick<
		AppState,
		"rightSidebarOpen" | "planningMode" | "chatId" | "usagePopoverOpen"
		| "runId"
	> &
		Partial<Pick<AppState, "editingMode">>;
}) {
	const {
		slashAvailability,
		closeMention,
		latestQueryText,
		resetForNewConversation,
		dispatch,
		toggleVoiceMode,
		submitCompactCommand,
		inputValue,
		setInputValue,
		setSlashDismissed,
		openBTW,
		showChatDetails,
		state,
	} = input;
	const { openOverlay } = useSettingsOverlayActions();
	const openTarget = useOpenTarget();

	return useCallback(
		async (commandId: SlashCommandId) => {
			if (!isSlashCommandFeatureEnabled(commandId)) {
				return;
			}
			if (isSlashCommandDisabled(commandId, slashAvailability)) {
				return;
			}
			if (commandId === "btw") {
				await openBTW();
				return;
			}

			setSlashDismissed(true);
			if (commandId === "compact" && inputValue?.startsWith("/") && inputValue.trim().toLowerCase() !== "/compact") {
				// Completing a partial command leaves room to type a focus.
				setInputValue("/compact ");
				closeMention();
				return;
			}
			setInputValue("");
			closeMention();

			switch (commandId) {
				case "compact":
					await submitCompactCommand();
					return;
				case "new":
					resetForNewConversation();
					return;
				case "debug":
					if (state.chatId) {
						openTarget({
							version: 1,
							kind: "debug",
							chatId: state.chatId,
							toggle: true,
						});
					}
					return;
				case "voice":
					toggleVoiceMode();
					return;
				case "settings":
					openOverlay("settings");
					return;
				case "plan":
					dispatch({
						type: "SET_PLANNING_MODE",
						chatId: state.chatId,
						enabled: !state.planningMode,
						persist: true,
					});
					return;
				case "editing":
					dispatch({
						type: "SET_EDITING_MODE",
						enabled: state.editingMode !== true,
					});
					return;
				case "usage":
					dispatch({
						type: "SET_USAGE_POPOVER_OPEN",
						open: !state.usagePopoverOpen,
					});
					return;
				case "detail":
					showChatDetails();
					return;
			}
		},
		[
			closeMention,
			dispatch,
			latestQueryText,
			resetForNewConversation,
			setInputValue,
			setSlashDismissed,
			slashAvailability,
			state,
			submitCompactCommand,
			inputValue,
			toggleVoiceMode,
			openOverlay,
			openBTW,
			showChatDetails,
			openTarget,
		],
	);
}
