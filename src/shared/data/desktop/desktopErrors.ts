import {
  AGENT_WEBCLIENT_ERROR_COLLECTION_EVENT, AGENT_WEBCLIENT_ERROR_EVENT, AGENT_WEBCLIENT_ERROR_READY_EVENT,
  AGENT_WEBCLIENT_ERROR_MAX_ITEMS, type AgentWebclientErrorAction, type AgentWebclientErrorReport,
} from "@/shared/contracts/generated/agentWebclientBridge";
import { hasDesktopHostBridge } from "./desktopHostBridge";
import { DESKTOP_LIVE_SURFACE_ACTIVE_EVENT, type DesktopLiveSurfaceActiveEventDetail } from "./desktopSurfaceLifecycle";

type Kind = AgentWebclientErrorReport["kind"];
type Frame = AgentWebclientErrorReport["frames"][number];
const errorTypes = new Set([
  "Error", "TypeError", "RangeError", "ReferenceError", "SyntaxError", "URIError",
  "EvalError", "AggregateError", "DOMException", "TimeoutError",
]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const script = /^js\/(?:main\.[0-9a-f]{8}|\d{1,10}\.[0-9a-f]{8}\.chunk)\.js$/u;
const coordinate = (n: number) => Number.isInteger(n) && n > 0 && n <= 0x7fffffff;

function readScripts(id: string): Set<string> | null {
  try {
    const data = JSON.parse(document.getElementById("desktop-error-build")?.textContent || "");
    if (data.buildId !== id || !Array.isArray(data.files) || !data.files.length || data.files.length > 4096 ||
        !data.files.every((file: unknown) => typeof file === "string" && script.test(file))) return null;
    return new Set(data.files);
  } catch {
    return null;
  }
}

function scriptFrames(files: Set<string>, stack?: string, event?: ErrorEvent): Frame[] {
  const prefix = window.location.origin + "/";
  const frames: Frame[] = [];
  function ownFile(url: string) {
    if (!url.startsWith(prefix)) return;
    const file = url.slice(prefix.length).split(/[?#]/u, 1)[0];
    return files.has(file) ? file : undefined;
  }

  const fallback = event?.filename && ownFile(event.filename);
  if (event?.filename && !fallback) return [];
  if (typeof stack === "string") {
    const lines = stack.slice(0, 32768).split("\n", 65);
    if (stack.length > 32768) lines.pop();
    for (const line of lines) {
      if (frames.length === AGENT_WEBCLIENT_ERROR_MAX_ITEMS) break;
      if (line.length > 4096) continue;
      const at = /^at (?:async )?(?:.* \()?([^\s()]+):([1-9]\d{0,9}):([1-9]\d{0,9})\)?$/u.exec(line.trim());
      if (!at) continue;
      const file = ownFile(at[1]);
      if (!file && !frames.length && !fallback) return [];
      const row = Number(at[2]), column = Number(at[3]);
      if (file && coordinate(row) && coordinate(column)) frames.push({ file, line: row, column });
    }
  }
  if (!frames.length && fallback && event && coordinate(event.lineno) && coordinate(event.colno)) {
    frames.push({ file: fallback, line: event.lineno, column: event.colno });
  }
  return frames;
}

let capture: ((kind: Kind, value: unknown, event?: ErrorEvent) => void) | undefined;
const breadcrumbs: AgentWebclientErrorAction[] = [];

// Never read back the richer local history: it can include routes and pre-collection events.
export function recordDesktopAction(kind: "interaction" | "event", name: string): void {
  if (!capture) return;
  let action: AgentWebclientErrorAction;
  if (kind === "interaction" && name === "a") action = "navigate";
  else if (kind !== "event") return;
  else if (name === "request.query" || name === "request.steer") action = "send-message";
  else if (name === "run.start") action = "request";
  else if (name === "content.start" || name === "content.snapshot") action = "render";
  else return;
  breadcrumbs.push(action);
  if (breadcrumbs.length > AGENT_WEBCLIENT_ERROR_MAX_ITEMS) breadcrumbs.shift();
}

export function reportDesktopBoundaryError(kind: "render" | "route", value: unknown): void {
  capture?.(kind, value);
}

export function installDesktopErrors(webclientBuildId: string): () => void {
  const embedded = () => window.top === window && hasDesktopHostBridge() &&
    /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/u.test(window.location.origin);
  if (!embedded() || !uuid.test(webclientBuildId)) return () => {};
  const files = readScripts(webclientBuildId);
  if (!files) return () => {};

  const seen = new WeakSet<object>();
  let sending = false;
  const report = (kind: Kind, value: unknown, event?: ErrorEvent) => {
    if (sending || !embedded()) return;
    sending = true;
    try {
      const object = typeof value === "object" && value !== null ? value : null;
      if (object && seen.has(object)) return;
      const error = value instanceof Error || value instanceof DOMException ? value : null;
      const name = error?.name;
      if (name === "AbortError") return;
      const frames = scriptFrames(files, error?.stack, event);
      // Global callbacks also see unrelated scripts. Only boundaries establish origin without a frame.
      if (!frames.length && (kind === "error" || kind === "unhandledrejection")) return;
      if (capture !== report) return;
      if (object) seen.add(object);
      const payload: AgentWebclientErrorReport = {
        schemaVersion: 1, webclientBuildId, kind, errorType: name && errorTypes.has(name) ? name : "Error", frames,
        ...(breadcrumbs.length ? { breadcrumbs } : {}),
      };
      window.dispatchEvent(new CustomEvent(AGENT_WEBCLIENT_ERROR_EVENT, { detail: JSON.stringify(payload) }));
    } catch {
      // Throwing accessors or an unavailable host must not interfere with local diagnostics.
    } finally {
      sending = false;
    }
  };
  const onError = (event: ErrorEvent) => report("error", event.error, event);
  const onRejection = (event: PromiseRejectionEvent) => report("unhandledrejection", event.reason);
  function disable() {
    if (capture !== report) return;
    capture = undefined;
    breadcrumbs.length = 0;
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  }
  function collection(event: Event) {
    if ((event as CustomEvent).detail !== true || !embedded()) return disable();
    // A new notification can mark an account change on the same page.
    breadcrumbs.length = 0;
    if (capture === report) return;
    capture = report;
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
  }
  function ready() {
    disable();
    if (embedded()) window.dispatchEvent(new Event(AGENT_WEBCLIENT_ERROR_READY_EVENT));
  }
  const onShow = (event: PageTransitionEvent) => { if (event.persisted) ready(); };
  const onVisible = () => { if (!document.hidden) ready(); };
  const onActive = (event: Event) => {
    if ((event as CustomEvent<DesktopLiveSurfaceActiveEventDetail>).detail?.active === true) ready();
  };
  window.addEventListener(AGENT_WEBCLIENT_ERROR_COLLECTION_EVENT, collection);
  window.addEventListener("pageshow", onShow);
  window.addEventListener("pagehide", disable);
  window.addEventListener(DESKTOP_LIVE_SURFACE_ACTIVE_EVENT, onActive);
  document.addEventListener("visibilitychange", onVisible);
  document.addEventListener("resume", ready);
  ready();
  return () => {
    disable();
    window.removeEventListener(AGENT_WEBCLIENT_ERROR_COLLECTION_EVENT, collection);
    window.removeEventListener("pageshow", onShow);
    window.removeEventListener("pagehide", disable);
    window.removeEventListener(DESKTOP_LIVE_SURFACE_ACTIVE_EVENT, onActive);
    document.removeEventListener("visibilitychange", onVisible);
    document.removeEventListener("resume", ready);
  };
}
