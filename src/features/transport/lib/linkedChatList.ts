import type { ApiResponse } from "@/shared/data/api/dto/common";
import type { GetChatsOptions } from "@/shared/data/api/dto/chats";
import { linkResponse } from "@/shared/data/api/linkIdentity";
import type { PlatformRequestOptions } from "./platformFrameClient";

export function isGlobalChatFilter(payload: unknown): payload is GetChatsOptions | undefined {
  if (payload === undefined) return true;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
  return !("agentKey" in payload || "lastRunId" in payload || "openedBy" in payload);
}

type Summary = { chatId: string; updatedAt?: number };

export async function listLinkedChats(
  filters: GetChatsOptions,
  request: (options: PlatformRequestOptions) => Promise<ApiResponse>,
): Promise<ApiResponse> {
  const list = (targetDeviceId?: string) => request({ type: "/api/chats", payload: filters, targetDeviceId });
  const directory = request({ type: "/api/agents", payload: { scope: "all" } });
  const [local, agents] = await Promise.all([list(), directory.catch(() => null)]);
  if (!Array.isArray(agents?.data) || !Array.isArray(local.data)) return local;
  const devices = new Set<string>();
  for (const agent of agents.data) {
    if (agent?.source === "remote" && typeof agent.deviceId === "string") devices.add(agent.deviceId);
  }
  if (!devices.size) return local;

  // A device can disconnect after discovery. Keep the lists from reachable devices.
  const peers = await Promise.allSettled(Array.from(devices, async device => {
    const response = await list(device);
    return Array.isArray(response.data) ? linkResponse("/api/chats", response.data, device) as Summary[] : [];
  }));
  const rows: Summary[] = [...local.data];
  for (const peer of peers) {
    if (peer.status === "fulfilled") rows.push(...peer.value);
  }
  rows.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || a.chatId.localeCompare(b.chatId));
  return { ...local, data: filters.limit && filters.limit > 0 ? rows.slice(0, filters.limit) : rows };
}
