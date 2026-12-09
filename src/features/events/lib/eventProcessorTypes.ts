import type { FileChangeSummary } from "@/features/overview/lib/overviewState";
import type { Plan, PlanRuntime } from "@/features/plan/lib/planState";
import type { PublishedArtifact } from "@/features/artifacts/lib/artifactsState";
import type { TaskItemMeta } from "@/features/tasks/lib/tasksState";
import type { TimelineNode } from "@/features/timeline/lib/timelineState";
import type { ToolState } from "@/features/tools/lib/toolsState";
import type { t } from "@/shared/i18n";

export interface EventProcessorState {
	getContentNodeId(contentId: string): string | undefined;
	getReasoningNodeId(reasoningKey: string): string | undefined;
	getToolNodeId(toolId: string): string | undefined;
	getToolState(toolId: string): ToolState | undefined;
	getTimelineNode(nodeId: string): TimelineNode | undefined;
	getNodeText(nodeId: string): string;
	nextCounter(): number;
	peekCounter(): number;
	activeReasoningKey: string;
	chatId: string;
	runId: string;
	agentKey?: string;
	currentRunningPlanTaskId?: string;
	getTaskItem(taskId: string): TaskItemMeta | undefined;
	getActiveTaskIds(): string[];
	getPlanTaskDescription?(taskId: string): string | undefined;
	getPlanId?(): string | undefined;
}

export interface EventProcessorConfig {
	mode: "live" | "replay";
	reasoningExpandedDefault: boolean;
	projectNotice?: ProjectEventNotice;
}

export interface EventNotice {
	text: string;
	title?: string;
	tooltip?: string;
}

export type EventNoticeFormatter = (translate: typeof t) => EventNotice;
export type ProjectEventNotice = (nodeId: string, format: EventNoticeFormatter) => EventNotice;

export type EventCommand =
	| { cmd: "SET_MODEL_RETRY"; node?: TimelineNode }
	| { cmd: "SET_RUN_ACTIVITY"; node?: TimelineNode }
	| { cmd: "SET_CHAT_ID"; chatId: string }
	| { cmd: "SET_RUN_ID"; runId: string }
	| { cmd: "SET_CHAT_AGENT"; chatId: string; agentKey: string }
	| { cmd: "SET_CONTENT_NODE_ID"; contentId: string; nodeId: string }
	| { cmd: "SET_REASONING_NODE_ID"; reasoningId: string; nodeId: string }
	| { cmd: "SET_TOOL_NODE_ID"; toolId: string; nodeId: string }
	| { cmd: "APPEND_TIMELINE_ORDER"; nodeId: string }
	| { cmd: "SET_TIMELINE_NODE"; id: string; node: TimelineNode }
	| { cmd: "SET_TOOL_STATE"; toolId: string; state: ToolState }
	| { cmd: "SET_ACTIVE_REASONING_KEY"; key: string }
	| { cmd: "UPSERT_ARTIFACT"; artifact: PublishedArtifact }
	| { cmd: "UPSERT_FILE_CHANGE"; fileChange: FileChangeSummary }
	| { cmd: "SET_PLAN"; plan: Plan | null; resetRuntime: boolean }
	| { cmd: "SET_PLAN_RUNTIME"; taskId: string; runtime: PlanRuntime }
	| { cmd: "SET_TASK_ITEM_META"; taskId: string; task: TaskItemMeta }
	| { cmd: "ADD_ACTIVE_TASK_ID"; taskId: string }
	| { cmd: "REMOVE_ACTIVE_TASK_ID"; taskId: string }
	| { cmd: "SET_PLAN_CURRENT_RUNNING_TASK_ID"; taskId: string }
	| { cmd: "SET_PLAN_LAST_TOUCHED_TASK_ID"; taskId: string }
	| {
			cmd: "USER_MESSAGE";
      mail?: TimelineNode["mail"];
      inbound?: TimelineNode["inbound"];
			nodeId: string;
			text: string;
			ts: number;
			variant: "default" | "steer" | "remember" | "learn" | "compact";
			attachments?: TimelineNode["attachments"];
      references?: unknown[];
			steerId?: string;
			taskId?: string;
			taskName?: string;
			taskGroupId?: string;
			subAgentKey?: string;
	  }
	| {
			cmd: "SYSTEM_ERROR";
			nodeId: string;
			text: string;
			ts: number;
			errorDetail?: TimelineNode["errorDetail"];
	  }
	| { cmd: "SYSTEM_MESSAGE"; variant?: "compact"; nodeId: string; text: string; tooltip?: string; ts: number };
