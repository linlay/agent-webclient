const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { randomUUID } = require('crypto');
const { pathToFileURL } = require('node:url');
const webpack = require('webpack');

const localBuildLimit = 5;
const buildIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const localMarker = '.local-build';

// A .keep file, an unexpected file or a link anywhere protects the entire build.
function hasOnlySourceMaps(directory, topLevel = true) {
  const entries = fs.readdirSync(directory, { withFileTypes: true })
    .filter(entry => !(topLevel && entry.isFile() && [localMarker, 'build.json'].includes(entry.name)));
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

function rotateLocalBuilds(root, build) {
  const diagnostics = path.join(root, 'diagnostics');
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

// Use final hashed filenames for both the host's allowlist and the page's local filter.
function emitDesktopInventory(compilation, buildId) {
  const html = compilation.getAsset('index.html');
  if (!html) return;
  const files = compilation.getAssets().map(asset => asset.name)
    .filter(name => name.startsWith('js/') && name.endsWith('.js')).sort();
  if (!files.length || files.length > 4096 ||
      files.some(file => !/^js\/(?:main\.[0-9a-f]{8}|\d{1,10}\.[0-9a-f]{8}\.chunk)\.js$/.test(file))) {
    throw new Error('Invalid Desktop script inventory');
  }
  // Webpack may replace the content hash after creating the private map.
  for (const file of files) {
    const map = compilation.getAsset('../diagnostics/' + buildId + '/' + file + '.map');
    if (!map) continue;
    const data = JSON.parse(map.source.source().toString());
    if (data.file === file) continue;
    data.file = file;
    compilation.updateAsset(map.name, new webpack.sources.RawSource(JSON.stringify(data)));
  }
  const inventory = JSON.stringify({ buildId, files });
  const input = html.source.source().toString();
  if (!input.includes('</head>')) throw new Error('Cannot embed Desktop script inventory');
  const tag = '<script type="application/json" id="desktop-error-build">' + inventory + '</script>';
  compilation.updateAsset('index.html', new webpack.sources.RawSource(input.replace('</head>', tag + '</head>')));
  compilation.emitAsset('desktop-error-build.json', new webpack.sources.RawSource(inventory));
}

module.exports = function diagnosticPlugins(root, production) {
  let commit = 'unknown';
  try {
    commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    // Release builds use an isolated workspace without .git.
    try { commit = JSON.parse(fs.readFileSync(path.join(root, '.webclient-build-source.json'), 'utf8')).commit || 'unknown'; }
    catch { /* Source archives may have no revision metadata. */ }
  }
  const build = {
    version: fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim(),
    commit,
    builtAt: new Date().toISOString(),
    id: randomUUID(),
  };
  const directory = `../diagnostics/${build.id}`;
  return [
    new webpack.DefinePlugin({ __WEBCLIENT_BUILD__: JSON.stringify(build) }),
    ...(production ? [
      // Maps live outside dist, so the Desktop bundle never serves or ships source code.
      new webpack.SourceMapDevToolPlugin({
        filename: `${directory}/[file].map`,
        append: false,
        noSources: true,
        moduleFilenameTemplate: ({ absoluteResourcePath, hash }) => {
          const file = path.relative(root, absoluteResourcePath).split(path.sep).join('/');
          return 'webpack://agent-webclient/' + (file.startsWith('src/') ? file : 'vendor/' + hash);
        },
        fallbackModuleFilenameTemplate: 'webpack://agent-webclient/module/[hash]',
      }),
      {
        apply(compiler) {
          compiler.hooks.afterDone.tap('RotateLocalDiagnostics', stats => {
            if (!stats || stats.hasErrors() || !stats.compilation.emittedAssets.has(directory + '/build.json')) return;
            if (process.env.CI || process.env.AGENT_WEBCLIENT_BUILD_SOURCE_ROOT
              || fs.existsSync(path.join(root, '.webclient-build-source.json'))
              || !fs.existsSync(path.join(root, '.git'))
              || compiler.outputPath !== path.join(root, 'dist')) return;
            try {
              rotateLocalBuilds(root, build);
            } catch (error) {
              compiler.getInfrastructureLogger('DiagnosticBuildInfo').warn('Skipped diagnostics rotation', error);
            }
          });
          compiler.hooks.thisCompilation.tap('DiagnosticBuildInfo', (compilation) => {
            compilation.hooks.processAssets.tap({ name: 'DiagnosticBuildInfo', stage: webpack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL }, () => {
              compilation.emitAsset(`${directory}/build.json`, new webpack.sources.RawSource(JSON.stringify(build, null, 2)));
            });
            compilation.hooks.processAssets.tap({ name: 'CheckBuildPaths', stage: webpack.Compilation.PROCESS_ASSETS_STAGE_REPORT }, () => {
              emitDesktopInventory(compilation, build.id);
              const buildUrl = pathToFileURL(root + path.sep).href;
              for (const { name, source } of compilation.getAssets()) {
                if (name.startsWith('../')) continue;
                if (/\.map$/i.test(name)) throw new Error('Unexpected public map: ' + name);
                if (!/\.(?:[cm]?js|css|html|json|svg)$/i.test(name)) continue;
                const text = source.source().toString();
                if (/^\s*\/\/[#@]\s*sourceMappingURL=/m.test(text)) throw new Error('Public source map reference: ' + name);
                if (text.includes(buildUrl) || text.includes(root) || /file:\/\/\/(?:Users|home|[a-z]:\/Users)\//i.test(text)) {
                  throw new Error('Build machine file URL in public asset: ' + name);
                }
              }
            });
          });
        },
      },
    ] : []),
  ];
};
