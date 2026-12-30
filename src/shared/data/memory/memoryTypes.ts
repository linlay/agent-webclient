export type MemoryKind = "memory" | "summary" | "owner" | "daily";
export interface MemoryDocument { scope?: "agent" | "global"; agentKey?: string; usage?: MemoryUsage; budget?: MemoryBudget; kind: MemoryKind; date?: string; content: string; revision: string; exists: boolean }
export interface MemoryDates { dates: string[]; nextBefore: string; today: string }
export interface MemoryMatch { kind: MemoryKind; date?: string; line: number; text: string }
export interface MemoryMatches { matches: MemoryMatch[]; nextBefore: string; maxMatches: number; searchedDailyFiles: number }

export interface MemoryRangeRequest { startDate: string; endDate: string; includeArchived?: boolean }
export interface MemoryRangeStatus extends MemoryRangeRequest {
    id: string;
    state: "queued" | "running" | "canceling" | "completed" | "failed" | "canceled";
    modelKey: string;
    timezone: string;
    startedAt: number;
    finishedAt?: number;
    scannedChats: number;
    selectedRuns: number;
    skippedRuns: number;
    processedBatches: number;
    reusedBatches: number;
    emptyRuns: number;
    newFacts?: number;
    error?: string;
}
export interface MemoryUsage { tokens: number; lines: number }
export interface MemoryBudget { maxTokens: number; maxLines: number }
export interface MemoryAgent extends MemoryUsage {
    agentKey: string; name?: string; linked: boolean; summaryExists: boolean; revision: string; dailyFiles: number;
}
export interface MemoryFollowup {
    agentKey: string; chatId: string; id: string; revision: number; task: string; condition?: string;
    proof?: string; completion?: string; notBefore?: number; automationId?: string;
    status: "pending" | "offered" | "done" | "cancelled"; offeredRun?: string;
}
export interface MemorySource {
    kind?: string; projectId?: string;
    skillCandidate?: boolean; verified?: number; counterexamples?: number;
    agentKey: string; key: string; digest: string; text?: string; quote?: string; occurredAt?: string; missing?: boolean;
}
export interface MemoryEntry { id: string; kind: string; text: string; state: string; sources: MemorySource[] }
export type ReviewDecision = "keep-local" | "adopt-a" | "adopt-b" | "drop-a" | "drop-b";
export interface MemoryReview { id: string; state: string; decision?: ReviewDecision; a: MemorySource; b: MemorySource }
export interface MemoryReport extends MemoryUsage {
    agentKey?: string; budget: MemoryBudget; omitted: number; error?: string; manualOverBudget: boolean;
    inputTruncated?: boolean; openReviews?: number; suspended?: number;
}
export interface MemoryMaintenanceStatus {
    summaries?: { through: string; global: MemoryReport; agents: MemoryReport[] };
    enabled: boolean;
    automatic: boolean;
    pollIntervalSeconds: number;
    modelKey: string;
    timezone: string;
    state: "idle" | "queued" | "running" | "failed";
    processedBatches: number;
    error?: string;
    manual?: MemoryRangeStatus;
}
