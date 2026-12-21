import type {
  AIAwaitApproval,
  AIAwaitForm,
  AIAwaitPlan,
  AIAwaitQuestion,
} from "@/shared/contracts/agentEvents";
import { ViewRendererEnum } from "@/shared/contracts/agentEvents";
import type { RunOwner } from "@/shared/data/runOwner";

export interface ToolState {
  toolId: string;
  argsBuffer: string;
  agentKey: string;
  toolLabel?: string;
  toolName: string;
  toolType: string;
  viewKey: string;
  toolTimeout: number | null;
  toolParams: Record<string, unknown> | null;
  description: string;
  runId: string;
}

export interface ActiveFrontendTool {
  key: string;
  runId: string;
  agentKey: string;
  owner?: RunOwner;
  toolId: string;
  viewKey: string;
  toolType: string;
  toolLabel?: string;
  toolName: string;
  description: string;
  toolTimeout: number | null;
  toolParams: Record<string, unknown>;
  loading: boolean;
  loadError: string;
  viewHtml: string;
}

export type ActiveAwaitingResolutionReason = "timeout" | "remote_answered";

interface ActiveAwaitingBase {
  key: string;
  awaitingId: string;
  runId: string;
  agentKey: string;
  owner?: RunOwner;
  timeout: number | null;
  createdAt?: number | null;
  resolutionReason?: ActiveAwaitingResolutionReason;
  pendingSubmitId?: string;
}

export interface QuestionActiveAwaiting extends ActiveAwaitingBase {
  mode: "question";
  questions: AIAwaitQuestion[];
}

export interface ApprovalActiveAwaiting extends ActiveAwaitingBase {
  mode: "approval";
  approvals: AIAwaitApproval[];
}

export interface FormActiveAwaiting extends ActiveAwaitingBase {
  chatId?: string;
  view?: import("@/shared/contracts/view").ViewReference;
  viewError?: string;
  mode: "form";
  forms: AIAwaitForm[];
  viewKey: string;
  viewRenderer: "html" | "qlc" | "native";
  loading: boolean;
  loadError: string;
  viewHtml: string;
}

export interface PlanActiveAwaiting extends ActiveAwaitingBase {
  mode: "plan";
  plan: AIAwaitPlan;
}

export type ActiveAwaiting =
  | QuestionActiveAwaiting
  | ApprovalActiveAwaiting
  | FormActiveAwaiting
  | PlanActiveAwaiting;

export interface ToolsState {
  toolStates: Map<string, ToolState>;
  activeFrontendTool: ActiveFrontendTool | null;
  activeAwaiting: ActiveAwaiting | null;
  pendingAwaitings: ActiveAwaiting[];
}

export type ToolsAction =
  | { type: "SET_ACTIVE_FRONTEND_TOOL"; tool: ActiveFrontendTool | null }
  | { type: "SET_AWAITING_RUNTIME"; activeAwaiting: ActiveAwaiting | null; pendingAwaitings: ActiveAwaiting[] }
  | { type: "PATCH_ACTIVE_AWAITING"; patch: { forms?: AIAwaitForm[]; resolutionReason?: ActiveAwaiting["resolutionReason"]; pendingSubmitId?: string; loading?: boolean; loadError?: string; viewHtml?: string } }
  | { type: "CLEAR_ACTIVE_AWAITING" }
  | { type: "SET_TOOL_STATE"; key: string; state: ToolState };

export function createInitialToolsState(): ToolsState {
  return {
    toolStates: new Map(),
    activeFrontendTool: null, activeAwaiting: null, pendingAwaitings: [],
  };
}

export function reduceToolsState<S extends ToolsState>(state: S, action: ToolsAction): S;
export function reduceToolsState<S extends ToolsState>(state: S, action: { type: string }): S | null;
export function reduceToolsState<S extends ToolsState>(state: S, input: { type: string }): S | null {
  const action = input as ToolsAction;
  switch (action.type) {
    case "SET_ACTIVE_FRONTEND_TOOL":
      return { ...state, activeFrontendTool: action.tool };
    case "SET_AWAITING_RUNTIME":
      return {
        ...state,
        activeAwaiting: action.activeAwaiting,
        pendingAwaitings: action.pendingAwaitings,
      };
    case "PATCH_ACTIVE_AWAITING":
      if (!state.activeAwaiting) {
        return state;
      }
      return { ...state, activeAwaiting: patchActiveAwaiting(state.activeAwaiting, action.patch) };
    case "CLEAR_ACTIVE_AWAITING":
      if (!state.activeAwaiting && state.pendingAwaitings.length === 0) {
        return state;
      }
      return {
        ...state,
        activeAwaiting: state.pendingAwaitings[0] ?? null,
        pendingAwaitings: state.pendingAwaitings.slice(1),
      };
    case "SET_TOOL_STATE":
      return { ...state, toolStates: new Map(state.toolStates).set(action.key, action.state) };
    default: return null;
  }
}

export function patchActiveAwaiting(
  current: ActiveAwaiting,
  patch: Extract<ToolsAction, { type: "PATCH_ACTIVE_AWAITING" }>["patch"],
): ActiveAwaiting {
  const resolutionPatch =
    patch.resolutionReason === "timeout" ||
    patch.resolutionReason === "remote_answered"
      ? { resolutionReason: patch.resolutionReason }
      : {};

  if (current.mode === "form") {
    return {
      ...current,
      ...resolutionPatch,
      ...(Array.isArray(patch.forms) ? { forms: patch.forms.map(form => ({ ...form, form: form.form ? { ...form.form } : form.form })) } : {}),
      ...(typeof patch.pendingSubmitId === "string"
        ? { pendingSubmitId: patch.pendingSubmitId }
        : {}),
      ...(typeof patch.loading === "boolean" ? { loading: patch.loading } : {}),
      ...(typeof patch.loadError === "string"
        ? { loadError: patch.loadError }
        : {}),
      ...(typeof patch.viewHtml === "string"
        ? { viewHtml: patch.viewHtml }
        : {}),
    };
  }

  if (
    patch.resolutionReason === "timeout" ||
    patch.resolutionReason === "remote_answered"
  ) {
    return {
      ...current,
      resolutionReason: patch.resolutionReason,
    };
  }
  if (typeof patch.pendingSubmitId === "string") {
    return {
      ...current,
      pendingSubmitId: patch.pendingSubmitId,
    };
  }

  return current;
}
