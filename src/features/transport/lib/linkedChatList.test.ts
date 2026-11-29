import { isGlobalChatFilter, listLinkedChats } from "./linkedChatList";
import type { PlatformRequestOptions } from "./platformFrameClient";

const ok = (data: unknown) => ({ code: 0, status: 200, msg: "success", data });

it("merges device lists by recency before limiting, even with identical native IDs", async () => {
  const filters = { hasWorkspace: false, pinned: false, limit: 2 };
  const request = jest.fn(async ({ type, targetDeviceId }: PlatformRequestOptions) => {
    if (type === "/api/agents") return ok(["2", "2", "3"].map(deviceId => ({ source: "remote", deviceId })));
    if (targetDeviceId === "3") throw new Error("offline");
    if (targetDeviceId === "2") return ok([{ chatId: "same", updatedAt: 4, agentKey: "a", activeRun: { runId: "run" } }]);
    return ok([{ chatId: "same", updatedAt: 3 }, { chatId: "older", updatedAt: 2 }]);
  });
  const { data } = await listLinkedChats(filters, request);
  expect(data).toEqual([{ chatId: "~2~same", updatedAt: 4, agentKey: "~2~a", activeRun: { runId: "~2~run" } }, { chatId: "same", updatedAt: 3 }]);
  expect(request).toHaveBeenCalledTimes(4);
  expect(request).toHaveBeenCalledWith({ type: "/api/chats", targetDeviceId: "2", payload: filters });
});

it("returns local history if the directory is unavailable and keeps identity filters single-device", async () => {
  const local = ok([{ chatId: "a" }]);
  const result = await listLinkedChats({}, async ({ type }) => {
    if (type === "/api/agents") throw new Error("unavailable");
    return local;
  });
  expect(result).toBe(local);
  expect(isGlobalChatFilter(undefined)).toBe(true);
  for (const filter of [{ agentKey: "local" }, { agentKey: "~2~peer" }, { openedBy: "a" }, { lastRunId: "r" }]) {
    expect(isGlobalChatFilter(filter)).toBe(false);
  }
});
