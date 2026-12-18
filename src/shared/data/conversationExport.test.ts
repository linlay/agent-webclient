import { Blob } from "buffer";
import {
  buildConversationHtmlBlob,
  conversationHtmlFilename,
  resolveConversationExportAssetOrigin,
  resolveConversationExportBrandId,
} from "./conversationExport";

describe("resolveConversationExportAssetOrigin", () => {
  afterEach(() => {
    delete globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__;
  });

  it.each([
    ["https://share.example.test", "https://share.example.test"],
    ["http://localhost:18181", "http://localhost:18181"],
    ["http://127.0.0.1:18181", "http://127.0.0.1:18181"],
    ["http://[::1]:18181", "http://[::1]:18181"],
  ])("accepts asset origin %s", (configured, expected) => {
    globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
      CONVERSATION_EXPORT_ASSET_ORIGIN: configured,
    };

    expect(resolveConversationExportAssetOrigin()).toBe(expected);
  });

  it.each([
    "http://share.example.test",
    "https://127.0.0.2:18181",
    "https://demo.localhost:18181",
    "https://0.0.0.0:18181",
    "https://user@share.example.test",
    "https://share.example.test/path",
    "https://share.example.test?token=bad",
    "https://share.example.test#fragment",
  ])("rejects invalid asset origin %s", (configured) => {
    globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
      CONVERSATION_EXPORT_ASSET_ORIGIN: configured,
    };

    expect(() => resolveConversationExportAssetOrigin()).toThrow(
      "conversation_export_asset_origin_invalid",
    );
  });
});

describe("resolveConversationExportBrandId", () => {
  afterEach(() => {
    delete globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__;
  });

  it.each(["example", "demo", "custom-brand"])(
    "accepts brand id %s",
    (brandId) => {
      globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { BRAND_ID: brandId };
      expect(resolveConversationExportBrandId()).toBe(brandId);
    },
  );

  it.each([
    ["unset", {}],
    ["empty", { BRAND_ID: "" }],
    ["only whitespace", { BRAND_ID: " \t\n " }],
  ])("returns an empty brand id when BRAND_ID is %s", (_scenario, config) => {
    globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = config;
    expect(resolveConversationExportBrandId()).toBe("");
  });

  it.each(["UPPER", "bad/id", "javascript", true, { id: "demo" }, ["demo"]].map(brandId => ({ brandId })))(
    "rejects invalid brand id $brandId",
    ({ brandId }) => {
      globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { BRAND_ID: brandId };
      expect(() => resolveConversationExportBrandId()).toThrow(
        "conversation_export_brand_id_invalid",
      );
    },
  );
});

describe("buildConversationHtmlBlob", () => {
  beforeEach(() => {
    global.Blob = Blob as unknown as typeof global.Blob;
  });

  it("assembles snapshot and every asset origin as Blob parts", async () => {
    const parse = jest.spyOn(JSON, "parse");
    const stringify = jest.spyOn(JSON, "stringify");
    const html = buildConversationHtmlBlob({
      template:
        '<meta name="conversation-export-local-brand" content="__CONVERSATION_EXPORT_LOCAL_BRAND_ID__"><link href="__CONVERSATION_EXPORT_ASSET_ORIGIN__/runtime.css"><script type="application/json">__CONVERSATION_EXPORT_SNAPSHOT_JSON_V1__</script><script src="__CONVERSATION_EXPORT_ASSET_ORIGIN__/runtime.js"></script>',
      snapshot: new Blob([`{"version":1}`], { type: "application/json" }),
      assetOrigin: "http://127.0.0.1:11961",
      brandId: "demo",
    });

    await expect(html.text()).resolves.toBe(
      '<meta name="conversation-export-local-brand" content="demo"><link href="http://127.0.0.1:11961/runtime.css"><script type="application/json">{"version":1}</script><script src="http://127.0.0.1:11961/runtime.js"></script>',
    );
    expect(parse).not.toHaveBeenCalled();
    expect(stringify).not.toHaveBeenCalled();
    parse.mockRestore();
    stringify.mockRestore();
  });

  it("validates the icon brand ID even when assembling a template directly", () => {
    const input = {
      template: "__CONVERSATION_EXPORT_SNAPSHOT_JSON_V1____CONVERSATION_EXPORT_ASSET_ORIGIN____CONVERSATION_EXPORT_LOCAL_BRAND_ID__",
      snapshot: new Blob(["{}"]), assetOrigin: "https://share.example.test",
    };
    expect(() => buildConversationHtmlBlob({ ...input, brandId: 'bad" value="' }))
      .toThrow("conversation_export_brand_id_invalid");
  });

  it("rejects missing or duplicate snapshot markers", () => {
    for (const template of [
      "__CONVERSATION_EXPORT_ASSET_ORIGIN____CONVERSATION_EXPORT_LOCAL_BRAND_ID__",
      "__CONVERSATION_EXPORT_SNAPSHOT_JSON_V1____CONVERSATION_EXPORT_SNAPSHOT_JSON_V1____CONVERSATION_EXPORT_ASSET_ORIGIN____CONVERSATION_EXPORT_LOCAL_BRAND_ID__",
    ]) {
      expect(() =>
        buildConversationHtmlBlob({
          template,
          snapshot: new Blob(["{}"]),
          assetOrigin: "http://127.0.0.1:11961",
          brandId: "example",
        }),
      ).toThrow("conversation_export_template_invalid");
    }
  });

  it("derives an HTML filename from the snapshot filename", () => {
    expect(conversationHtmlFilename("对话.snapshot.json", "chat_1")).toBe(
      "对话.html",
    );
    expect(conversationHtmlFilename("", "chat_1")).toBe("chat_1.html");
  });

  it("assembles HTML above the former 20 MiB limit", () => {
    const snapshot = new Blob(["x".repeat(20 * 1024 * 1024 + 1)]);
    const html = buildConversationHtmlBlob({
      template: "__CONVERSATION_EXPORT_SNAPSHOT_JSON_V1____CONVERSATION_EXPORT_ASSET_ORIGIN____CONVERSATION_EXPORT_LOCAL_BRAND_ID__",
      snapshot, assetOrigin: "https://share.example.test", brandId: "example",
    });
    expect(html.size).toBeGreaterThan(snapshot.size);
  });
});
