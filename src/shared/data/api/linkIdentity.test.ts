import { linkRequest, linkResponse, linkIdentities } from "./linkIdentity";

it("keeps equal agent keys on different devices distinct and preserves local requests", () => {
  const local = { key: "demo", deviceName: "Home" };
  const remote = { key: "demo", source: "remote", deviceId: "2", deviceName: "Office" };
  expect(linkResponse("/api/agents", [local, remote])).toEqual([local, { ...remote, key: "~2~demo" }]);
  expect(linkRequest({ agentKey: "demo" })).toEqual({ payload: { agentKey: "demo" } });
  expect(linkRequest({ agentKey: "~2~demo", chatId: "~2~chat", message: "~3~literal" }))
    .toEqual({ targetDeviceId: "2", payload: { agentKey: "demo", chatId: "chat", message: "~3~literal" } });
  expect(() => linkRequest({ agentKey: "~2~demo", runId: "~3~run" })).toThrow("Conflicting target devices");
});

it("keeps the target in detail, streaming and replayed identities", () => {
  const event = { agentKey: "demo", chatId: "chat", runId: "run", delta: "demo" };
  const scoped = { agentKey: "~2~demo", chatId: "~2~chat", runId: "~2~run", delta: "demo" };
  expect(linkResponse("/api/agent", { key: "demo" }, "2")).toEqual({ key: "~2~demo" });
  expect(linkIdentities(event, "2")).toEqual(scoped);
  expect(linkResponse("/api/chat", { chatId: "chat", events: [event] }, "2"))
    .toEqual({ chatId: "~2~chat", events: [scoped] });
});

it("never collapses a malformed peer into a local owner or mixes devices in a control request", () => {
  const local = { key: "zenmi" };
  expect(linkResponse("/api/agents", [local, { ...local, source: "remote", deviceId: "0" }])).toEqual([local]);
  expect(() => linkRequest({ agentKey: "zenmi", chatId: "~2~c" })).toThrow("Conflicting local and remote identities");
  expect(() => linkRequest({ agentKey: "~2~zenmi", runId: "r" })).toThrow("Conflicting local and remote identities");
  expect(() => linkRequest({ agentKey: "~0~zenmi" })).toThrow("Invalid Link identity");
});
