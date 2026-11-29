// Device-qualified UI identities survive navigation and keep equal remote and local
// keys distinct in the selection state and caches. Only native IDs go on the wire.
const remoteId = /^~([1-9a-z][0-9a-z]{0,31})~(.+)$/;
const identityFields = ["agentKey", "firstAgentKey", "openedBy", "chatId", "runId", "lastRunId", "mailId"] as const;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function linkRequest(payload: unknown): { payload: unknown; targetDeviceId?: string } {
  if (!record(payload)) return { payload };
  let targetDeviceId: string | undefined;
  let native = payload;
  for (const field of identityFields) {
    const value = payload[field];
    const match = typeof value === "string" && remoteId.exec(value);
    if (!match) continue;
    if (targetDeviceId && targetDeviceId !== match[1]) throw new Error("Conflicting target devices");
    targetDeviceId = match[1];
    if (native === payload) native = { ...payload };
    native[field] = match[2];
  }
  return targetDeviceId ? { targetDeviceId, payload: native } : { payload };
}

export function linkIdentities<T>(value: T, device: string): T {
  if (!record(value)) return value;
  const result: Record<string, unknown> = { ...value };
  for (const field of identityFields) {
    if (typeof value[field] === "string" && value[field]) result[field] = `~${device}~${value[field]}`;
  }
  return result as T;
}

export function linkResponse(type: string, data: unknown, device?: string): unknown {
  if (type === "/api/agents" && Array.isArray(data)) {
    return data.map(row => record(row) && row.source === "remote" &&
      typeof row.deviceId === "string" && /^[1-9a-z][0-9a-z]{0,31}$/.test(row.deviceId) && typeof row.key === "string"
      ? { ...row, key: `~${row.deviceId}~${row.key}` } : row);
  }
  if (!device) return data;
  if (Array.isArray(data)) return data.map(row => linkResponse(type, row, device));
  if (!record(data)) return data;
  const result = linkIdentities(data, device);
  if (type === "/api/agent" && typeof result.key === "string") {
    result.key = `~${device}~${result.key}`;
  }
  if (type === "/api/agent" && record(result.interactionConfig)) {
    // Device Link supports model and access-level settings, but no connector management.
    result.interactionConfig = { ...result.interactionConfig, connectors: false };
  }
  if (record(result.read) && typeof result.read.readRunId === "string" && result.read.readRunId) {
    result.read = { ...result.read, readRunId: `~${device}~${result.read.readRunId}` };
  }
  if (type === "/api/chat") {
    for (const field of ["events", "runs"]) {
      if (Array.isArray(result[field])) result[field] = result[field].map(item => linkIdentities(item, device));
    }
  }
  for (const field of ["activeRun", "primaryChat", "chat"]) {
    if (record(result[field])) result[field] = linkIdentities(result[field], device);
  }
  return result;
}
