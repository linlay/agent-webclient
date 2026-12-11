import type { ApiResponse } from "@/shared/data/api/dto/common";
import type { GetChatsOptions } from "@/shared/data/api/dto/chats";
import { hasRemoteDevice, linkRequest, linkResponse } from "@/shared/data/api/linkIdentity";
import type { PlatformRequestOptions } from "./platformFrameClient";

export function isGlobalChatFilter(payload: unknown): payload is GetChatsOptions | undefined {
  if (payload === undefined) return true;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
  return !("agentKey" in payload || "lastRunId" in payload || "openedBy" in payload);
}

type Summary = { chatId: string; updatedAt?: number };

export function remoteDeviceIds(rows: unknown[]): string[] {
  const devices = new Set<string>();
  for (const row of rows) {
    if (hasRemoteDevice(row)) devices.add(row.deviceId);
  }
  return [...devices];
}

export async function listLinkedChats(
  filters: GetChatsOptions,
  request: (options: PlatformRequestOptions) => Promise<ApiResponse>,
  knownDevices?: readonly string[],
): Promise<ApiResponse> {
  if (filters.agentKeys) {
    const groups = new Map<string | undefined, string[]>();
    for (const key of new Set(filters.agentKeys)) {
      const { targetDeviceId, payload } = linkRequest({ agentKey: key });
      const group = groups.get(targetDeviceId) ?? [];
      group.push((payload as { agentKey: string }).agentKey);
      groups.set(targetDeviceId, group);
    }
    if (!groups.size) return { status: 200, code: 0, msg: "success", data: [] };
    const { agentKeys: _, ...common } = filters;
    const responses = await Promise.all(Array.from(groups, async ([targetDeviceId, keys]) => {
      const owners = keys.length === 1 ? { agentKey: keys[0] } : { agentKeys: keys };
      const response = await request({ type: "/api/chats", payload: { ...common, ...owners }, targetDeviceId });
      return { ...response, data: linkResponse("/api/chats", response.data, targetDeviceId) };
    }));
    const rows = responses.flatMap(response => Array.isArray(response.data) ? response.data as Summary[] : []);
    return { ...responses[0], data: recentPage(rows, filters.limit) };
  }
  const list = (targetDeviceId?: string) => request({ type: "/api/chats", payload: filters, targetDeviceId });
  const directory = knownDevices ?? request({ type: "/api/agents", payload: { scope: "all" } })
    .then(response => Array.isArray(response.data) ? remoteDeviceIds(response.data) : [], () => []);
  const [local, devices] = await Promise.all([list(), directory]);
  if (!devices.length || !Array.isArray(local.data)) return local;

  // A device can disconnect after discovery. Keep the lists from reachable devices.
  const peers = await Promise.allSettled(Array.from(devices, async device => {
    const response = await list(device);
    return Array.isArray(response.data) ? linkResponse("/api/chats", response.data, device) as Summary[] : [];
  }));
  const rows: Summary[] = [...local.data];
  for (const peer of peers) {
    if (peer.status === "fulfilled") rows.push(...peer.value);
  }
  return { ...local, data: recentPage(rows, filters.limit) };
}

function recentPage(rows: Summary[], limit?: number): Summary[] {
  rows.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || a.chatId.localeCompare(b.chatId));
  return limit && limit > 0 ? rows.slice(0, limit) : rows;
}

// The two drivers share directory lifetime, list fan-out and response identity.
// The Desktop Broker already qualifies stream events before handing them back.
export class LinkedPlatformRequests {
  private catalogDevices?: Promise<string[] | undefined>;

  clearDirectory() {
    this.catalogDevices = undefined;
  }

  async request<T>(
    options: PlatformRequestOptions,
    send: (options: PlatformRequestOptions) => Promise<ApiResponse>,
    includeLinkedChats: boolean,
  ): Promise<ApiResponse<T>> {
    const { targetDeviceId } = linkRequest(options.payload);
    if (options.type === "/api/chats" && !options.targetDeviceId && includeLinkedChats && isGlobalChatFilter(options.payload)) {
      const devices = options.reuseAgentDirectory ? await this.catalogDevices : undefined;
      return await listLinkedChats(options.payload ?? {}, opts => send({ ...opts, signal: options.signal }), devices) as ApiResponse<T>;
    }
    const pending = send(options);
    if (options.type === "/api/agents" && !options.targetDeviceId && !targetDeviceId) {
      const filters = options.payload as Record<string, unknown> | undefined;
      if (!filters?.mode && filters?.hasWorkspace === undefined && (!filters?.scope || filters.scope === "all")) {
        // A late reply must not overwrite a newer directory or a disconnect.
        this.catalogDevices = pending.then(
          response => Array.isArray(response.data) ? remoteDeviceIds(response.data) : undefined,
          () => undefined,
        );
      }
    }
    const response = await pending;
    const device = targetDeviceId ?? options.targetDeviceId;
    if (!device && options.type !== "/api/agents") return response as ApiResponse<T>;
    return { ...response, data: linkResponse(options.type, response.data, device) as T };
  }
}
