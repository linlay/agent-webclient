import { upsertFileChange, type FileChangeSummary } from "@/shared/utils/fileChangeSummary";

export { upsertFileChange, type FileChangeSummary };

export interface OverviewState {
  fileChanges: FileChangeSummary[];
}

export type OverviewAction = { type: "UPSERT_FILE_CHANGE"; fileChange: FileChangeSummary };
export function createInitialOverviewState(): OverviewState { return { fileChanges: [] }; }
export function reduceOverviewState<S extends OverviewState>(state: S, action: OverviewAction): S;
export function reduceOverviewState<S extends OverviewState>(state: S, action: { type: string }): S | null;
export function reduceOverviewState<S extends OverviewState>(state: S, input: { type: string }): S | null {
  const action = input as OverviewAction;
  switch (action.type) {
    case "UPSERT_FILE_CHANGE":
      return { ...state, fileChanges: upsertFileChange(state.fileChanges, action.fileChange) };
    default: return null;
  }
}
