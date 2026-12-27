import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

describe('webpack devServer proxy', () => {
  const originalEnv = process.env;

  function loadApiProxyRule() {
    process.env = {
      ...originalEnv,
      BASE_URL: 'http://backend.example.com',
    };

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const configFactory = require('../webpack.config.js');
    const config = configFactory({}, { mode: 'development' });
    const proxyRules = Array.isArray(config.devServer?.proxy) ? config.devServer.proxy : [];
    const apiRule = proxyRules.find((rule: { context?: string[] }) =>
      Array.isArray(rule.context) && rule.context.includes('/api'));

    expect(apiRule).toBeTruthy();
    expect(typeof apiRule.onProxyReq).toBe('function');
    expect(typeof apiRule.onProxyRes).toBe('function');
    return { apiRule, config };
  }

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
    jest.resetModules();
  });

  it('enables websocket proxying for voice endpoint', () => {
    process.env = {
      ...originalEnv,
      BASE_URL: 'http://backend.example.com',
    };

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const configFactory = require('../webpack.config.js');
    const config = configFactory({}, { mode: 'development' });
    const proxyRules = Array.isArray(config.devServer?.proxy) ? config.devServer.proxy : [];
    const voiceRule = proxyRules.find((rule: { context?: string[] }) =>
      Array.isArray(rule.context) && rule.context.includes('/api/voice/ws'));
    const voiceApiRule = proxyRules.find((rule: { context?: string[] }) =>
      Array.isArray(rule.context) && rule.context.includes('/api/voice'));

    expect(voiceRule).toBeTruthy();
    expect(voiceRule.ws).toBe(true);
    expect(voiceRule.target).toBe('http://backend.example.com');
    expect(voiceApiRule).toBeUndefined();
  });

  it.each(['/api/terminal/ws', '/api/dictation/ws', '/api/voice/read-aloud/ws'])('proxies %s before /api with same-origin Origin rewriting', path => {
    const { config } = loadApiProxyRule();
    const proxyRules = Array.isArray(config.devServer?.proxy) ? config.devServer.proxy : [];
    const terminalIndex = proxyRules.findIndex((rule: { context?: string[] }) =>
      Array.isArray(rule.context) && rule.context.includes(path));
    const apiIndex = proxyRules.findIndex((rule: { context?: string[] }) =>
      Array.isArray(rule.context) && rule.context.includes('/api'));

    expect(terminalIndex).toBeGreaterThanOrEqual(0);
    expect(terminalIndex).toBeLessThan(apiIndex);
    const terminalRule = proxyRules[terminalIndex];
    expect(terminalRule.ws).toBe(true);
    expect(terminalRule.target).toBe('http://backend.example.com');

    const proxyReq = { setHeader: jest.fn() };
    terminalRule.onProxyReqWs(proxyReq, { headers: { origin: 'http://localhost:11948', host: 'localhost:11948' } });
    expect(proxyReq.setHeader).toHaveBeenCalledWith('Origin', 'http://backend.example.com');
    proxyReq.setHeader.mockClear();
    terminalRule.onProxyReqWs(proxyReq, { headers: { origin: 'https://untrusted.example', host: 'localhost:11948' } });
    expect(proxyReq.setHeader).not.toHaveBeenCalled();
  });

  it('enables websocket proxying for query websocket endpoint', () => {
    process.env = {
      ...originalEnv,
      BASE_URL: 'http://backend.example.com',
    };

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const configFactory = require('../webpack.config.js');
    const config = configFactory({}, { mode: 'development' });
    const proxyRules = Array.isArray(config.devServer?.proxy) ? config.devServer.proxy : [];
    const queryWsRule = proxyRules.find((rule: { context?: string[] }) =>
      Array.isArray(rule.context) && rule.context.includes('/ws'));

    expect(queryWsRule).toBeTruthy();
    expect(queryWsRule.target).toBe('http://backend.example.com');
    expect(queryWsRule.ws).toBe(true);
  });

  it('redacts proxy queries and groups connection refusals until recovery or the next interval', () => {
    const { apiRule, config } = loadApiProxyRule();
    const ws = config.devServer.proxy.find((rule: { context: string[] }) => rule.context.includes('/ws'));
    const error = jest.fn();
    const logger = apiRule.logProvider({ error });
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000);
    const failure = '[HPM] Error occurred while proxying request localhost/ws?token=secret&deviceId=test to undefined';
    expect(config.devServer.proxy.every((rule: typeof apiRule) =>
      rule.logProvider === apiRule.logProvider && rule.logLevel === 'warn')).toBe(true);

    logger.error(`${failure} [ECONNREFUSED]`);
    logger.error(`${failure} [ECONNREFUSED]`);
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('http://backend.example.com [ECONNREFUSED]'));
    logger.error(`${failure} [ETIMEDOUT]`);
    expect(error).toHaveBeenLastCalledWith(expect.stringContaining('localhost/ws to http://backend.example.com [ETIMEDOUT]'));
    now.mockReturnValue(11_000);
    logger.error(`${failure} [ECONNREFUSED]`);
    expect(error).toHaveBeenCalledTimes(3);
    ws.onOpen();
    logger.error(`${failure} [ECONNREFUSED]`);
    expect(error).toHaveBeenCalledTimes(4);
    expect(JSON.stringify(error.mock.calls)).not.toMatch(/secret|deviceId|undefined/);
  });

  it('rewrites only same-origin media upgrades for the shared Platform', () => {
    const { config } = loadApiProxyRule();
    const voiceRule = config.devServer.proxy.find((rule: { context: string[] }) => rule.context.includes('/api/voice/ws'));
    const proxyReq = { setHeader: jest.fn() };
    voiceRule.onProxyReqWs(proxyReq, { headers: { origin: 'http://localhost:11948', host: 'localhost:11948' } });
    expect(proxyReq.setHeader).toHaveBeenCalledWith('Origin', 'http://backend.example.com');
    proxyReq.setHeader.mockClear();
    voiceRule.onProxyReqWs(proxyReq, { headers: { origin: 'https://untrusted.example', host: 'localhost:11948' } });
    expect(proxyReq.setHeader).not.toHaveBeenCalled();
  });

  it('moves webpack hmr websocket off /ws', () => {
    process.env = {
      ...originalEnv,
      BASE_URL: 'http://backend.example.com',
    };

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const configFactory = require('../webpack.config.js');
    const config = configFactory({}, { mode: 'development' });

    expect(config.devServer?.client?.webSocketURL?.pathname).toBe('/__webpack_hmr');
    expect(config.devServer?.webSocketServer?.options?.path).toBe('/__webpack_hmr');
  });

  it('allows dotted SPA routes in dev-server history fallback', () => {
    process.env = {
      ...originalEnv,
      BASE_URL: 'http://backend.example.com',
    };

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const configFactory = require('../webpack.config.js');
    const config = configFactory({}, { mode: 'development' });

    expect(config.devServer?.historyApiFallback?.disableDotRule).toBe(true);
    expect(config.devServer?.historyApiFallback?.rewrites).toBeUndefined();
  });

  it('does not proxy public share pages or APIs', () => {
    process.env = {
      ...originalEnv,
      BASE_URL: 'http://backend.example.com',
    };

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const configFactory = require('../webpack.config.js');
    const config = configFactory({}, { mode: 'development' });
    const proxyRules = Array.isArray(config.devServer?.proxy) ? config.devServer.proxy : [];
    expect(proxyRules.some((rule: { context?: string[] }) =>
      Array.isArray(rule.context) && rule.context.some((path) => path.includes('public/share'))
    )).toBe(false);
  });

  function loadRuntimeConfig() {
    const config = require('../webpack.config.js')({}, { mode: 'development' });
    let runtimeConfigHandler: ((_req: unknown, res: {
      setHeader(name: string, value: string): void;
      end(body: string): void;
    }) => void) | undefined;
    const middlewares: Array<{ name: string; middleware: unknown }> = [];
    config.devServer?.setupMiddlewares?.(middlewares, {
      app: {
        get(path: string, handler: typeof runtimeConfigHandler) {
          if (path === '/runtime-config.js') runtimeConfigHandler = handler;
        },
      },
    });
    expect(middlewares[0]).toEqual({ name: 'standalone-file-actions', middleware: expect.any(Function) });
    function readConfig() {
      let body = '';
      runtimeConfigHandler?.({}, {
        setHeader() {},
        end(value) { body = value; },
      });
      const sandbox: Record<string, unknown> = {};
      vm.runInNewContext(body, sandbox);
      return sandbox.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ as Record<string, string>;
    }
    return { readConfig, devServer: config.devServer };
  }

  it('keeps host session identity and retired flags out of both environment allowlists', () => {
    process.env = {
      ...originalEnv,
      BASE_URL: 'http://backend.example.com',
      DESKTOP_BROWSER_SESSION: 'true',
      MEMORY_ENABLED: 'true',
    };
    const { readConfig } = loadRuntimeConfig();
    const keys = Object.keys(readConfig()).sort();
    const manifest = require('../scripts/release-assets/program/manifest.template.json');
    expect(keys).toEqual([...manifest.desktop.hosting.runtimeConfig.envKeys].sort());
    expect(keys).toEqual(expect.arrayContaining(['BACKEND_MODE', 'PRODUCT_NAME', 'DICTATION_ENABLED']));
    for (const key of ['DESKTOP_BROWSER_SESSION', 'MEMORY_ENABLED', 'PRODUCT_DOWNLOAD_PAGE_URL', 'BASE_URL']) {
      expect(keys).not.toContain(key);
    }
  });

  it('prefers explicit values, including blanks, while reloading file defaults on each request', () => {
    expect(require('../package.json').scripts['start:web']).not.toMatch(/\bdotenv\b/);
    process.env = {
      ...originalEnv,
      PORT: '12000',
      DEBUG_PANEL_ENABLED: 'false',
      BRAND_ID: '',
    };
    delete process.env.BASE_URL;
    delete process.env.PRODUCT_NAME;
    delete process.env.DEV_SERVER_ALLOWED_HOSTS;
    const envFile = path.resolve(__dirname, '../.env');
    let contents = [
      'PORT=12001', 'BASE_URL=http://from-file.example', 'DEV_SERVER_ALLOWED_HOSTS=local.test, other.test',
      'PRODUCT_NAME="First title"', 'DEBUG_PANEL_ENABLED=true', 'BRAND_ID=file',
    ].join('\n');
    const read = fs.readFileSync;
    jest.spyOn(fs, 'readFileSync').mockImplementation((file, options) =>
      file === envFile ? contents : read(file, options));

    const { readConfig, devServer } = loadRuntimeConfig();
    expect(devServer.port).toBe(12000);
    expect(devServer.allowedHosts).toEqual(['local.test', 'other.test']);
    expect(devServer.proxy.every((rule: { target: string }) => rule.target === 'http://from-file.example')).toBe(true);
    expect(readConfig()).toMatchObject({ PRODUCT_NAME: 'First title', DEBUG_PANEL_ENABLED: 'false', BRAND_ID: '' });
    contents = 'PRODUCT_NAME=Second title\nBRAND_ID=changed';
    expect(readConfig()).toMatchObject({ PRODUCT_NAME: 'Second title', DEBUG_PANEL_ENABLED: 'false', BRAND_ID: '' });
    contents = '';
    expect(readConfig().PRODUCT_NAME).toBe('');
    expect(process.env.PRODUCT_NAME).toBeUndefined();
    expect(process.env.BASE_URL).toBeUndefined();
  });

  it('sets the browser title before React and leaves Desktop titles to each surface', () => {
    const { config } = loadApiProxyRule();
    const plugin = config.plugins.find((item: { constructor: { name: string } }) =>
      item.constructor.name === 'HtmlWebpackPlugin');
    const { appearanceBootstrap } = plugin.userOptions.templateParameters();
    function initialTitle(runtime?: Record<string, unknown>) {
      const document = { title: '', documentElement: { dataset: {} } };
      vm.runInNewContext(appearanceBootstrap, { document, URLSearchParams, __AGENT_WEBCLIENT_RUNTIME_CONFIG__: runtime });
      return document.title;
    }
    expect(initialTitle()).toBe('AGENT Webclient');
    expect(initialTitle({ PRODUCT_NAME: '  Example <Team>  ' })).toBe('Example <Team>');
    expect(initialTitle({ DESKTOP_APP: 'true', PRODUCT_NAME: 'Example Team' })).toBe('');
  });

  it('derives webpack mode from argv mode without NODE_ENV', () => {
    process.env = {
      ...originalEnv,
      NODE_ENV: undefined,
      BASE_URL: 'http://backend.example.com',
    };

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const configFactory = require('../webpack.config.js');

    expect(configFactory({}, { mode: 'development' }).mode).toBe('development');
    expect(configFactory({}, { mode: 'production' }).mode).toBe('production');
  });

  it('serves the chart demo only in development and ships the chart runtime in production', () => {
    process.env = { ...originalEnv, BASE_URL: 'http://backend.example.com' };
    const configFactory = require('../webpack.config.js');
    const assets = (mode: string) => configFactory({}, { mode }).plugins
      .map((plugin: { to?: string }) => plugin.to);

    expect(assets('development')).toContain('assets/visualization/example.html');
    const production = assets('production');
    expect(production).not.toContain('assets/visualization/example.html');
    expect(production).toEqual(expect.arrayContaining([
      'assets/visualization/echarts.min.js',
      'assets/visualization/mermaid.min.js',
      'assets/visualization/preview.css',
    ]));
  });

  it('does not rewrite query errors into SSE success responses', () => {
    const { apiRule } = loadApiProxyRule();
    const req = {
      headers: { accept: 'text/event-stream' },
      url: '/api/query',
    };
    const res = {
      setHeader: jest.fn(),
      writeHead: jest.fn(),
    };
    const proxyRes = {
      statusCode: 400,
      headers: {
        'content-type': 'application/json',
      },
    };

    apiRule.onProxyRes(proxyRes, req, res);

    expect(res.writeHead).not.toHaveBeenCalled();
    expect(res.setHeader).not.toHaveBeenCalledWith('Content-Type', 'text/event-stream');
    expect(res.setHeader).not.toHaveBeenCalledWith('Connection', 'keep-alive');
    expect(res.setHeader).not.toHaveBeenCalledWith('Cache-Control', 'no-cache, no-transform');
    expect(res.setHeader).not.toHaveBeenCalledWith('X-Accel-Buffering', 'no');
  });

  it('keeps SSE buffering headers for successful event streams without rewriting status', () => {
    const { apiRule } = loadApiProxyRule();
    const req = {
      headers: { accept: 'text/event-stream' },
      url: '/api/query',
    };
    const res = {
      setHeader: jest.fn(),
      writeHead: jest.fn(),
    };
    const proxyRes = {
      statusCode: 200,
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
      },
    };

    apiRule.onProxyRes(proxyRes, req, res);

    expect(res.writeHead).not.toHaveBeenCalled();
    expect(res.setHeader).toHaveBeenCalledWith('Connection', 'keep-alive');
    expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-cache, no-transform');
    expect(res.setHeader).toHaveBeenCalledWith('X-Accel-Buffering', 'no');
  });

  it('disables dev-server compression so SSE is not gzipped locally', () => {
    const { config } = loadApiProxyRule();

    expect(config.devServer?.compress).toBe(false);
  });

  it('removes accept-encoding when proxying query SSE requests', () => {
    const { apiRule } = loadApiProxyRule();
    const proxyReq = {
      removeHeader: jest.fn(),
      setHeader: jest.fn(),
    };
    const req = {
      url: '/api/query',
    };

    apiRule.onProxyReq(proxyReq, req);

    expect(proxyReq.removeHeader).toHaveBeenCalledWith('accept-encoding');
    expect(proxyReq.setHeader).toHaveBeenCalledWith('Accept-Encoding', '');
  });

  it('leaves non-SSE api requests unchanged', () => {
    const { apiRule } = loadApiProxyRule();
    const proxyReq = {
      removeHeader: jest.fn(),
      setHeader: jest.fn(),
    };
    const req = {
      url: '/api/chats',
    };

    apiRule.onProxyReq(proxyReq, req);

    expect(proxyReq.removeHeader).not.toHaveBeenCalled();
    expect(proxyReq.setHeader).not.toHaveBeenCalled();
  });
});

