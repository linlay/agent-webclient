import type {
  RunOwner,
} from "@/shared/data/runOwner";
import type {
  QueryModelOverride,
} from "@/shared/data/api/dto/models";

export interface QueryLikeParams {
  requestId: string;
  chatId?: string;
  runId?: string;
  steerId?: string;
  owner: RunOwner;
  message: string;
  planningMode?: boolean;
}

export interface SteerParams extends QueryLikeParams {
  references?: unknown[];
}

export interface BTWInterruptResponse {
  accepted: boolean;
  status: string;
  runId: string;
  detail: string;
}

export type QueryAccessLevel = "default" | "ask_for_approval" | "auto_approve" | "full_access";

export interface AccessLevelUpdateParams {
  chatId: string;
  requestId: string;
  runId: string;
  owner: RunOwner;
  accessLevel: QueryAccessLevel;
  reason?: string;
}

export interface AccessLevelUpdateResponse {
  accepted: boolean;
  chatAccessUpdated?: boolean;
  status: string;
  runId: string;
  previousAccessLevel?: QueryAccessLevel | string;
  accessLevel: QueryAccessLevel | string;
  version: number;
  detail: string;
}

export interface BackgroundCommandParams {
  requestId: string;
  chatId: string;
}

export type CompactLevel = "l1_tools" | "summary";

export interface CompactChatParams extends BackgroundCommandParams {
  level?: CompactLevel | "reset";
  focus?: string;
}

export type CompactSettingsRequest =
  | { chatId: string; action: "get" }
  | { chatId: string; action: "set"; modelKey: string; threshold: string }
  | { chatId: string; action: "reset"; modelKey: string };

export interface CompactSettingsResponse {
  modelKey: string;
  modelWindow: number;
  contextWindow: number;
  threshold: string;
  defaultThreshold: string;
  overridden: boolean;
  triggerTokens: number;
  summaryTargetTokens: number;
  keepRecentRounds: number;
}

export interface CompactChatResponse {
  error?: { code?: string; message?: string };
  cycleId?: string;
  cycleComplete?: boolean;
  accepted: boolean;
  status: string;
  requestId?: string;
  chatId: string;
  compactId?: string;
  runId?: string;
  trigger?: string;
  scope?: "history" | "run";
  retryable?: boolean;
  level?: CompactLevel | "reset";
  summarySource?: string;
  estimatedTokens?: number;
  currentTokens?: number;
  compactionUsage?: Record<string, unknown>;
  toolsCleared?: number;
  toolsKept?: number;
  detail?: string;
}

export interface QueryStreamParams {
  requestId: string;
  message: string;
  planningMode?: boolean;
  memoryOff?: boolean;
  editingMode?: boolean;
  accessLevel?: QueryAccessLevel;
  model?: QueryModelOverride;
  owner: RunOwner;
  chatId?: string;
  role?: string;
  hidden?: boolean;
  references?: unknown[];
  params?: Record<string, unknown>;
  scene?: string;
  stream?: boolean;
  signal?: AbortSignal;
}

export interface BTWStreamParams {
  requestId: string;
  runId?: string;
  chatId: string;
  btwId?: string;
  message: string;
  accessLevel?: QueryAccessLevel;
  model?: QueryModelOverride;
  references?: unknown[];
  params?: Record<string, unknown>;
  scene?: QueryStreamParams["scene"];
  stream?: boolean;
  includeUsage?: boolean;
  includeFullText?: boolean;
  signal?: AbortSignal;
}

export interface AttachStreamParams {
  chatId?: string;
  runId: string;
  owner: RunOwner;
  lastSeq?: number;
  signal?: AbortSignal;
}
