const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const webpack = require('webpack');

const script = /^js\/(?:(main)\.[0-9a-f]{8}|(\d{1,10})\.[0-9a-f]{8}\.chunk)\.js$/;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const name = 'WebclientDiagnostics';

const localBuildLimit = 5;
const buildIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const localMarker = '.local-build';

// A .keep file, an unexpected file or a link anywhere protects the entire build.
function hasOnlySourceMaps(directory, topLevel = true) {
  const entries = fs.readdirSync(directory, { withFileTypes: true })
    .filter(entry => !(topLevel && entry.isFile() && [localMarker, 'build.json', 'manifest.json'].includes(entry.name)));
  return entries.length > 0 && entries.every(entry => {
    if (entry.isDirectory()) return hasOnlySourceMaps(path.join(directory, entry.name), false);
    return entry.isFile() && entry.name.endsWith('.map');
  });
}

function readLocalBuild(directory) {
  const id = path.basename(directory);
  const marker = path.join(directory, localMarker);
  const metadata = path.join(directory, 'build.json');
  if (!buildIdPattern.test(id) || !fs.lstatSync(directory, { throwIfNoEntry: false })?.isDirectory()
    || !fs.lstatSync(marker, { throwIfNoEntry: false })?.isFile()
    || !fs.lstatSync(metadata, { throwIfNoEntry: false })?.isFile()) return;
  try {
    const build = JSON.parse(fs.readFileSync(metadata, 'utf8'));
    if (build.id !== id || new Date(build.builtAt).toISOString() !== build.builtAt
      || fs.readFileSync(marker, 'utf8') !== JSON.stringify(build)
      || !hasOnlySourceMaps(directory)) return;
    return { directory, builtAt: build.builtAt };
  } catch {
    // Invalid or unreadable records are never eligible for removal.
  }
}

function rotateLocalBuilds(diagnostics, build) {
  const current = path.join(diagnostics, build.id);
  if (!fs.lstatSync(diagnostics).isDirectory() || !fs.lstatSync(current).isDirectory()) return;

  // Only successful new local builds opt in. Never adopt older maps by age or UUID alone.
  fs.writeFileSync(path.join(current, localMarker), JSON.stringify(build), { flag: 'wx' });
  if (!readLocalBuild(current)) return;
  const previous = fs.readdirSync(diagnostics)
    .filter(name => name !== build.id)
    .map(name => readLocalBuild(path.join(diagnostics, name)))
    .filter(record => record && record.builtAt <= build.builtAt)
    .sort((a, b) => b.builtAt.localeCompare(a.builtAt));
  for (const record of previous.slice(localBuildLimit - 1)) {
    if (readLocalBuild(record.directory)?.builtAt === record.builtAt) {
      fs.rmSync(record.directory, { recursive: true });
    }
  }
}

function revision(root) {
  // An isolated release workspace may itself be under another Git checkout.
  const source = path.join(root, '.webclient-build-source.json');
  if (fs.existsSync(source)) return JSON.parse(fs.readFileSync(source, 'utf8')).commit;
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'unknown';
  }
}

