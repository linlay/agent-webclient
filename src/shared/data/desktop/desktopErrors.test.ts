/**
 * @jest-environment jsdom
 * @jest-environment-options {"url":"http://127.0.0.1:11948/chats/secret?token=private"}
 */
import { installRenderDiagnosticInteractions, recordRenderBreadcrumb } from "@/shared/utils/renderDiagnostics";
import { DESKTOP_LIVE_SURFACE_ACTIVE_EVENT } from "./desktopSurfaceLifecycle";
import { reportDesktopBoundaryError } from "./desktopErrors";

const webclientBuildId = "66666666-7777-4888-9999-000000000000";
const main = "js/main.1234abcd.js";
const chunk = "js/10056.0be8ee7d.chunk.js";
const origin = window.location.origin;
const ready = jest.fn();
const received = jest.fn();
const collection = (detail: unknown) => window.dispatchEvent(new CustomEvent("zenmind:desktop-error-collection", { detail }));
const rejection = (reason: unknown) => window.dispatchEvent(Object.assign(new Event("unhandledrejection"), { reason }));
const host = window as Window & { __DESKTOP_WEBVIEW_BRIDGE__?: boolean };
let stop: (() => void) | undefined;

function payload() {
  expect(received).toHaveBeenCalledTimes(1);
  const raw = received.mock.calls[0][0].detail;
  expect(typeof raw).toBe("string");
  expect(raw).not.toMatch(/secret|private|Users|token|external/);
  return JSON.parse(raw);
}

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(globalThis, {
    __WEBCLIENT_BUILD__: { id: webclientBuildId },
    __AGENT_WEBCLIENT_RUNTIME_CONFIG__: { DESKTOP_APP: true },
  });
  host.__DESKTOP_WEBVIEW_BRIDGE__ = true;
  const tag = document.createElement("script");
  tag.type = "application/json";
  tag.id = "desktop-error-build";
  tag.textContent = JSON.stringify({ buildId: webclientBuildId, files: [main, chunk] });
  document.head.append(tag);
  window.addEventListener("zenmind:desktop-error-ready", ready);
  window.addEventListener("zenmind:desktop-error", received);
});

afterEach(() => {
  stop?.();
  window.removeEventListener("zenmind:desktop-error-ready", ready);
  window.removeEventListener("zenmind:desktop-error", received);
  document.getElementById("desktop-error-build")?.remove();
  delete host.__DESKTOP_WEBVIEW_BRIDGE__;
  Reflect.deleteProperty(globalThis, "__WEBCLIENT_BUILD__");
  Reflect.deleteProperty(globalThis, "__AGENT_WEBCLIENT_RUNTIME_CONFIG__");
});

it.each(["browser", "standalone", "wrong build", "invalid file"])("does not connect in %s mode", mode => {
  if (mode === "browser") delete host.__DESKTOP_WEBVIEW_BRIDGE__;
  if (mode === "standalone") Object.assign(globalThis, { __AGENT_WEBCLIENT_RUNTIME_CONFIG__: {} });
  if (mode === "wrong build") Object.assign(globalThis, { __WEBCLIENT_BUILD__: { id: "unknown" } });
  if (mode === "invalid file") document.getElementById("desktop-error-build")!.textContent =
    JSON.stringify({ buildId: webclientBuildId, files: ["../" + main] });
  stop = installRenderDiagnosticInteractions();
  collection(true);
  reportDesktopBoundaryError("render", new Error("secret"));
  expect(ready).not.toHaveBeenCalled();
  expect(received).not.toHaveBeenCalled();
});

it("starts disabled and refuses to read errors before collection, after disabling or after cleanup", () => {
  const read = jest.fn(() => "secret");
  const error = Object.defineProperty(new Error(), "stack", { get: read });
  stop = installRenderDiagnosticInteractions();
  expect(ready).toHaveBeenCalledTimes(1);
  for (const state of [undefined, "true", 1, true, false]) {
    if (state !== undefined) collection(state);
    if (state !== true) {
      reportDesktopBoundaryError("route", error);
      rejection(error);
    }
  }
  stop();
  collection(true);
  reportDesktopBoundaryError("render", error);
  expect(read).not.toHaveBeenCalled();
  expect(received).not.toHaveBeenCalled();
});

