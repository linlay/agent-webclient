const fs = require('fs');
const path = require('path');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const MonacoWebpackPlugin = require('monaco-editor-webpack-plugin');
const { EsbuildPlugin } = require('esbuild-loader');
const ts = require('typescript');

const runtimeConfigEnvKeys = [
  'BACKEND_MODE',
  'DESKTOP_APP',
  'DEBUG_PANEL_ENABLED',
  'DEBUG_RUN_OBSERVATION_ENABLED',
  'DELTA_LOGS_ENABLED',
  'SETTINGS_MENU_ENABLED',
  'QUICK_ACTIONS_ENABLED',
  'CONVERSATION_EXPORT_ASSET_ORIGIN',
  'BRAND_ID',
  'PRODUCT_NAME',
  'VOICE_ENABLED',
  'DICTATION_ENABLED',
  'CHAT_WATERMARK_ENABLED',
];

function readDevelopmentEnv() {
  // Keep file defaults out of process.env so runtime requests can see later edits.
  const env = { ...process.env };
  const { error } = require('dotenv').configDotenv({
    path: path.resolve(__dirname, '.env'),
    processEnv: env,
  });
  if (error && error.code !== 'ENOENT') throw error;
  return env;
}

function resolveRuntimeConfig() {
  const env = readDevelopmentEnv();
  const config = runtimeConfigEnvKeys.reduce((config, key) => {
    config[key] = String(env[key] == null ? '' : env[key]).trim();
    return config;
  }, {});
  return config;
}

function createRuntimeConfigScript() {
  return `globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = ${JSON.stringify(resolveRuntimeConfig())};\n`;
}

function inlineBootModule(file) {
  const source = fs.readFileSync(path.resolve(__dirname, file), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  });
  return `(() => { const exports = {}; ${outputText} return exports; })()`;
}

class PublicAssetPlugin {
  constructor({ from, to, minimized = false }) {
    this.from = from;
    this.to = to;
    this.minimized = minimized;
  }

  apply(compiler) {
    compiler.hooks.thisCompilation.tap('PublicAssetPlugin', (compilation) => {
      compilation.hooks.processAssets.tap(
        {
          name: 'PublicAssetPlugin',
          stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL,
        },
        () => {
          const sourcePath = path.resolve(compiler.context, this.from);
          compilation.fileDependencies.add(sourcePath);
          const content = fs.readFileSync(sourcePath);
          compilation.emitAsset(this.to, new compiler.webpack.sources.RawSource(content), {
            minimized: this.minimized,
          });
        },
      );
    });
  }
}

function isSseQueryRequest(req) {
  const url = String(req?.url || '');
  return url === '/api/query' || url.startsWith('/api/query?');
}

function rewriteSameOrigin(proxyReq, req, target) {
  const origin = req.headers.origin;
  if (origin === `http://${req.headers.host}` || origin === `https://${req.headers.host}`) {
    proxyReq.setHeader('Origin', new URL(target).origin);
  }
}

function createSameOriginWsProxyRule(contextPath, apiTarget) {
  return {
    context: [contextPath],
    target: apiTarget,
    changeOrigin: true,
    ws: true,
    onProxyReqWs(proxyReq, req) {
      // Check the incoming browser origin before rewriting it for the upstream.
      rewriteSameOrigin(proxyReq, req, apiTarget);
    },
  };
}

