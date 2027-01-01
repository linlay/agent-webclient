import { cancelEngineAuth, getEngineDirectory, getEngineAuthStatus, prepareEngineSession, refreshEngineAuth, startEngineAuth } from "./agentEngine";
import { getClientDeviceId } from "@/shared/data/clientDeviceId";
import { requestJson } from "../http";

jest.mock("../http", () => ({ requestJson: jest.fn() }));

it("reads the uncached engine directory using the Platform success envelope", async () => {
  const response = { status: 200, code: 0, msg: "ok", data: { ready: true, engines: [] } };
  jest.mocked(requestJson).mockResolvedValueOnce(response);
  expect(await getEngineDirectory()).toEqual(response);
  expect(requestJson).toHaveBeenCalledWith("/api/external-engines", { signal: undefined, cache: "no-store" });
});

it("encodes engine ids and does not replay session or login requests after failed authentication", async () => {
  const loginOptions = {
    retryUnauthorized: false,
    suppressAuthRedirect: true,
    headers: { "X-Agent-WebClient-Device-Id": getClientDeviceId() },
  };
  await getEngineAuthStatus("plugin/engine");
  expect(requestJson).toHaveBeenLastCalledWith(
    "/api/external-engines/auth/status?engineId=plugin%2Fengine",
    expect.objectContaining(loginOptions),
  );
  const { signal } = new AbortController();
  await refreshEngineAuth("plugin/engine", signal);
  expect(requestJson).toHaveBeenLastCalledWith(
    "/api/external-engines/auth/refresh?engineId=plugin%2Fengine",
    { ...loginOptions, method: "POST", signal },
  );
  await startEngineAuth("plugin/engine", "login");
  expect(requestJson).toHaveBeenLastCalledWith(
    "/api/external-engines/auth/start",
    expect.objectContaining({
      method: "POST",
      ...loginOptions,
      body: JSON.stringify({ engineId: "plugin/engine", methodId: "login" }),
    }),
  );
  await cancelEngineAuth("op");
  expect(requestJson).toHaveBeenLastCalledWith(
    "/api/external-engines/auth/cancel",
    expect.objectContaining({ ...loginOptions, method: "POST", body: JSON.stringify({ authOperationId: "op" }) }),
  );
  const draft = { chatId: "chat_one", agentKey: "project" };
  await prepareEngineSession(draft);
  expect(requestJson).toHaveBeenLastCalledWith(
    "/api/external-engines/sessions/prepare",
    expect.objectContaining({
      method: "POST",
      retryUnauthorized: false,
      body: JSON.stringify(draft),
    }),
  );
});
