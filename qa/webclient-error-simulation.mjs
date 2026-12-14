// Offline fixtures only. No window listeners, runtime config or Desktop bridge.
const kinds = new Set(["render", "route", "error", "unhandledrejection"]);
const errorTypes = new Set([
  "Error", "TypeError", "RangeError", "ReferenceError", "SyntaxError", "URIError",
  "EvalError", "AggregateError", "DOMException", "TimeoutError",
]);
const buildId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const script = /^js\/(?:main\.[0-9a-f]{8}|\d{1,10}\.[0-9a-f]{8}\.chunk)\.js$/u;
const coordinate = n => Number.isInteger(n) && n > 0 && n <= 0x7fffffff;

function frame(build, url, line, column) {
  const prefix = build.origin + "/";
  if (typeof url !== "string" || !url.startsWith(prefix) ||
      !coordinate(line) || !coordinate(column)) return null;
  const file = url.slice(prefix.length).split(/[?#]/u, 1)[0];
  return script.test(file) && build.codeFiles.has(file) ? { file, line, column } : null;
}

function scriptFrames(build, stack, event) {
  const frames = [];
  if (typeof stack === "string") {
    const lines = stack.slice(0, 32768).split("\n", 65);
    if (stack.length > 32768) lines.pop();
    for (const line of lines) {
      if (frames.length === 20) break;
      if (line.length > 4096) continue;
      const at = /^at (?:async )?(?:.* \()?(https?:\/\/[^\s()]+):([1-9]\d{0,9}):([1-9]\d{0,9})\)?$/u.exec(line.trim());
      if (!at) continue;
      const location = frame(build, at[1], Number(at[2]), Number(at[3]));
      if (location) frames.push(location);
    }
  }
  if (!frames.length && event.kind === "error") {
    const location = frame(build, event.filename, event.lineno, event.colno);
    if (location) frames.push(location);
  }
  return frames;
}

/** Project a synthetic boundary, route, ErrorEvent or PromiseRejectionEvent.
 * Never serialize the thrown value, component stack, or the local copy report. */
export function projectWebclientError(event, build) {
  try {
    const { origin, webclientBuildId } = build;
    const { kind } = event;
    if (!kinds.has(kind) || !(build.codeFiles instanceof Set) || typeof origin !== "string" ||
        typeof webclientBuildId !== "string" || !buildId.test(webclientBuildId) ||
        !/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/u.test(origin) || new URL(origin).origin !== origin) return null;
    const value = kind === "unhandledrejection" ? event.reason : event.error;
    const error = value instanceof Error || value instanceof DOMException ? value : null;
    const name = error?.name;
    if (name === "AbortError") return null;
    return {
      schemaVersion: 1, webclientBuildId, kind,
      errorType: errorTypes.has(name) ? name : "Error",
      frames: scriptFrames(build, error?.stack, event),
    };
  } catch {
    return null;
  }
}
