import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const webpack = require("webpack");
const postcss = require("postcss");
const MiniCssExtractPlugin = require("mini-css-extract-plugin");
const { EsbuildPlugin } = require("esbuild-loader");
const { target, resolve, module: { rules } } = require("../webpack.export.config.js");

const root = fileURLToPath(new URL("..", import.meta.url));
const output = path.join(root, "build/qfc-ai-chat");
const javascript = "qfc-ai-chat.js";
const stylesheet = "qfc-ai-chat.css";
const MAX_OUTPUT_BYTES = 3_000_000;

class ChatOutputPlugin {
  apply(compiler) {
    const { sources, Compilation } = compiler.webpack;
    compiler.hooks.thisCompilation.tap("ChatOutput", (compilation) => {
      compilation.hooks.processAssets.tap({
        name: "ChatOutput",
        stage: Compilation.PROCESS_ASSETS_STAGE_OPTIMIZE,
      }, () => {
        const css = compilation.getAsset(stylesheet);
        if (!css) throw new Error(`Missing ${stylesheet}`);
        const sheet = postcss.parse(css.source.source().toString());
        sheet.walkRules((rule) => {
          // The shadow tree has its own theme root and no application body or #root.
          const selectors = rule.selectors.filter((selector) => !/^(?:body|#root)(?![\w-])/u.test(selector));
          if (!selectors.length) {
            rule.remove();
            return;
          }
          rule.selectors = selectors.map((selector) => selector
            .replace(/(^|[\s(,])html(?=[\s>+~.[#:),]|$)/gu, "$1.qfc-chat-theme")
            .replace(/(^|[\s(,]):root(?![\w-])/gu, "$1.qfc-chat-theme"));
        });
        sheet.walkAtRules("font-face", (font) => {
          // The component's ES-module browsers support WOFF2. Keep one copy of each KaTeX font.
          if (!font.nodes.some((node) => node.prop === "font-family" && /^KaTeX_/u.test(node.value))) return;
          font.walkDecls("src", (declaration) => {
            const woff2 = declaration.value.split(/,(?=\s*url\()/u).find((source) => /format\(["']?woff2["']?\)/u.test(source));
            if (woff2) declaration.value = woff2.trim();
          });
        });
        compilation.updateAsset(stylesheet, new sources.RawSource(sheet.toString()));
      });
      compilation.hooks.processAssets.tap({
        name: "ChatOutput",
        stage: Compilation.PROCESS_ASSETS_STAGE_REPORT,
      }, () => {
        const assets = compilation.getAssets();
        const files = assets.map(({ name }) => name).sort();
        if (files.join() !== [stylesheet, javascript].join()) {
          throw new Error(`Expected only ${stylesheet} and ${javascript}, found: ${files.join(", ")}`);
        }
        const totalBytes = assets.reduce((bytes, { source }) => bytes + source.size(), 0);
        if (totalBytes > MAX_OUTPUT_BYTES) {
          throw new Error(`Chat assets total ${totalBytes} bytes, over the ${MAX_OUTPUT_BYTES}-byte limit.`);
        }
        const visit = (module) => {
          const file = module.resource ? path.relative(root, module.resource.split("?")[0]).split(path.sep).join("/") : "";
          if (/^src\/(?:features\/transport\/|shared\/data\/(?!(?:runOwner|errors\/platformError)\.ts$)|app\/)/u.test(file)) {
            throw new Error(`Chat component imports application code: ${file}`);
          }
          if (module.modules) for (const nested of module.modules) visit(nested);
        };
        for (const chunk of compilation.chunks) {
          for (const module of compilation.chunkGraph.getChunkModulesIterable(chunk)) visit(module);
        }
      });
    });
  }
}

const compiler = webpack({
  context: root,
  mode: "production",
  target,
  entry: "./src/chat-element/index.tsx",
  output: { path: output, filename: javascript, library: { type: "module" }, module: true, clean: true },
  experiments: { outputModule: true },
  resolve,
  externals: { echarts: "window echarts", mermaid: "window mermaid" },
  module: {
    parser: { javascript: { dynamicImportMode: "eager" } },
    rules: [
      ...rules.filter(({ type }) => type !== "asset/resource"),
      // Keep the public JS and CSS siblings, including when hosted at a new URL.
      { test: /chat-element[/\\]index\.tsx$/u, parser: { importMeta: false, url: false } },
      { test: /\.svg$/u, resourceQuery: /source/u, type: "asset/source" },
      { test: /\.(?:woff2?|ttf|otf)$/u, type: "asset/inline" },
    ],
  },
  plugins: [
    new MiniCssExtractPlugin({ filename: stylesheet }),
    new webpack.DefinePlugin({ __QFC_AI_CHAT_HOST_DIAGRAMS__: true }),
    new webpack.NormalModuleReplacementPlugin(/^\.\/sprite$/u, (resource) => {
      if (resource.context === path.join(root, "src/shared/icons/material")) {
        resource.request = path.join(root, "src/chat-element/materialIconHref.ts");
      }
    }),
    new ChatOutputPlugin(),
  ],
  devtool: false,
  performance: false,
  optimization: {
    minimizer: [new EsbuildPlugin({ target: "es2020", format: "esm", legalComments: "inline", css: true })],
    runtimeChunk: false,
    splitChunks: false,
  },
});

compiler.run((error, stats) => {
  compiler.close((closeError) => {
    const failure = error || closeError;
    if (failure) console.error(failure);
    if (stats) console.log(stats.toString({ preset: "errors-warnings", assets: true }));
    if (failure || !stats || stats.hasErrors()) {
      process.exitCode = 1;
    } else {
      console.log(`Built ${path.relative(root, output)}/{${javascript},${stylesheet}}`);
    }
  });
});