function createProxyLogging(apiTarget) {
  // HPM 2 shares one logger across rules and omits the target on WS errors.
  let nextRefusalLog = 0;
  return {
    logLevel: 'warn',
    logProvider(logger) {
      const origin = new URL(apiTarget).origin;
      return {
        ...logger,
        error(message) {
          // Only sanitize the log. The upstream still needs the original query.
          const safe = message.replace(/\?\S*/g, '')
            .replace(/ to (?:undefined|https?:\/\/\S+) \[/, ` to ${origin} [`);
          if (safe.includes(' [ECONNREFUSED]')) {
            const now = Date.now();
            if (now < nextRefusalLog) return;
            nextRefusalLog = now + 10_000;
            logger.error(`[HPM] ${origin} [ECONNREFUSED] Check that the backend is listening at BASE_URL. Repeats suppressed for 10s.`);
            return;
          }
          logger.error(safe);
        },
      };
    },
    onOpen() {
      nextRefusalLog = 0;
    },
  };
}

module.exports = (env, argv) => {
  const isProd = argv.mode === 'production';
  const webpackCacheDirectory = String(process.env.AGENT_WEBCLIENT_WEBPACK_CACHE_DIR || '').trim();
  const startup = isProd ? process.env : readDevelopmentEnv();
  const port = Number(startup.PORT || 11948);
  const apiTarget = String(startup.BASE_URL || '').trim();
  const allowedHostsEnv = String(startup.DEV_SERVER_ALLOWED_HOSTS || 'all').trim();
  const allowedHosts = allowedHostsEnv === 'all'
    ? 'all'
    : allowedHostsEnv.split(',').map((host) => host.trim()).filter(Boolean);

  if (!isProd && !apiTarget) {
    throw new Error('BASE_URL is required for development. Copy .env.example to .env and set BASE_URL.');
  }
  const proxyLogging = createProxyLogging(apiTarget);
  return {
    entry: './src/app/index.tsx',
    mode: isProd ? 'production' : 'development',
    cache: isProd
      ? {
        type: 'filesystem',
        cacheDirectory: webpackCacheDirectory
          ? path.resolve(webpackCacheDirectory)
          : path.resolve(__dirname, 'node_modules/.cache/webpack'),
        buildDependencies: {
          config: [__filename],
        },
      }
      : { type: 'memory' },
    output: {
      path: path.resolve(__dirname, 'dist'),
      filename: isProd ? 'js/[name].[contenthash:8].js' : 'js/[name].js',
      chunkFilename: isProd ? 'js/[name].[contenthash:8].chunk.js' : 'js/[name].chunk.js',
      publicPath: '/',
      clean: {
        keep: /^release\//,
      },
    },
    resolve: {
      extensions: ['.ts', '.tsx', '.js', '.jsx', '.json'],
      alias: {
        '@': path.resolve(__dirname, 'src'),
      },
    },
    module: {
      rules: [
        {
          // The Node-only createRequire calls in PDF.js would otherwise embed
          // the build machine's file URL. Leave the viewer's worker URL intact.
          test: /[\\/]pdfjs-dist[\\/]legacy[\\/]build[\\/]pdf\.mjs$/,
          use: {
            loader: 'esbuild-loader',
            options: {
              loader: 'js',
              target: 'es2020',
              define: { 'import.meta.url': JSON.stringify('file:///pdfjs-dist/legacy/build/pdf.mjs') },
            },
          },
        },
        {
          test: /\.tsx?$/,
          use: {
            loader: 'esbuild-loader',
            options: {
              target: 'es2020',
            },
          },
          exclude: /node_modules/,
        },
        {
          test: /\.css$/,
          include: /\.module\.css$/,
          use: [
            isProd ? MiniCssExtractPlugin.loader : 'style-loader',
            {
              loader: 'css-loader',
              options: {
                modules: {
                  auto: true,
                  namedExport: false,
                  exportLocalsConvention: 'as-is',
                  localIdentName: isProd ? '[hash:base64:8]' : '[name]__[local]--[hash:base64:5]',
                },
              },
            },
            'postcss-loader',
          ],
        },
        {
          test: /\.css$/,
          exclude: /\.module\.css$/,
          use: [
            isProd ? MiniCssExtractPlugin.loader : 'style-loader',
            'css-loader',
            'postcss-loader',
          ],
        },
        {
          test: /\.(png|jpe?g|gif|svg)$/i,
          type: 'asset/resource',
        },
        {
          test: /\.(woff2?|eot|ttf|otf)$/i,
          type: 'asset/resource',
          generator: {
            filename: isProd
              ? 'fonts/[name].[contenthash:8][ext][query]'
              : 'fonts/[name][ext][query]',
          },
        },
      ],
    },
    plugins: [
      ...require('./scripts/webpack-diagnostics.cjs')(__dirname, isProd),
      new MonacoWebpackPlugin({
        languages: [
          'markdown', 'json', 'yaml', 'javascript', 'typescript',
          'python', 'shell', 'html', 'css', 'xml', 'sql', 'ini',
        ],
      }),
      new PublicAssetPlugin({ from: "public/agent-creation.json", to: "agent-creation.json" }),
      ...[
        { from: 'node_modules/echarts/dist/echarts.min.js', name: 'echarts.min.js', minimized: true },
        { from: 'node_modules/mermaid/dist/mermaid.min.js', name: 'mermaid.min.js', minimized: true },
        { from: 'node_modules/echarts/LICENSE', name: 'echarts.LICENSE.txt' },
        { from: 'node_modules/echarts/NOTICE', name: 'echarts.NOTICE.txt' },
        { from: 'node_modules/mermaid/LICENSE', name: 'mermaid.LICENSE.txt' },
        { from: 'public/visualization/preview.css', name: 'preview.css' },
        ...(isProd ? [] : [{ from: 'public/visualization/example.html', name: 'example.html' }]),
      ].map(({ from, name, minimized }) => new PublicAssetPlugin({
        from,
        to: `assets/visualization/${name}`,
        minimized,
      })),
      new HtmlWebpackPlugin({
        template: './public/index.html',
        templateParameters: () => ({
          // Desktop delegates titles to each surface. A bootstrap title would overwrite terminal tabs.
          appearanceBootstrap: `(() => {
            const { desktop } = ${inlineBootModule('src/shared/styles/appearance/bootstrap.ts')}.applyBootAppearance();
            if (!desktop) document.title = ${inlineBootModule('src/shared/config/runtimeConfig.ts')}.readProductBrand().title;
          })();`,
          appearanceTokens: fs.readFileSync(path.resolve(__dirname, 'src/shared/styles/appearance/tokens.css'), 'utf8'),
        }),
      }),
      ...(isProd
        ? [
          new MiniCssExtractPlugin({
            filename: 'css/[name].[contenthash:8].css',
          }),
        ]
        : []),
    ],
    devServer: {
      host: '0.0.0.0',
      port,
      allowedHosts,
      compress: false,
      hot: true,
      client: {
        overlay: {
          runtimeErrors: (error) => {
            // Resize delivery can span frames while the chat layout settles.
            // Keep the browser notification in the console without blocking chat.
            const message = error && error.message;
            return message !== 'ResizeObserver loop completed with undelivered notifications.'
              && message !== 'ResizeObserver loop limit exceeded';
          },
        },
        webSocketURL: {
          pathname: '/__webpack_hmr',
        },
      },
      historyApiFallback: {
        disableDotRule: true,
      },
      webSocketServer: {
        type: 'ws',
        options: {
          path: '/__webpack_hmr',
        },
      },
      proxy: [
        {
          context: ['/auth'],
          target: apiTarget,
          changeOrigin: true,
          ws: false,
        },
        {
          context: ['/ws'],
          target: apiTarget,
          changeOrigin: true,
          ws: true,
        },
        createSameOriginWsProxyRule('/api/dictation/ws', apiTarget),
        createSameOriginWsProxyRule('/api/voice/ws', apiTarget),
        createSameOriginWsProxyRule('/api/voice/read-aloud/ws', apiTarget),
        createSameOriginWsProxyRule('/api/terminal/ws', apiTarget),
        {
          context: ['/api'],
          target: apiTarget,
          changeOrigin: true,
          ws: false,
          onProxyReq: function (proxyReq, req) {
            if (!isSseQueryRequest(req)) {
              return;
            }
            proxyReq.removeHeader('accept-encoding');
            proxyReq.setHeader('Accept-Encoding', '');
          },
          onProxyRes: function (proxyRes, req, res) {
            const header = proxyRes.headers['content-disposition'];
            header && res.setHeader('Content-Disposition', header);
            const statusCode = typeof proxyRes.statusCode === 'number' ? proxyRes.statusCode : 200;
            const contentType = String(proxyRes.headers['content-type'] || '').toLowerCase();
            const isSuccessfulSseResponse = statusCode >= 200
              && statusCode < 300
              && contentType.startsWith('text/event-stream');
            if (isSuccessfulSseResponse) {
              res.setHeader('Connection', 'keep-alive');
              res.setHeader('Cache-Control', 'no-cache, no-transform');
              res.setHeader('X-Accel-Buffering', 'no');
            }
          }
        },
      ].map(rule => ({ ...rule, ...proxyLogging })),
      setupMiddlewares: (middlewares, devServer) => {
        const { createStandaloneFileActions } = require('./scripts/standalone-file-actions.cjs');
        middlewares.unshift({
          name: 'standalone-file-actions',
          middleware: createStandaloneFileActions(),
        });
        devServer.app.get('/runtime-config.js', (_req, res) => {
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(createRuntimeConfigScript());
        });
        return middlewares;
      },
    },
    devtool: isProd ? false : 'eval-cheap-module-source-map',
    optimization: {
      minimizer: [
        new EsbuildPlugin({
          target: 'es2020',
          // Preserve external ESM assets (PDF.js worker); IIFE output removes
          // the exports required when PDF.js falls back to a main-thread worker.
          exclude: /\.mjs$/,
        }),
      ],
    },
    performance: {
      hints: isProd ? 'warning' : false,
    },
  };
};
