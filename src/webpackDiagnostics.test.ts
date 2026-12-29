import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import webpack from 'webpack';

const diagnosticPlugins = require('../scripts/webpack-diagnostics.cjs');

describe('private production source maps', () => {
  const originalEnv = process.env;
  let root: string;
  let diagnostics: string;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.CI;
    delete process.env.AGENT_WEBCLIENT_BUILD_SOURCE_ROOT;
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'webclient-maps-'));
    diagnostics = path.join(root, 'diagnostics');
    fs.mkdirSync(path.join(root, '.git'));
    fs.writeFileSync(path.join(root, 'VERSION'), 'v1.0.0');
    fs.writeFileSync(path.join(root, 'entry.js'), 'console.log("fixture");');
  });

  afterEach(() => {
    process.env = originalEnv;
    fs.rmSync(root, { recursive: true, force: true });
  });

  function build() {
    return new Promise<webpack.Stats>((resolve, reject) => {
      webpack({
        context: root,
        mode: 'production',
        entry: './entry.js',
        output: { path: path.join(root, 'dist'), filename: 'js/[name].[contenthash:8].js' },
        optimization: { minimize: false },
        devtool: false,
        plugins: diagnosticPlugins(root, true),
      }, (error, stats) => {
        if (error || !stats) reject(error || new Error('Missing build stats'));
        else resolve(stats);
      });
    });
  }

  function fixture(day: number, managed = true) {
    const id = randomUUID();
    const directory = path.join(diagnostics, id);
    const metadata = { id, builtAt: new Date(Date.UTC(2025, 0, day)).toISOString(), version: 'v1.0.0', commit: 'unknown' };
    fs.mkdirSync(path.join(directory, 'js'), { recursive: true });
    fs.writeFileSync(path.join(directory, 'js/main.js.map'), '{}');
    fs.writeFileSync(path.join(directory, 'build.json'), JSON.stringify(metadata, null, 2));
    if (managed) fs.writeFileSync(path.join(directory, '.local-build'), JSON.stringify(metadata));
    return directory;
  }

  it('keeps the latest five by build time and never adopts legacy, pinned or unverified maps', async () => {
    const retained = [5, 4, 3, 2].map(day => fixture(day));
    const oldest = fixture(1);
    const legacy = fixture(1, false);
    const pinned = fixture(1);
    fs.writeFileSync(path.join(pinned, '.keep'), '');
    const broken = fixture(1);
    fs.writeFileSync(path.join(broken, 'build.json'), '{');
    const changed = fixture(1);
    fs.writeFileSync(path.join(changed, '.local-build'), 'mismatch');
    const extra = fixture(1);
    fs.writeFileSync(path.join(extra, 'js/notes.txt'), 'investigation');
    const linked = fixture(1);
    fs.symlinkSync(legacy, path.join(linked, 'js/linked'), 'junction');
    const alias = path.join(diagnostics, randomUUID());
    fs.symlinkSync(legacy, alias, 'junction');
    const before = fs.readdirSync(diagnostics);

    const stats = await build();
    expect(stats.toJson({ all: false, errors: true }).errors).toEqual([]);
    const added = fs.readdirSync(diagnostics).filter(id => !before.includes(id));
    expect(added).toHaveLength(1);
    const current = path.join(diagnostics, added[0]);
    expect(fs.existsSync(path.join(current, '.local-build'))).toBe(true);
    const dist = path.join(root, 'dist');
    const inventory = JSON.parse(fs.readFileSync(path.join(dist, 'desktop-error-build.json'), 'utf8'));
    expect(inventory).toEqual({ buildId: added[0], files: [expect.stringMatching(/^js\/main\.[0-9a-f]{8}\.js$/)] });
    const [script] = inventory.files;
    expect(JSON.parse(fs.readFileSync(path.join(current, script + '.map'), 'utf8')).file).toBe(script);
    expect(fs.readdirSync(dist).sort()).toEqual(['desktop-error-build.json', 'js']);
    expect(fs.readdirSync(path.join(dist, 'js'))).toEqual([path.basename(script)]);
    expect(fs.readFileSync(path.join(dist, script), 'utf8')).not.toContain('sourceMappingURL');
    expect(fs.existsSync(oldest)).toBe(false);
    for (const dir of [...retained, legacy, pinned, broken, changed, extra, linked, alias]) {
      expect(fs.existsSync(path.join(dir, 'js/main.js.map'))).toBe(true);
    }
  });

  it.each(['failed', 'release environment', 'release workspace', 'CI', 'linked root'])(
    'skips rotation and leaves no new local marker for %s', async scenario => {
      if (scenario === 'linked root') {
        const target = path.join(root, 'archive');
        fs.mkdirSync(target);
        fs.symlinkSync(target, diagnostics, 'junction');
      }
      const previous = [1, 2, 3, 4, 5].map(day => fixture(day));
      if (scenario === 'release environment') process.env.AGENT_WEBCLIENT_BUILD_SOURCE_ROOT = root;
      if (scenario === 'release workspace') fs.writeFileSync(path.join(root, '.webclient-build-source.json'), '{}');
      if (scenario === 'CI') process.env.CI = 'true';
      // Keep the entry in the script inventory even when compilation fails.
      if (scenario === 'failed') fs.writeFileSync(path.join(root, 'entry.js'), 'import "./missing.js";');
      const stats = await build();
      expect(stats.hasErrors()).toBe(scenario === 'failed');
      const marked = fs.readdirSync(diagnostics)
        .map(id => path.join(diagnostics, id))
        .filter(dir => fs.existsSync(path.join(dir, '.local-build')));
      expect(marked.sort()).toEqual(previous.sort());
    },
  );
});
