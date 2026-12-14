import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { SourceMap } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";
import webpack from "webpack";
import diagnosticPlugins from "../scripts/webpack-diagnostics.cjs";
import { projectWebclientError } from "./webclient-error-simulation.mjs";

const origin = "http://127.0.0.1:11948";
const webclientBuildId = "66666666-7777-4888-9999-000000000000";
const main = "js/main.1234abcd.js";
const chunk = "js/10056.0be8ee7d.chunk.js";
const build = { origin, webclientBuildId, codeFiles: new Set([main, chunk]) };

test("render failure keeps only the independent build and one-based bundled positions", () => {
  const error = new TypeError("private conversation");
  error.stack = [
    "TypeError: private conversation",
    `    at SecretComponent (${origin}/${chunk}?token=private#hidden:7:991)`,
    `    at async ${origin}/${main}:1:238`,
    "    at file:///Users/Private/notes.js:8:9",
    "    at C:\\Private\\notes.js:1:2",
    `    at ${origin}/js/main.deadbeef.js:1:2`,
    `    at ${origin}/js/../${main}:1:2`,
    `    at ${origin}.example.org/${main}:1:2`,
    `    at https://external.invalid/${main}:1:2`,
  ].join("\n");
  const input = { kind: "render", error, componentStack: "private", details: { token: "private" } };
  assert.deepEqual(projectWebclientError(input, build), {
    schemaVersion: 1, webclientBuildId, kind: "render", errorType: "TypeError",
    frames: [{ file: chunk, line: 7, column: 991 }, { file: main, line: 1, column: 238 }],
  });
  assert.equal(error.message, "private conversation");
  assert.match(error.stack, /SecretComponent/u);
});

test("route response bodies and plain objects cannot supply a name or stack", () => {
  const error = { name: "RangeError", stack: `at ${origin}/${main}:1:2`, status: 404,
    data: { message: "private" }, details: "private" };
  assert.deepEqual(projectWebclientError({ kind: "route", error }, build), {
    schemaVersion: 1, webclientBuildId, kind: "route", errorType: "Error", frames: [],
  });
});

test("synthetic ErrorEvent falls back to a verified filename and exact coordinates", () => {
  const event = { kind: "error", message: "private", filename: `${origin}/${main}?secret`, lineno: 1, colno: 2 };
  assert.deepEqual(projectWebclientError(event, build).frames, [{ file: main, line: 1, column: 2 }]);
  for (const colno of [0, -1, 3.5, 2147483648, "8"]) {
    assert.deepEqual(projectWebclientError({ ...event, colno }, build).frames, []);
  }
  assert.deepEqual(projectWebclientError({ ...event, filename: "file:///private/file.js" }, build).frames, []);
});

test("unhandled rejections cap frames, use a fixed type and ignore cancellation", () => {
  const reason = new Error("private");
  reason.name = "secret-token";
  reason.stack = `    at ${origin}/${chunk}:1:4\n`.repeat(40);
  const event = { kind: "unhandledrejection", reason };
  assert.deepEqual(projectWebclientError(event, build), {
    schemaVersion: 1, webclientBuildId, kind: event.kind, errorType: "Error",
    frames: Array(20).fill({ file: chunk, line: 1, column: 4 }),
  });
  reason.name = "AbortError";
  assert.equal(projectWebclientError(event, build), null);
  assert.deepEqual(projectWebclientError({ ...event, reason: "private" }, build).frames, []);
});

test("no console, invalid build, foreign origin or hostile error enters the simulation", () => {
  const event = { kind: "error", error: new Error("private") };
  assert.equal(projectWebclientError({ kind: "console", message: "private" }, build), null);
  assert.equal(projectWebclientError(event, { ...build, webclientBuildId: "unknown" }), null);
  assert.equal(projectWebclientError(event, { ...build, origin: "https://external.invalid" }), null);
  Object.defineProperty(event.error, "stack", { get() { throw new Error("private"); } });
  assert.equal(projectWebclientError(event, build), null);
});

test("a synthetic Webpack bundle uses the same UUID and position as its private diagnostic output", async t => {
  const root = mkdtempSync(join(tmpdir(), "webclient-simulation-"));
  t.after(() => {
    rmSync(root, { recursive: true, force: true });
    assert.equal(existsSync(root), false);
  });
  writeFileSync(join(root, "VERSION"), "v0.0.1");
  writeFileSync(join(root, "fixture.js"), [
    "globalThis.id = __WEBCLIENT_BUILD__.id;",
    'globalThis.error = new TypeError("synthetic secret");',
  ].join("\n"));
  const output = join(root, "dist");
  await new Promise((resolve, reject) => {
    webpack({
      mode: "production", context: root, entry: "./fixture.js", cache: false, devtool: false,
      output: { path: output, filename: "js/[name].[contenthash:8].js" },
      plugins: diagnosticPlugins(root, true), optimization: { minimize: false },
    }, (err, stats) => {
      if (err) return reject(err);
      if (stats.hasErrors()) return reject(new Error(stats.toString("errors-only")));
      resolve();
    });
  });
  const [entry] = readdirSync(join(output, "js"));
  const file = "js/" + entry;
  const code = readFileSync(join(output, file), "utf8");
  const sandbox = { TypeError };
  runInNewContext(code, sandbox, { filename: origin + "/" + file });
  const diagnostics = join(root, "diagnostics", sandbox.id);
  assert.equal(JSON.parse(readFileSync(join(diagnostics, "build.json"), "utf8")).id, sandbox.id);
  assert.ok(existsSync(join(diagnostics, file + ".map")));
  assert.equal(existsSync(join(output, file + ".map")), false);
  assert.doesNotMatch(code, /sourceMappingURL/u);
  const lines = code.split("\n");
  const row = lines.findIndex(line => line.includes("new TypeError"));
  const projected = projectWebclientError({ kind: "render", error: sandbox.error }, {
    origin, webclientBuildId: sandbox.id, codeFiles: new Set([file]),
  });
  assert.equal(projected.webclientBuildId, sandbox.id);
  const [top] = projected.frames;
  assert.deepEqual(top, { file, line: row + 1, column: lines[row].indexOf("new TypeError") + 1 });
  assert.ok(projected.frames.every(item => item.file === file));
  const map = new SourceMap(JSON.parse(readFileSync(join(diagnostics, file + ".map"), "utf8")));
  const source = map.findEntry(top.line - 1, top.column - 1);
  assert.match(source.originalSource, /fixture\.js$/u);
  assert.equal(source.originalLine + 1, 2);
});
