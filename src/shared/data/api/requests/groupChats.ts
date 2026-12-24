import { postJson, requestJson } from "@/shared/data/api/http";

export interface GroupRoom {
  chatId: string;
  title: string;
  ownerId: string;
  unread: boolean;
  unreadCount?: number;
  updatedAt?: number;
  preview?: string;
}

export interface GroupAgentOption {
  key: string;
  name: string;
  deviceId?: string;
  deviceName?: string;
}

export interface GroupAgent {
  memberId: string;
  key: string;
  name: string;
}

export interface GroupPost {
  mention?: GroupAgent;
  runId?: string;
  agentKey?: string;
  id: number;
  requestId: string;
  senderId: string;
  senderName: string;
  updatedAt: number;
  message: string;
}

export interface GroupInternalHistory {
  members: GroupAgent[];
  memberId: string;
  turns: { at: number; question: string; answer: string; tools?: string[] }[];
}

export interface GroupHistory {
  messages: GroupPost[];
  members: { id: string; name: string; agentKey?: string; providerId?: string }[];
  more: boolean;
}

const base = "/api/group-chats";
const room = (id: string) => base + "/" + encodeURIComponent(id);

export const groupChats = {
  session: () => requestJson<{ userId: string }>(base + "/session"),
  list: () => requestJson<GroupRoom[]>(base),
  create: (title: string) => postJson<{ chatId: string }>(base, { title }),
  join: (invite: string) => postJson<{ chatId: string }>(base + "/join", { invite }),
  invite: (id: string) => postJson<{ invite: string }>(room(id) + "/invite", {}),
  remove: (id: string, user: string) =>
    requestJson(room(id) + "/members/" + encodeURIComponent(user), { method: "DELETE" }),
  history: (id: string, cursor?: { before: number } | { after: number }) => {
    const query = cursor ? ("before" in cursor ? "?before=" + cursor.before : "?after=" + cursor.after) : "";
    return requestJson<GroupHistory>(room(id) + "/messages" + query);
  },
  internal: (id: string, memberId?: string) =>
    requestJson<GroupInternalHistory>(room(id) + "/internal" + (memberId ? "?memberId=" + encodeURIComponent(memberId) : "")),
  agentOptions: (id: string) => requestJson<GroupAgentOption[]>(room(id) + "/agent-options"),
  addAgent: (id: string, { key, name, deviceId }: GroupAgentOption) =>
    postJson<GroupAgent>(room(id) + "/agents", { agent: { key, name }, deviceId }),
  agents: (id: string) => requestJson<GroupAgent[]>(room(id) + "/agents"),
  send: (id: string, requestId: string, message: string, mention?: GroupAgent) =>
    postJson<GroupPost>(room(id) + "/messages", { requestId, message, mention }),
  read: (id: string, readId: number) => postJson(room(id) + "/read", { readId }),
};