it("shares only fixed actions from the current collection period, never local routes or input", () => {
  stop = installRenderDiagnosticInteractions();
  recordRenderBreadcrumb("event", "content.start");
  collection(true);
  recordRenderBreadcrumb("interaction", "input");
  recordRenderBreadcrumb("event", "request.query.secret");
  recordRenderBreadcrumb("interaction", "a");
  recordRenderBreadcrumb("event", "request.query");
  recordRenderBreadcrumb("event", "run.start");
  recordRenderBreadcrumb("event", "content.snapshot");
  reportDesktopBoundaryError("render", new Error("private"));
  expect(payload().breadcrumbs).toEqual(["navigate", "send-message", "request", "render"]);
  received.mockClear();
  recordRenderBreadcrumb("event", "request.query");
  collection(true);
  reportDesktopBoundaryError("render", new Error("next account"));
  expect(payload()).not.toHaveProperty("breadcrumbs");
  received.mockClear();
  collection(false);
  recordRenderBreadcrumb("event", "request.steer");
  collection(true);
  reportDesktopBoundaryError("render", new Error("secret"));
  expect(payload()).not.toHaveProperty("breadcrumbs");
  received.mockClear();
  for (let i = 0; i < 21; i++) recordRenderBreadcrumb("event", "run.start");
  recordRenderBreadcrumb("interaction", "a");
  reportDesktopBoundaryError("route", new Error());
  expect(payload().breadcrumbs).toEqual([...Array(19).fill("request"), "navigate"]);
});

it("requires fresh collection on restore, visibility, resume and Desktop surface activation", () => {
  stop = installRenderDiagnosticInteractions();
  collection(true);
  window.dispatchEvent(new Event("pagehide"));
  reportDesktopBoundaryError("route", {});
  window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  document.dispatchEvent(new Event("resume"));
  document.dispatchEvent(new Event("visibilitychange"));
  collection(true);
  window.dispatchEvent(new CustomEvent(DESKTOP_LIVE_SURFACE_ACTIVE_EVENT, { detail: { active: true } }));
  reportDesktopBoundaryError("route", {});
  expect(ready).toHaveBeenCalledTimes(5);
  expect(received).not.toHaveBeenCalled();
  collection(true);
  reportDesktopBoundaryError("route", { name: "RangeError", stack: "secret", data: { message: "private" } });
  expect(payload()).toEqual({ schemaVersion: 1, webclientBuildId, kind: "route", errorType: "Error", frames: [] });
});

it("accepts a synchronous ready reply, keeps only known positions and deduplicates across callbacks", () => {
  ready.mockImplementationOnce(() => collection(true));
  stop = installRenderDiagnosticInteractions();
  const error = new TypeError("private");
  error.stack = [
    "TypeError: private",
    `    at secret (${origin}/${chunk}?token=private#hidden:7:991)`,
    `    at async ${origin}/${main}:1:238`,
    "    at file:///Users/Private/notes.js:8:9",
    `    at ${origin}/js/main.deadbeef.js:1:2`,
    `    at ${origin}/js/../${main}:1:2`,
    `    at ${origin}.example.org/${main}:1:2`,
    `    at https://external.invalid/${main}:1:2`,
  ].join("\n");
  reportDesktopBoundaryError("render", error);
  rejection(error);
  window.dispatchEvent(new ErrorEvent("error", { error }));
  expect(payload()).toEqual({
    schemaVersion: 1, webclientBuildId, kind: "render", errorType: "TypeError",
    frames: [{ file: chunk, line: 7, column: 991 }, { file: main, line: 1, column: 238 }],
  });
  expect(error.message).toBe("private");
});

it("only falls back to current-build ErrorEvent filenames with one-based coordinates", () => {
  stop = installRenderDiagnosticInteractions();
  collection(true);
  const filename = origin + "/" + main + "?token=secret";
  for (const colno of [0, 2147483648, 2]) {
    window.dispatchEvent(new ErrorEvent("error", { filename, lineno: 1, colno, message: "private" }));
  }
  window.dispatchEvent(new ErrorEvent("error", { filename: "file:///private/file.js", lineno: 1, colno: 1 }));
  expect(payload()).toEqual({
    schemaVersion: 1, webclientBuildId, kind: "error", errorType: "Error", frames: [{ file: main, line: 1, column: 2 }],
  });
});

it("ignores cancellations, throwing accessors and external faults and bounds rejection frames", () => {
  stop = installRenderDiagnosticInteractions();
  collection(true);
  const stack = `    at ${origin}/${chunk}:1:4\n`.repeat(40);
  rejection(Object.assign(new Error(), { name: "AbortError", stack }));
  rejection(Object.defineProperty(new Error(), "stack", { get() { throw new Error("private"); } }));
  rejection(Object.assign(new Error(), { stack: `at https://external.invalid/${main}:1:2\n` + stack }));
  rejection(Object.assign(new Error("private"), { name: "secret", stack }));
  expect(payload()).toEqual({
    schemaVersion: 1, webclientBuildId, kind: "unhandledrejection", errorType: "Error",
    frames: Array(20).fill({ file: chunk, line: 1, column: 4 }),
  });
});
