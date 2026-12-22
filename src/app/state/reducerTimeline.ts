import { reduceArtifactsState } from "@/features/artifacts/lib/artifactsState";
import { reduceOverviewState } from "@/features/overview/lib/overviewState";
import { reduceToolsState } from "@/features/tools/lib/toolsState";
import { reduceTimelineState as reduceTimelineDomainState } from "@/features/timeline/lib/timelineState";
import type { AppAction } from "@/app/state/actions";
import type { AppState } from "@/app/state/types";

export function reduceTimelineState(
	state: AppState,
	action: AppAction,
): AppState | null {
	return reduceArtifactsState(state, action)
		?? reduceOverviewState(state, action)
		?? reduceToolsState(state, action)
		?? reduceTimelineDomainState(state, action);
}
