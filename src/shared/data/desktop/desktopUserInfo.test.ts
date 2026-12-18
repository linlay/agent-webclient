import {
  parseDesktopUserInfoMessage,
  requestDesktopUserInfo,
  subscribeDesktopUserInfo,
} from "@/shared/data/desktop/desktopUserInfo";
import {
  AGENT_WEBCLIENT_USER_INFO_CHANGED_MESSAGE_TYPE,
  AGENT_WEBCLIENT_USER_INFO_REQUEST_TYPE,
  AGENT_WEBCLIENT_USER_INFO_RESPONSE_TYPE,
} from "@/shared/contracts/generated/agentWebclientBridge";

const globalWithRuntimeConfig = globalThis as typeof globalThis & {
  __AGENT_WEBCLIENT_RUNTIME_CONFIG__?: Record<string, unknown>;
};

describe("Desktop user info bridge", () => {
  const originalWindow = globalThis.window;
  let listeners: Set<(event: MessageEvent) => void>;
  let mockWindow: any;

  beforeEach(() => {
    listeners = new Set();
    mockWindow = {
      location: { pathname: "/agent/demo", search: "" },
      parent: null,
      postMessage: jest.fn(),
      addEventListener: jest.fn((type: string, listener: EventListener) => {
        if (type === "message") {
          listeners.add(listener as unknown as (event: MessageEvent) => void);
        }
      }),
      removeEventListener: jest.fn((type: string, listener: EventListener) => {
        if (type === "message") {
          listeners.delete(listener as unknown as (event: MessageEvent) => void);
        }
      }),
      setTimeout,
      clearTimeout,
      __DESKTOP_WEBVIEW_BRIDGE__: true,
    };
    mockWindow.parent = mockWindow;
    (globalThis as unknown as { window?: typeof mockWindow }).window = mockWindow;
    globalWithRuntimeConfig.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
      BACKEND_MODE: "platform",
      DESKTOP_APP: "true",
    };
  });

  afterEach(() => {
    delete globalWithRuntimeConfig.__AGENT_WEBCLIENT_RUNTIME_CONFIG__;
    if (originalWindow) {
      (globalThis as unknown as { window?: Window & typeof globalThis }).window =
        originalWindow;
    }
    jest.restoreAllMocks();
  });

  function emit(data: Record<string, unknown>): void {
    for (const listener of listeners) {
      listener({ source: mockWindow, data } as MessageEvent);
    }
  }

  it("resolves sanitized user info from the matching Desktop response", async () => {
    mockWindow.postMessage.mockImplementation((payload: Record<string, string>) => {
      expect(payload.type).toBe(AGENT_WEBCLIENT_USER_INFO_REQUEST_TYPE);
      queueMicrotask(() => {
        emit({
          type: AGENT_WEBCLIENT_USER_INFO_RESPONSE_TYPE,
          requestId: payload.requestId,
          ok: true,
          userInfo: { sub: " user-1 ", name: " Alice ", email: "alice@example.test" },
        });
      });
    });

    await expect(requestDesktopUserInfo()).resolves.toEqual({
      sub: "user-1",
      name: "Alice",
    });
    expect(listeners.size).toBe(0);
  });

  it("resolves null when Desktop rejects the request", async () => {
    mockWindow.postMessage.mockImplementation((payload: Record<string, string>) => {
      queueMicrotask(() => {
        emit({
          type: AGENT_WEBCLIENT_USER_INFO_RESPONSE_TYPE,
          requestId: payload.requestId,
          ok: false,
          message: "User info unavailable",
        });
      });
    });

    await expect(requestDesktopUserInfo()).resolves.toBeNull();
    expect(listeners.size).toBe(0);
  });

  it("accepts user info updates pushed by the host", () => {
    const updates: Array<{ sub: string; name?: string } | null> = [];
    const unsubscribe = subscribeDesktopUserInfo((update) => updates.push(update));

    emit({
      type: AGENT_WEBCLIENT_USER_INFO_CHANGED_MESSAGE_TYPE,
      ok: true,
      userInfo: { sub: "user-1", name: "Alice" },
    });
    emit({
      type: AGENT_WEBCLIENT_USER_INFO_CHANGED_MESSAGE_TYPE,
      ok: false,
    });

    expect(updates).toEqual([{ sub: "user-1", name: "Alice" }, null]);
    unsubscribe();
    expect(listeners.size).toBe(0);
  });

  it("parses only successful payloads with a valid user identity", () => {
    expect(parseDesktopUserInfoMessage({ ok: true, userInfo: { sub: "user-1" } })).toEqual({
      sub: "user-1",
    });
    expect(parseDesktopUserInfoMessage({ ok: false, userInfo: { sub: "user-1" } })).toBeNull();
    expect(parseDesktopUserInfoMessage({ ok: true, userInfo: { sub: "" } })).toBeNull();
  });
});