import { groupChats } from "./groupChats";
import { setupRequestHarness } from "@/shared/data/__testUtils__/requestHarness";

describe("Group chat", () => {
  const { fetchMock } = setupRequestHarness();

  it("gets the local group identity from Platform", async () => {
    await groupChats.session();
    expect(fetchMock.mock.calls[0][0]).toBe("/api/group-chats/session");
  });
  it("keeps retries on the group route with the same request ID and no agent or sender", async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      await groupChats.send("chat-1", "r1", "@agent");
      const [url, options] = fetchMock.mock.calls[attempt] as [string, RequestInit];
      expect(url).toBe("/api/group-chats/chat-1/messages");
      expect(options.method).toBe("POST");
      expect(JSON.parse(String(options.body))).toEqual({ requestId: "r1", message: "@agent" });
    }
  });
  it("adds a member without sending display-only device data or private chat IDs", async () => {
    await groupChats.agentOptions("c");
    await groupChats.addAgent("c", { key: "lumi", name: "露米", deviceId: "device-a", deviceName: "Mac" });
    expect(fetchMock.mock.calls[0][0]).toBe("/api/group-chats/c/agent-options");
    const [url, options] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toBe("/api/group-chats/c/agents");
    expect(JSON.parse(String(options.body))).toEqual({ agent: { key: "lumi", name: "露米" }, deviceId: "device-a" });
  });
  it("sends the enrolled member ID for the selected agent", async () => {
    const mention = { memberId: "agent:a", key: "lumi", name: "露米" };
    await groupChats.agents("c");
    await groupChats.send("c", "r2", "何时上线？", mention);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/group-chats/c/agents");
    const [url, options] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toBe("/api/group-chats/c/messages");
    expect(JSON.parse(String(options.body))).toEqual({ requestId: "r2", message: "何时上线？", mention });
  });
  it("requests only the group and selected member for read-only local history", async () => {
    await groupChats.internal("c");
    await groupChats.internal("c", "agent:a");
    expect(fetchMock.mock.calls.map(call => call[0])).toEqual([
      "/api/group-chats/c/internal",
      "/api/group-chats/c/internal?memberId=agent%3Aa",
    ]);
  });
  it("distinguishes catch-up from browsing earlier messages", async () => {
    await groupChats.history("c", { after: 70 });
    await groupChats.history("c", { before: 31 });
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      "/api/group-chats/c/messages?after=70",
      "/api/group-chats/c/messages?before=31",
    ]);
  });
});
