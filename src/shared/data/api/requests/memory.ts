import { requestJson } from "@/shared/data/api/http";
import { dataEndpoints } from "@/shared/data/api/endpoints";
import type { MemoryFollowup, MemorySource, MemoryDocument, MemoryAgent, MemoryEntry, MemoryReview, ReviewDecision, MemoryKind, MemoryDates, MemoryMatches, MemoryRangeRequest, MemoryMaintenanceStatus } from "@/shared/data/memory/memoryTypes";
function scopeOf(agentKey: string): Record<string,string> {
    return agentKey ? { scope: "agent", agentKey } as const : { scope: "global" } as const;
}
export function getMemoryAgents() {
    return requestJson<{ agents: MemoryAgent[]; today: string }>(dataEndpoints.memoryAgents.path);
}
export function removeMemoryAgent(agentKey: string, revision: string) {
    return requestJson<{ removed: boolean }>(dataEndpoints.memoryRemoveAgent.path, { method: "POST", body: JSON.stringify({ agentKey, revision }) });
}
export function getMemoryConclusions(agentKey: string) {
    return requestJson<{ items: MemorySource[] }>(dataEndpoints.memoryConclusions.path + "?" + new URLSearchParams({ agentKey }));
}

export function reviseMemory({ agentKey, key, digest }: MemorySource, action: "forget" | "correct", text?: string) {
    return requestJson<{ applied: boolean }>(dataEndpoints.memoryRevise.path, {
        method: "POST", body: JSON.stringify({ agentKey, key, digest, action, text }),
    });
}
export function getMemoryEntries() {
    return requestJson<{ entries: MemoryEntry[] }>(dataEndpoints.memoryEntries.path);
}
export function getMemoryReviews() {
    return requestJson<{ items: MemoryReview[] }>(dataEndpoints.memoryReviews.path);
}
export function resolveMemoryReview(id: string, decision: ReviewDecision) {
    return requestJson<{ item: MemoryReview; agentErrors: Array<{ agentKey: string; code: string }> }>(dataEndpoints.memoryResolve.path, { method: "POST", body: JSON.stringify({ id, decision }) });
}
export function getMemoryFile(kind: MemoryKind, date = "", agentKey = "") {
    const target = kind === "owner" ? { kind, date } : { kind, date, ...scopeOf(agentKey) };
    return requestJson<MemoryDocument>(`${dataEndpoints.memoryFile.path}?${new URLSearchParams(target)}`);
}
export function saveMemoryFile(document: MemoryDocument) {
    const { kind, date, content, revision, scope, agentKey } = document;
    return requestJson<MemoryDocument>(dataEndpoints.memoryFileSave.path, { method: "PUT", body: JSON.stringify({ kind, date, content, revision, scope, agentKey }) });
}
export function deleteMemoryFile(document: MemoryDocument) {
    const { kind, date, revision, scope, agentKey } = document;
    return requestJson<MemoryDocument>(dataEndpoints.memoryFileDelete.path, { method: "DELETE", body: JSON.stringify({ kind, date, revision, scope, agentKey }) });
}
export function getMemoryDates(agentKey: string, before = "") {
    return requestJson<MemoryDates>(`${dataEndpoints.memoryDaily.path}?${new URLSearchParams({ agentKey, before })}`);
}
export function searchMemoryFiles(query: string, before = "", agentKey = "") {
    return requestJson<MemoryMatches>(`${dataEndpoints.memorySearch.path}?${new URLSearchParams({ query, before, ...scopeOf(agentKey) })}`);
}

export function getMemoryMaintenanceStatus() {
    return requestJson<MemoryMaintenanceStatus>(dataEndpoints.memoryStatus.path);
}
export function triggerMemoryMaintenance(range: MemoryRangeRequest) {
    return requestJson<{ accepted: boolean; status: MemoryMaintenanceStatus }>(dataEndpoints.memoryUpdate.path, { method: "POST", body: JSON.stringify(range) });
}
export function cancelMemoryMaintenance(id: string) {
    return requestJson<MemoryMaintenanceStatus>(dataEndpoints.memoryCancel.path, { method: "POST", body: JSON.stringify({ id }) });
}

export function getMemoryFollowups() {
    return requestJson<{ owners: {agentKey: string; chatId: string}[]; items: MemoryFollowup[] }>(dataEndpoints.memoryFollowups.path);
}
export function changeMemoryFollowup(change: {
    id: string; agentKey: string; revision: number;
    action: "create" | "confirm" | "cancel" | "reschedule" | "complete";
    task?: string; condition?: string; automationId?: string; notBefore?: number; evidence?: string;
}) {
    return requestJson<MemoryFollowup>(dataEndpoints.changeMemoryFollowup.path, {
        method: "POST", body: JSON.stringify(change),
    });
}
