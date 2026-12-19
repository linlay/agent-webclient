import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire, SourceMap } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";
import HtmlWebpackPlugin from "html-webpack-plugin";
import webpack from "webpack";
import diagnosticPlugins from "../scripts/webpack-diagnostics.cjs";

const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const commit = "a".repeat(40);

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "webclient-diagnostics-"));
  const previous = process.env.AGENT_WEBCLIENT_BUILD_SOURCE_ROOT;
  process.env.AGENT_WEBCLIENT_BUILD_SOURCE_ROOT = root;
  t.after(() => {
    if (previous === undefined) delete process.env.AGENT_WEBCLIENT_BUILD_SOURCE_ROOT;
    else process.env.AGENT_WEBCLIENT_BUILD_SOURCE_ROOT = previous;
    rmSync(root, { recursive: true, force: true });
    assert.equal(existsSync(root), false);
  });
  const build = join(root, "cache");
  mkdirSync(join(build, "src"), { recursive: true });
  writeFileSync(join(build, "VERSION"), "v1.2.3");
  writeFileSync(join(build, ".webclient-build-source.json"), JSON.stringify({ commit }));
  writeFileSync(join(build, "src/lazy.js"), 'export const lazy = "chunk";');
  writeFileSync(join(build, "src/fixture.ts"), [
    "globalThis.id = __WEBCLIENT_BUILD__.id;",
    'globalThis.error = new TypeError("fixture");',
    'globalThis.lazy = () => import("./lazy.js");',
  ].join("\n"));
  return { build, dist: join(build, "dist"), archive: join(root, "diagnostics/webclient") };
}

function compile(build, extra = []) {
  return new Promise((resolve, reject) => {
    webpack({
      context: build, entry: "./src/fixture.ts", mode: "production", cache: false, devtool: false,
      module: { rules: [{ test: /\.ts$/, loader: createRequire(import.meta.url).resolve("esbuild-loader"), options: { target: "es2020" } }] },
      output: {
        path: join(build, "dist"), publicPath: "/", clean: true,
        filename: "js/[name].[contenthash:8].js", chunkFilename: "js/[name].[contenthash:8].chunk.js",
      },
      plugins: [...diagnosticPlugins(build, true), new HtmlWebpackPlugin({ templateContent: "<html><head></head></html>" }), ...extra],
      optimization: { minimize: false },
    }, (err, stats) => {
      if (err) return reject(err);
      if (stats.hasErrors()) return reject(new Error(stats.toString("errors-only")));
      resolve();
    });
  });
}

test("the public inventory, executed script, private maps and checksums describe the same release", async t => {
  const { build, dist, archive } = fixture(t);
  await compile(build);
  const inventory = readFileSync(join(dist, "desktop-error-build.json"), "utf8");
  const { buildId: id, files } = JSON.parse(inventory);
  assert.deepEqual(JSON.parse(inventory), { buildId: id, files: readdirSync(join(dist, "js")).map(s => "js/" + s).sort() });
  assert.equal(files.length, 2);
  assert.ok(readFileSync(join(dist, "index.html"), "utf8").includes('id="desktop-error-build">' + inventory + '</script>'));
  assert.ok(!readdirSync(dist, { recursive: true }).some(file => /\.map$|^manifest\.json$|^build\.json$/.test(file)));
  const read = file => readFileSync(join(archive, id, file));
  const manifest = JSON.parse(read("manifest.json"));
  const info = JSON.parse(read("build.json"));
  assert.equal(info.id, id);
  assert.equal(info.commit, commit);
  assert.equal(info.version, "v1.2.3");
  const scripts = [];
  for (const file of files) {
    const code = readFileSync(join(dist, file), "utf8");
    assert.doesNotMatch(code, /sourceMappingURL/u);
    const raw = read(file + ".map");
    const map = JSON.parse(raw);
    assert.equal(map.file, file);
    assert.equal(map.x_buildId, id);
    assert.ok(!("sourcesContent" in map));
    assert.deepEqual(map.x_lineLengths, code.split(/\r\n?|\n|\u2028|\u2029/u).map(line => line.length));
    scripts.push({ file, sha256: sha(code), mapSha256: sha(raw) });
    if (!file.startsWith("js/main.")) continue;
    const sandbox = { self: {}, TypeError };
    runInNewContext(code, sandbox, { filename: "http://127.0.0.1:11948/" + file });
    assert.equal(sandbox.id, id);
    const [, line, column] = sandbox.error.stack.split("\n")[1].match(/:(\d+):(\d+)/u);
    const position = new SourceMap(map).findEntry(Number(line) - 1, Number(column) - 1);
    assert.match(position.originalSource, /^webpack:\/\/agent-webclient\/(?:\.\/)?src\/fixture\.ts$/u);
    assert.equal(position.originalLine + 1, 2);
    assert.equal(position.originalColumn + 1, 20);
  }
  const pairs = scripts.map(s => [s.file, s.sha256]).sort();
  assert.deepEqual({ ...manifest, files: manifest.files.sort((a, b) => a.file.localeCompare(b.file)) }, {
    schemaVersion: 1, buildId: id, brand: "webclient", version: info.version, commit, files: scripts,
    buildSha256: sha(read("build.json")), scriptsSha256: sha(JSON.stringify([id, commit, "webclient", info.version, pairs])),
  });
  await compile(build);
  assert.notEqual(JSON.parse(readFileSync(join(dist, "desktop-error-build.json"))).buildId, id);
  assert.equal(readdirSync(archive).length, 2);
});

test("rejects maps modified between generation and final content hashing", async t => {
  const { build, archive } = fixture(t);
  await assert.rejects(compile(build, [{
    apply(compiler) {
      compiler.hooks.thisCompilation.tap("ChangeMap", compilation => {
        compilation.hooks.processAssets.tap({ name: "ChangeMap", stage: webpack.Compilation.PROCESS_ASSETS_STAGE_OPTIMIZE_HASH }, () => {
          const map = compilation.getAssets().find(asset => asset.name.endsWith(".map"));
          compilation.updateAsset(map.name, new webpack.sources.RawSource(map.source.source() + " "));
        });
      });
    },
  }]), /Invalid map/);
  assert.equal(existsSync(archive), false);
});