describe('html template asset paths', () => {
  it('does not load font assets from the html template or global css', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fs = require('fs');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const path = require('path');
    const template = fs.readFileSync(path.resolve(__dirname, '../public/index.html'), 'utf8');
    const globalsCss = fs.readFileSync(path.resolve(__dirname, 'shared/styles/globals.css'), 'utf8');

    expect(globalsCss).not.toContain('assets/fonts');
    expect(template).not.toContain('assets/fonts/fonts.css');
    expect(template).not.toContain('fonts.googleapis.com');
  });

  it('emits only the main application entry', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const configFactory = require('../webpack.config.js');
    const config = configFactory({}, { mode: 'production' });
    const htmlPlugins = config.plugins?.filter(
      (plugin: { constructor?: { name?: string } }) =>
        plugin.constructor?.name === 'HtmlWebpackPlugin',
    );

    expect(config.entry).toBe('./src/app/index.tsx');
    expect(htmlPlugins).toHaveLength(1);
    expect(config.output?.clean?.keep).toEqual(/^release\//);
  });
});

describe('production build performance contract', () => {
  const originalEnv = process.env;

  afterEach(() => {
    process.env = originalEnv;
    jest.resetModules();
  });

  it('stores reusable compilation artifacts in the requested persistent cache directory', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const path = require('path');
    const cacheDirectory = path.resolve(__dirname, '../.tmp/webpack-cache-contract');
    process.env = {
      ...originalEnv,
      AGENT_WEBCLIENT_WEBPACK_CACHE_DIR: cacheDirectory,
    };

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const configFactory = require('../webpack.config.js');
    const config = configFactory({}, { mode: 'production' });

    expect(config.cache).toMatchObject({
      type: 'filesystem',
      cacheDirectory,
    });
    expect(config.cache?.buildDependencies?.config).toContain(
      path.resolve(__dirname, '../webpack.config.js'),
    );
  });

  it('transpiles and minifies the production bundle through esbuild', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const configFactory = require('../webpack.config.js');
    const config = configFactory({}, { mode: 'production' });
    const tsRule = config.module?.rules?.find(
      (rule: { test?: RegExp }) => String(rule.test) === String(/\.tsx?$/),
    );
    const minimizers = config.optimization?.minimizer || [];

    expect(tsRule?.use).toMatchObject({
      loader: 'esbuild-loader',
      options: { target: 'es2020' },
    });
    expect(minimizers).toEqual([
      expect.objectContaining({ constructor: expect.objectContaining({ name: 'EsbuildPlugin' }) }),
    ]);
  });

  it('keeps semantic TypeScript validation in the official production build', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const packageManifest = require('../package.json');

    expect(packageManifest.scripts.typecheck).toBe('tsc --noEmit --pretty false');
    expect(packageManifest.scripts.build).toBe(
      'npm run check:boundaries && npm run check:desktop-contract && npm run typecheck && npm run build:web',
    );
  });
});
