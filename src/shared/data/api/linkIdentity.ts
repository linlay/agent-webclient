// Device-qualified UI identities survive navigation and keep equal remote and local
// keys distinct in the selection state and caches. Only native IDs go on the wire.
const remoteId = /^~([1-9a-z][0-9a-z]{0,31})~(.+)$/;
const identityFields = ["agentKey", "firstAgentKey", "openedBy", "chatId", "runId", "lastRunId", "mailId"] as const;

export function parseRemoteIdentity(value: string) {
  const match = remoteId.exec(value);
  return match ? { deviceId: match[1], id: match[2] } : null;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function linkRequest(payload: unknown): { payload: unknown; targetDeviceId?: string } {
  if (!record(payload)) return { payload };
  let targetDeviceId: string | undefined;
  let native = payload;
  let localOwner = false;
  for (const field of identityFields) {
    const value = payload[field];
    const match = typeof value === "string" && parseRemoteIdentity(value);
    if (!match) {
      if (typeof value === "string" && value) {
        if (value.trim().startsWith("~")) throw new Error("Invalid Link identity");
        if (field === "agentKey" || field === "chatId" || field === "runId") localOwner = true;
      }
      continue;
    }
    if (targetDeviceId && targetDeviceId !== match.deviceId) throw new Error("Conflicting target devices");
    targetDeviceId = match.deviceId;
    if (native === payload) native = { ...payload };
    native[field] = match.id;
  }
  if (targetDeviceId && localOwner) throw new Error("Conflicting local and remote identities");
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

export function hasRemoteDevice(row: unknown): row is Record<string, unknown> & { deviceId: string } {
  return record(row) && row.source === "remote" && typeof row.deviceId === "string" &&
    /^[1-9a-z][0-9a-z]{0,31}$/.test(row.deviceId);
}

export function linkResponse(type: string, data: unknown, device?: string): unknown {
  if (type === "/api/agents" && Array.isArray(data)) {
    return data.flatMap(row => {
      if (!record(row) || row.source !== "remote") return [row];
      // Never let a malformed peer overwrite the local row with the same key.
      if (!hasRemoteDevice(row) || typeof row.key !== "string" || !row.key || row.key.startsWith("~")) return [];
      const scoped = linkIdentities(row, row.deviceId);
      if (record(row.primaryChat)) scoped.primaryChat = linkIdentities(row.primaryChat, row.deviceId);
      if (Array.isArray(row.chats)) scoped.chats = row.chats.map(chat => linkResponse("/api/chats", chat, row.deviceId));
      return [{ ...scoped, key: `~${row.deviceId}~${row.key}` }];
    });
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
