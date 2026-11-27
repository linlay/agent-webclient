/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { GatewayAuthBoundary } from "./GatewayAuthBoundary";
import { requestWithAuth } from "@/shared/data/api/http";
import { resetGatewaySessionForTests } from "@/shared/data/auth/gatewaySession";
import {
  resetAuthCoordinatorForTests,
  setAuthCoordinatorNavigationForTests,
} from "@/shared/data/auth/authCoordinator";

jest.mock("antd", () => ({
  Button: "button",
  Modal: ({ children }: { children: React.ReactNode }) => <div role="dialog">{children}</div>,
  Result: ({ title, extra }: { title: string; extra: React.ReactNode }) => <div>{title}{extra}</div>,
  Spin: () => null,
}));

function session(authenticated: boolean) {
  return {
    authenticated,
    user: authenticated ? { subject: "test-account" } : null,
    csrfToken: authenticated ? "csrf-fixture" : "",
    auth: { mode: "sso", loginUrl: "/auth/zenmind/start" },
    features: { officialWebSession: true },
  };
}

function response(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) } as Response;
}

describe("GatewayAuthBoundary", () => {
  const runtime = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const originalFetch = global.fetch;
  const originalConfig = runtime.__AGENT_WEBCLIENT_RUNTIME_CONFIG__;
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    runtime.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { BACKEND_MODE: "gateway" };
    runtime.IS_REACT_ACT_ENVIRONMENT = true;
    resetGatewaySessionForTests();
    resetAuthCoordinatorForTests();
    jest.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    window.history.replaceState(null, "", "/chat/example?tab=1#latest");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    global.fetch = originalFetch;
    runtime.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = originalConfig;
    delete runtime.IS_REACT_ACT_ENVIRONMENT;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("pauses sends immediately on visibility, preserves the draft during an outage and allows retry", async () => {
    let complete!: (value: Response) => void;
    const fetchMock = jest.fn()
      .mockResolvedValueOnce(response(session(true)))
      .mockReturnValueOnce(new Promise<Response>((resolve) => { complete = resolve; }))
      .mockResolvedValueOnce(response(session(true)))
      .mockResolvedValueOnce(response({}));
    global.fetch = fetchMock;

    await act(async () => {
      root.render(<GatewayAuthBoundary><input defaultValue="existing draft" /></GatewayAuthBoundary>);
    });
    const draft = container.querySelector("input");

    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await expect(requestWithAuth("/api/query", { method: "POST" }))
        .rejects.toMatchObject({ code: "web_session_unavailable" });
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(container.querySelector("[role=dialog]")).not.toBeNull();
    expect(container.querySelector("input")).toBe(draft);

    await act(async () => complete(response({ error: "web_session_unavailable" }, 503)));
    await expect(requestWithAuth("/api/query", { method: "POST" }))
      .rejects.toMatchObject({ status: 503, code: "web_session_unavailable" });

    await act(async () => container.querySelector("button")?.click());
    expect(container.querySelector("[role=dialog]")).toBeNull();
    expect(container.querySelector("input")).toBe(draft);
    await requestWithAuth("/api/query", { method: "POST" });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/query", expect.objectContaining({
      credentials: "same-origin",
      headers: expect.objectContaining({ "X-CSRF-Token": "csrf-fixture" }),
    }));
  });

  it("opens the Bot workspace once, observes lifecycle transitions, and explicitly reopens after deletion", async () => {
    jest.useFakeTimers();
    const fetchMock = jest.fn()
      .mockResolvedValueOnce(response({ ...session(true), features: { officialWebSession: true, botLifecycle: true } }))
      .mockResolvedValueOnce(response({ status: "pending_claim" }))
      .mockResolvedValueOnce(response({ status: "stopped" }))
      .mockResolvedValueOnce(response({ status: "deleted" }))
      .mockResolvedValueOnce(response({ status: "preparing" }, 202))
      .mockResolvedValueOnce(response({ status: "ready" }))
      .mockResolvedValueOnce(response({ status: "failed" }));
    global.fetch = fetchMock;

    await act(async () => {
      root.render(<GatewayAuthBoundary><input defaultValue="Bot workspace" /></GatewayAuthBoundary>);
    });
    const statuses = new Set([container.querySelector("[role=status]")?.textContent]);
    expect(container.querySelector("input")).toBeNull();
    expect(fetchMock.mock.calls[0][0]).toBe("/api/gateway/session");
    expect(fetchMock.mock.calls[1]).toEqual(["/api/gateway/v1/bot/ensure", expect.objectContaining({
      method: "POST",
      body: '{"reopen":false}',
      headers: expect.objectContaining({ "X-CSRF-Token": "csrf-fixture" }),
    })]);

    for (let i = 0; i < 2; i++) {
      await act(async () => jest.advanceTimersByTime(10_000));
      expect(fetchMock).toHaveBeenLastCalledWith("/api/gateway/v1/bot", expect.objectContaining({ method: "GET" }));
      statuses.add(container.querySelector("[role=status]")?.textContent);
      expect(container.querySelector("input")).toBeNull();
    }
    expect(statuses.size).toBe(3);

    await act(async () => container.querySelector("button")?.click());
    expect(fetchMock).toHaveBeenLastCalledWith("/api/gateway/v1/bot/ensure", expect.objectContaining({
      method: "POST",
      body: '{"reopen":true}',
    }));
    expect(container.querySelector("input")).toBeNull();
    await act(async () => jest.advanceTimersByTime(2_000));
    const draft = container.querySelector("input");
    expect(draft?.value).toBe("Bot workspace");
    await act(async () => jest.advanceTimersByTime(10_000));
    expect(container.querySelector("[role=dialog]")).not.toBeNull();
    expect(container.querySelector("input")).toBe(draft);
  });

  it("reads the authenticated login page session without opening the Bot", async () => {
    window.history.replaceState(null, "", "/login");
    global.fetch = jest.fn().mockResolvedValueOnce(response({
      ...session(true), features: { officialWebSession: true, botLifecycle: true },
    }));
    await act(async () => {
      root.render(<GatewayAuthBoundary><div>Login page</div></GatewayAuthBoundary>);
    });
    expect(container.textContent).toBe("Login page");
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("returns to the WebClient login screen when visibility recheck confirms revocation", async () => {
    const navigate = jest.fn();
    setAuthCoordinatorNavigationForTests(navigate);
    global.fetch = jest.fn().mockResolvedValueOnce(response(session(true))).mockResolvedValueOnce(response(session(false)));
    await act(async () => {
      root.render(<GatewayAuthBoundary><div>Bot workspace</div></GatewayAuthBoundary>);
    });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(navigate).toHaveBeenCalledWith("/login?return_to=%2Fchat%2Fexample%3Ftab%3D1%23latest");
    await expect(requestWithAuth("/api/query", { method: "POST" }))
      .rejects.toMatchObject({ code: "web_session_unavailable" });
  });
});
