import { setupRequestHarness } from "@/shared/data/__testUtils__/requestHarness";
import { setAccessToken } from "@/shared/data/api/http";
import { getDictationAvailability } from "./dictation";

describe("dictation capability authentication", () => {
  const { fetchMock } = setupRequestHarness();

  it.each(["standalone", "DESKTOP_APP", "DESKTOP_BROWSER_SESSION"])("uses the caller or host identity for %s", async mode => {
    globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = mode === "standalone" ? {} : { [mode]: "true" };
    setAccessToken("test-login");
    const data = { enabled: true, version: 1, codec: "pcm_s16le", sampleRate: 16000, channels: 1, frameMs: 20, websocketPath: "/api/dictation/ws" };
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ code: 0, data }) });
    await expect(getDictationAvailability(new AbortController().signal)).resolves.toBe(true);
    const [path, options] = fetchMock.mock.calls[0];
    expect(path).toBe("/api/dictation/capabilities");
    expect(options.credentials).toBe("same-origin");
    expect(options.redirect).toBe("error");
    expect(options.headers.Authorization).toBe(mode === "standalone" ? "Bearer test-login" : undefined);
  });
});
