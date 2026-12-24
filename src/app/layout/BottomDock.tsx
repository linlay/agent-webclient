import { bindCssModuleClasses } from "@/shared/utils/cssModuleClasses";
import appPresentation from "@/app/layout/ShellPresentation.module.css";
import React from "react";
import { useAppState } from "@/app/state/AppContext";
import type { MainChat } from "@/features/chats/hooks/useMainChat";
import { ComposerArea } from "@/features/composer/components/ComposerArea";
import { PlanPanel } from "@/features/plan/components/PlanPanel";
import { FrontendToolContainer } from "@/features/tools/components/FrontendToolContainer";
import { ArtifactPanel } from "@/features/artifacts/components/ArtifactPanel";
import { areConversationInteractionsBlocked } from "@/features/conversation/lib/chatTransition";
import { useConversationSurface } from "@/shared/ui/ConversationSurfaceContext";
import { ConversationRegionSkeleton } from "@/features/conversation/components/ConversationRegionSkeleton";
import { PendingMailMessages } from "@/features/mailbox/components/PendingMailMessages";
const presentationClasses = bindCssModuleClasses({ ...appPresentation });


interface BottomDockProps {
	mainChat?: MainChat;
	mode?: "desktop" | "copilot";
}

const BOTTOM_DOCK_CLASS_BY_MODE = {
	desktop: presentationClasses("bottom-dock"),
	copilot:
		presentationClasses("bottom-dock tw:relative tw:bottom-auto tw:z-[22] tw:row-start-3 tw:min-w-0 tw:px-2 tw:pt-1.5"),
} as const;
const BOTTOM_DOCK_INNER_CLASS_BY_MODE = {
	desktop: presentationClasses("bottom-dock-inner"),
	copilot: presentationClasses("bottom-dock-inner tw:max-w-none"),
} as const;
const BOTTOM_DOCK_STACK_CLASS_BY_MODE = {
	desktop: presentationClasses("bottom-dock-stack"),
	copilot: presentationClasses("bottom-dock-stack tw:gap-2"),
} as const;

export const BottomDock: React.FC<BottomDockProps> = ({ mode = "desktop", mainChat }) => {
	const state = useAppState();
	const isCopilot = mode === "copilot";
	const presentation = useConversationSurface();
	const personal = !mainChat?.group;
	const transitionBlocking = personal && (presentation?.blocked ?? areConversationInteractionsBlocked(state));

	return (
		<div className={BOTTOM_DOCK_CLASS_BY_MODE[mode]}>
			<div className={BOTTOM_DOCK_INNER_CLASS_BY_MODE[mode]}>
				<div className={BOTTOM_DOCK_STACK_CLASS_BY_MODE[mode]}>
					{transitionBlocking && !presentation?.error && (
						<ConversationRegionSkeleton region="plan-tasks" phase={presentation?.phase} />
					)}
					{personal && !transitionBlocking && (
						<div className={presentationClasses("bottom-dock-artifact-rail")}>
							<ArtifactPanel />
						</div>
					)}
					{personal && !transitionBlocking && state.plan && (
						<div className={presentationClasses("bottom-dock-plan-rail")}>
							<PlanPanel />
						</div>
					)}
					{personal && !transitionBlocking && state.activeFrontendTool && (
						<div className={presentationClasses("bottom-dock-tool-rail")}>
							<FrontendToolContainer />
						</div>
					)}
					{personal && !transitionBlocking && <PendingMailMessages />}
					<fieldset className={presentationClasses("bottom-dock-composer-rail")} disabled={transitionBlocking}
						aria-disabled={transitionBlocking} {...(transitionBlocking ? { inert: "" } : {})}
						style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
						<ComposerArea
							group={mainChat?.group}
							enableNewChatContext={!isCopilot && mainChat?.mode !== "work"}
							emptyInputMinRows={isCopilot ? 3 : undefined}
							inputMaxRows={isCopilot ? 6 : undefined}
							showWonders={!isCopilot && mainChat?.mode !== "work"}
						/>
					</fieldset>
				</div>
			</div>
		</div>
	);
};
