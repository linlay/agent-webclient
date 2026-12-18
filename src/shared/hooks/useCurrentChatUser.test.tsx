/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { getGatewaySession } from "@/shared/data/auth/gatewaySession";
import {
  requestDesktopUserInfo,
  subscribeDesktopUserInfo,
} from "@/shared/data/desktop/desktopUserInfo";
import { useCurrentChatUser } from "@/shared/hooks/useCurrentChatUser";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("@/shared/data/auth/gatewaySession", () => ({
  getGatewaySession: jest.fn(),
}));
jest.mock("@/shared/data/desktop/desktopUserInfo", () => ({
  requestDesktopUserInfo: jest.fn(),
  subscribeDesktopUserInfo: jest.fn(),
}));

const getGatewaySessionMock = getGatewaySession as jest.Mock;
const requestDesktopUserInfoMock = requestDesktopUserInfo as jest.Mock;
const subscribeDesktopUserInfoMock = subscribeDesktopUserInfo as jest.Mock;

const globalWithRuntimeConfig = globalThis as typeof globalThis & {
  __AGENT_WEBCLIENT_RUNTIME_CONFIG__?: Record<string, unknown>;
};

let latestUser: { sub: string; name?: string } | null = null;
const Probe = () => {
  latestUser = useCurrentChatUser();
  return null;
};

describe("useCurrentChatUser", () => {
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;

  beforeEach(() => {
    latestUser = null;
    (window as unknown as { __DESKTOP_WEBVIEW_BRIDGE__?: boolean })
      .__DESKTOP_WEBVIEW_BRIDGE__ = true;
    window.history.replaceState({}, "", "/agent/demo");
  });

  afterEach(() => {
    if (root) {
      act(() => root?.unmount());
      root = null;
    }
    container?.remove();
    container = null;
    delete globalWithRuntimeConfig.__AGENT_WEBCLIENT_RUNTIME_CONFIG__;
    jest.clearAllMocks();
  });

  function renderProbe(): void {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root?.render(React.createElement(Probe)));
  }

  it("maps the gateway session user to watermark identity", () => {
    globalWithRuntimeConfig.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
      BACKEND_MODE: "gateway",
    };
    getGatewaySessionMock.mockReturnValue({
      user: { subject: "user-1", name: "Alice" },
    });

    renderProbe();

    expect(latestUser).toEqual({ sub: "user-1", name: "Alice" });
    expect(requestDesktopUserInfoMock).not.toHaveBeenCalled();
  });

  it("requests Desktop user info and applies host updates without a fallback", async () => {
    globalWithRuntimeConfig.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
      BACKEND_MODE: "platform",
      DESKTOP_APP: "true",
    };
    let push: ((user: { sub: string; name?: string } | null) => void) | null = null;
    subscribeDesktopUserInfoMock.mockImplementation((listener) => {
      push = listener;
      return jest.fn();
    });
    requestDesktopUserInfoMock.mockResolvedValue({ sub: "user-1", name: "Alice" });

    renderProbe();
    expect(latestUser).toBeNull();
    await act(async () => {
      await Promise.resolve();
    });
    expect(latestUser).toEqual({ sub: "user-1", name: "Alice" });

    act(() => push?.(null));
    expect(latestUser).toBeNull();
  });

  it("stays without identity when no Desktop bridge or gateway session exists", () => {
    globalWithRuntimeConfig.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
      BACKEND_MODE: "platform",
    };
    (window as unknown as { __DESKTOP_WEBVIEW_BRIDGE__?: boolean })
      .__DESKTOP_WEBVIEW_BRIDGE__ = false;
    renderProbe();
    expect(latestUser).toBeNull();
    expect(requestDesktopUserInfoMock).not.toHaveBeenCalled();
  });
});