function checkPublicAssets(compilation, root) {
  const buildUrl = pathToFileURL(root + path.sep).href;
  for (const { name, source } of compilation.getAssets()) {
    if (/\.map$/i.test(name)) throw new Error('Unexpected public map: ' + name);
    if (!/\.(?:[cm]?js|css|html|json|svg)$/i.test(name)) continue;
    const text = source.source().toString();
    if (text.includes(buildUrl) || text.includes(root) || /file:\/\/\/(?:Users|home|[a-z]:\/Users)\//i.test(text)) {
      throw new Error('Build machine path in public asset: ' + name);
    }
    if (/^\s*\/\/[#@]\s*sourceMappingURL=/m.test(text)) throw new Error('Public source map reference: ' + name);
  }
}

function collectMaps(compilation, directory, originals, id) {
  const files = [];
  const maps = new Map();
  for (const { name: file, source, info } of compilation.getAssets()) {
    if (!file.startsWith('js/') || !file.endsWith('.js')) continue;
    const key = script.exec(file);
    const link = info.related?.sourceMap;
    // Webpack can emit a vendor re-export stub with no source positions.
    if (key?.[2] && !link) {
      const chunk = [...compilation.chunks].find(chunk => chunk.files.has(file));
      const modules = chunk && [...compilation.chunkGraph.getChunkModulesIterable(chunk)];
      if (modules?.length && modules.every(mod => /[\\/]node_modules[\\/]/.test(mod.identifier()))) {
        files.push({ file, sha256: sha(source.buffer()) });
        continue;
      }
    }
    if (!key || link !== directory + '/' + file + '.map') throw new Error('Missing or unrelated map: ' + file);
    const raw = compilation.getAsset(link).source.buffer();
    const map = JSON.parse(raw);
    const before = script.exec(map.file);
    if (!before || before[1] !== key[1] || before[2] !== key[2] || originals.get(map.file) !== sha(raw) ||
        map.version !== 3 || map.sourceRoot || map.sections || (map.x_buildId !== undefined && map.x_buildId !== id) ||
        !map.mappings || !map.sources?.length || !Array.isArray(map.names)) {
      throw new Error('Invalid map: ' + file);
    }
    originals.delete(map.file);
    compilation.deleteAsset(link);

    const js = source.buffer();
    // Retain source indices, but never archive dependency paths from the build machine.
    const sources = map.sources.map(source =>
      /^webpack:\/\/agent-webclient\/(?:\.\/)?src\/[\w./-]+$/.test(source) && !source.includes('..') ? source : '');
    const data = JSON.stringify({
      version: 3, file, sources, names: map.names, mappings: map.mappings,
      x_buildId: id, x_lineLengths: js.toString('utf8').split(/\r\n?|\n|\u2028|\u2029/u).map(line => line.length),
    });
    if (Buffer.byteLength(data) > 24 * 1024 * 1024) throw new Error('Map exceeds resolver limit: ' + file);
    maps.set(file, data);
    files.push({ file, sha256: sha(js), mapSha256: sha(data) });
  }
  if (!files.length || files.length > 4096 || originals.size) throw new Error('Incomplete script inventory');
  const inventory = JSON.stringify({ buildId: id, files: files.map(entry => entry.file).sort() });
  compilation.emitAsset('desktop-error-build.json', new webpack.sources.RawSource(inventory));
  // Inline the same public list for synchronous filtering without a request or a self-referential JS hash.
  const html = compilation.getAsset('index.html');
  if (html) {
    const input = html.source.source().toString();
    if (!input.includes('</head>')) throw new Error('Cannot embed WebClient script inventory');
    const tag = '<script type="application/json" id="desktop-error-build">' + inventory + '</script>';
    compilation.updateAsset('index.html', new webpack.sources.RawSource(input.replace('</head>', tag + '</head>')));
  }
  return { files, maps, inventory };
}

function archive(build, { files, maps, inventory }, dist, root) {
  const read = file => fs.readFileSync(path.join(dist, file));
  if (read('desktop-error-build.json').toString() !== inventory) throw new Error('Emitted inventory changed');
  const { id: buildId, version, commit } = build;
  const brand = 'webclient';
  const scripts = files.map(f => [f.file, f.sha256]).sort();
  const metadata = JSON.stringify(build, null, 2);
  const manifest = JSON.stringify({
    schemaVersion: 1, buildId, brand, version, commit, buildSha256: sha(metadata),
    scriptsSha256: sha(JSON.stringify([buildId, commit, brand, version, scripts])), files,
  });
  if (Buffer.byteLength(manifest) > 1024 * 1024) throw new Error('Manifest exceeds resolver limit');
  let parent = fs.realpathSync(root);
  const relative = path.relative(fs.realpathSync(dist), path.join(parent, 'diagnostics', brand));
  if (!path.isAbsolute(relative) && !relative.startsWith('..' + path.sep)) throw new Error('Unsafe diagnostics root');
  for (const part of ['diagnostics', brand]) {
    parent = path.join(parent, part);
    fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
    if (fs.realpathSync(parent) !== parent) throw new Error('Unexpected diagnostics symlink');
  }
  const out = path.join(parent, buildId);
  fs.mkdirSync(out, { mode: 0o700 });
  const save = (file, data) => fs.writeFileSync(path.join(out, file), data, { flag: 'wx', mode: 0o600 });
  try {
    fs.mkdirSync(path.join(out, 'js'), { mode: 0o700 });
    for (const { file, sha256, mapSha256 } of files) {
      if (sha(read(file)) !== sha256) throw new Error('Emitted script changed: ' + file);
      if (!mapSha256) continue;
      save(file + '.map', maps.get(file));
      if (sha(fs.readFileSync(path.join(out, file + '.map'))) !== mapSha256) throw new Error('Map write failed: ' + file);
    }
    save('build.json', metadata);
    save('manifest.json', manifest);
  } catch (error) {
    fs.rmSync(out, { recursive: true, force: true });
    throw error;
  }
  console.log('[diagnostics] ' + out);
  return parent;
}

module.exports = function diagnosticPlugins(root, production) {
  const build = {
    version: fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim(),
    commit: revision(root),
    builtAt: new Date().toISOString(),
    id: randomUUID(),
  };
  const define = new webpack.DefinePlugin({ __WEBCLIENT_BUILD__: JSON.stringify(build) });
  if (!production) return [define];
  if (!/^[a-f0-9]{40}([a-f0-9]{24})?$/.test(build.commit) || !/^v?\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(build.version)) {
    throw new Error('Production diagnostics require a valid revision and version');
  }
  const directory = '../diagnostics/webclient/' + build.id;
  return [
    define,
    new webpack.SourceMapDevToolPlugin({
      test: script,
      filename: directory + '/[file].map',
      append: false,
      noSources: true,
      moduleFilenameTemplate: 'webpack://agent-webclient/[resource-path]',
    }),
    {
      apply(compiler) {
        let pending, diagnostics;
        compiler.hooks.afterDone.tap('RotateLocalDiagnostics', stats => {
          if (!diagnostics || stats.hasErrors()) return;
          if (process.env.CI || process.env.AGENT_WEBCLIENT_BUILD_SOURCE_ROOT
            || fs.existsSync(path.join(root, '.webclient-build-source.json'))
            || !fs.existsSync(path.join(root, '.git'))
            || compiler.outputPath !== path.join(root, 'dist')) return;
          try {
            rotateLocalBuilds(diagnostics, build);
          } catch (error) {
            compiler.getInfrastructureLogger('DiagnosticBuildInfo').warn('Skipped diagnostics rotation', error);
          }
        });
        compiler.hooks.thisCompilation.tap(name, compilation => {
          diagnostics = undefined;
          const originals = new Map();
          // RealContentHashPlugin renames assets after source map generation. Bind each original pair first.
          compilation.hooks.processAssets.tap({ name, stage: webpack.Compilation.PROCESS_ASSETS_STAGE_OPTIMIZE_HASH - 1 }, () => {
            for (const asset of compilation.getAssets()) {
              if (!script.test(asset.name) || !asset.info.related?.sourceMap) continue;
              const raw = compilation.getAsset(asset.info.related.sourceMap).source.buffer();
              if (JSON.parse(raw).file !== asset.name) throw new Error('Original map mismatch: ' + asset.name);
              originals.set(asset.name, sha(raw));
            }
          });
          compilation.hooks.processAssets.tap({ name, stage: webpack.Compilation.PROCESS_ASSETS_STAGE_REPORT }, () => {
            if (compilation.errors.length) return;
            pending = collectMaps(compilation, directory, originals, build.id);
            checkPublicAssets(compilation, root);
          });
        });
        compiler.hooks.afterEmit.tap(name, compilation => {
          if (!compilation.errors.length) {
            diagnostics = archive(build, pending, compiler.outputPath, process.env.AGENT_WEBCLIENT_BUILD_SOURCE_ROOT || root);
          }
          pending = undefined;
        });
      },
    },
  ];
};
