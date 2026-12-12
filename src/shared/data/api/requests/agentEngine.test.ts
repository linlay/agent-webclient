import { getEngineDirectory, getEngineAuthStatus, prepareEngineSession, startEngineAuth } from "./agentEngine";
import { requestJson } from "../http";

jest.mock("../http", () => ({ requestJson: jest.fn() }));

it("reads the uncached engine directory using the Platform success envelope", async () => {
  const response = { status: 200, code: 0, msg: "ok", data: { ready: true, engines: [] } };
  jest.mocked(requestJson).mockResolvedValueOnce(response);
  expect(await getEngineDirectory()).toEqual(response);
  expect(requestJson).toHaveBeenCalledWith("/api/agent-engines", { signal: undefined, cache: "no-store" });
});

it("encodes engine ids and does not replay session or login requests after failed authentication", async () => {
  await getEngineAuthStatus("plugin/engine");
  expect(requestJson).toHaveBeenLastCalledWith(
    "/api/agent-engines/auth/status?engineId=plugin%2Fengine",
    expect.objectContaining({ retryUnauthorized: false }),
  );
  await startEngineAuth("plugin/engine", "login");
  expect(requestJson).toHaveBeenLastCalledWith(
    "/api/agent-engines/auth/start",
    expect.objectContaining({
      method: "POST",
      retryUnauthorized: false,
      body: JSON.stringify({ engineId: "plugin/engine", methodId: "login" }),
    }),
  );
  const draft = { chatId: "chat_one", agentKey: "project" };
  await prepareEngineSession(draft);
  expect(requestJson).toHaveBeenLastCalledWith(
    "/api/agent-engines/sessions/prepare",
    expect.objectContaining({
      method: "POST",
      retryUnauthorized: false,
      body: JSON.stringify(draft),
    }),
  );
});
