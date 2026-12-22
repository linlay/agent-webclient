/**
 * @jest-environment jsdom
 * @jest-environment-options {"url":"http://127.0.0.1:11948/"}
 */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { WebClientRenderErrorBoundary, WebClientRenderErrorFallback, WebClientRouteErrorPage } from "./WebClientRenderError";
import { installRenderDiagnosticInteractions } from "@/shared/utils/renderDiagnostics";
import { useRouteError } from "react-router-dom";
import { copyText } from "@/shared/utils/copy";

jest.mock("@/shared/utils/copy", () => ({ copyText: jest.fn() }));
jest.mock("react-router-dom", () => ({ isRouteErrorResponse: () => false, useRouteError: jest.fn() }));
jest.mock("@/shared/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

it("reports actual React and router boundaries once and leaves diagnostic details local", () => {
  const id = "66666666-7777-4888-9999-000000000000";
  Object.assign(globalThis, {
    IS_REACT_ACT_ENVIRONMENT: true, __WEBCLIENT_BUILD__: { id },
    __AGENT_WEBCLIENT_RUNTIME_CONFIG__: { DESKTOP_APP: true }, __DESKTOP_WEBVIEW_BRIDGE__: true,
  });
  const inventory = document.createElement("script");
  inventory.type = "application/json";
  inventory.id = "desktop-error-build";
  inventory.textContent = JSON.stringify({ buildId: id, files: ["js/main.1234abcd.js"] });
  document.head.append(inventory);
  const receive = jest.fn();
  window.addEventListener("zenmind:desktop-error", receive);
  const stop = installRenderDiagnosticInteractions();
  const logging = jest.spyOn(console, "error").mockImplementation(() => undefined);
  const root = createRoot(document.createElement("div"));
  const error = new TypeError("private render details");
  function Broken(): never { throw error; }
  try {
    window.dispatchEvent(new CustomEvent("zenmind:desktop-error-collection", { detail: true }));
    act(() => root.render(React.createElement(WebClientRenderErrorBoundary, null, React.createElement(Broken))));
    jest.mocked(useRouteError).mockReturnValue({ data: "private response" });
    act(() => root.render(React.createElement(React.StrictMode, null, React.createElement(WebClientRouteErrorPage))));
    expect(receive.mock.calls.map(([event]) => JSON.parse(event.detail))).toEqual([
      { schemaVersion: 1, webclientBuildId: id, kind: "render", errorType: "TypeError", frames: [] },
      { schemaVersion: 1, webclientBuildId: id, kind: "route", errorType: "Error", frames: [] },
    ]);
  } finally {
    act(() => root.unmount());
    logging.mockRestore();
    stop();
    window.removeEventListener("zenmind:desktop-error", receive);
    inventory.remove();
    for (const key of ["__WEBCLIENT_BUILD__", "__AGENT_WEBCLIENT_RUNTIME_CONFIG__", "__DESKTOP_WEBVIEW_BRIDGE__"]) {
      Reflect.deleteProperty(globalThis, key);
    }
  }
});

it("copies the displayed report and keeps it stable across success and failure feedback", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  const root = createRoot(host);
  const logging = jest.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    act(() => root.render(React.createElement(WebClientRenderErrorFallback, { error: new Error("boom"), componentStack: "at BrokenComponent" })));
    const report = host.querySelector("details pre")!.textContent!;
    expect(JSON.parse(report).stack).toContain("at BrokenComponent");
    jest.mocked(copyText).mockResolvedValueOnce(undefined);
    await act(async () => host.querySelector("button")!.click());
    expect(copyText).toHaveBeenLastCalledWith(report);
    expect(host.querySelector('[role="status"]')?.textContent).toBe("renderError.copied");
    jest.mocked(copyText).mockRejectedValueOnce(new Error("clipboard unavailable"));
    await act(async () => host.querySelector("button")!.click());
    expect(host.querySelector('[role="status"]')?.textContent).toBe("renderError.copyFailed");
    expect(host.querySelector("details pre")!.textContent).toBe(report);
    expect(logging).toHaveBeenCalledWith("[webclient-render-error]", report);
  } finally {
    act(() => root.unmount());
    logging.mockRestore();
  }
});

it("includes the component stack when a child crashes and allows retry", () => {
  const rootHost = document.createElement("div");
  const root = createRoot(rootHost);
  const logging = jest.spyOn(console, "error").mockImplementation(() => undefined);
  let broken = true;
  function BrokenComponent() {
    if (broken) throw new Error("render failed");
    return React.createElement("p", null, "recovered");
  }
  try {
    act(() => root.render(React.createElement(WebClientRenderErrorBoundary, null, React.createElement(BrokenComponent))));
    expect(JSON.parse(rootHost.querySelector("details pre")!.textContent!).stack).toContain("BrokenComponent");
    broken = false;
    const retry = Array.from(rootHost.querySelectorAll("button")).find((button) => button.textContent === "renderError.retry")!;
    act(() => retry.click());
    expect(rootHost.textContent).toBe("recovered");
  } finally {
    act(() => root.unmount());
    logging.mockRestore();
  }
});
