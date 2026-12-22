import { groupChats } from "./groupChats";
import { setupRequestHarness } from "@/shared/data/__testUtils__/requestHarness";

describe("Gateway group chat", () => {
  const { fetchMock } = setupRequestHarness();

  it("keeps retries on the group route with the same request ID and no agent or sender", async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      await groupChats.send("chat-1", "r1", "@agent");
      const [url, options] = fetchMock.mock.calls[attempt] as [string, RequestInit];
      expect(url).toBe("/api/group-chats/chat-1/messages");
      expect(options.method).toBe("POST");
      expect(JSON.parse(String(options.body))).toEqual({ requestId: "r1", message: "@agent" });
    }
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
