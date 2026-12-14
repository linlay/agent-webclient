/** @jest-environment jsdom */

import {
  applyConversationExportFavicon,
  readLocalExportBrandId,
  readPublicShareBrand,
  publicShareBrandIcon,
} from "./publicShareBrand";
import defaultIcon from "./brand-icons/assistant-default.svg";

const runtime = `https://assets.example.test/assets/conversation-export/${"a".repeat(64)}/runtime.js`;

function setBrandMeta(content: string): void {
  document.head.innerHTML = `<meta name="conversation-export-public-brand">`;
  document.querySelector("meta")!.setAttribute("content", content);
}

describe("public share brand", () => {
  afterEach(() => { document.head.innerHTML = ""; jest.restoreAllMocks(); });

  it("keeps a local HTML export free of the public app entry", () => {
    setBrandMeta("");
    expect(readPublicShareBrand()).toBeNull();
  });

  it("reads a validated local export brand independently from the public brand", () => {
    document.head.innerHTML = '<meta name="conversation-export-local-brand" content="sample-b">';
    expect(readLocalExportBrandId()).toBe("sample-b");
    expect(readPublicShareBrand()).toBeNull();

    document.querySelector("meta")!.setAttribute("content", "javascript");
    expect(readLocalExportBrandId()).toBeNull();
  });

  it("accepts validated brand metadata", () => {
    setBrandMeta(JSON.stringify({
      id: "sample-a", productName: "Sample A", openScheme: "sample-a",
      downloadPageUrl: "https://example.test/download?source=share#desktop",
    }));
    expect(readPublicShareBrand()).toEqual({
      id: "sample-a", productName: "Sample A", openUrl: "sample-a://open",
      downloadPageUrl: "https://example.test/download?source=share#desktop",
    });
  });

  it.each([
    "http://example.test/download",
    "javascript:alert(1)",
    "/relative/download",
    "https://user:secret@example.test/download",
  ])("keeps the app entry but drops an unsafe download URL: %s", (downloadPageUrl) => {
    setBrandMeta(JSON.stringify({ id: "sample-a", productName: "Sample A", openScheme: "sample-a", downloadPageUrl }));
    expect(readPublicShareBrand()).toEqual({ id: "sample-a", productName: "Sample A", openUrl: "sample-a://open" });
  });

  it("allows an HTTP loopback download page for local development", () => {
    setBrandMeta(JSON.stringify({
      id: "sample-a", productName: "Sample A", openScheme: "sample-a",
      downloadPageUrl: "http://127.0.0.1:18080/download",
    }));
    expect(readPublicShareBrand()?.downloadPageUrl).toBe("http://127.0.0.1:18080/download");
  });

  it("uses the runtime origin for either deployment and keeps the SVG if the PNG fails", () => {
    document.head.innerHTML = `<script id="conversation-export-runtime" src="${runtime}"></script>`;
    const image = new Image();
    jest.spyOn(window, "Image").mockReturnValue(image);
    applyConversationExportFavicon("sample-a");
    const selector = "link[data-conversation-export-brand-favicon]";
    const favicon = document.querySelector<HTMLLinkElement>(selector)!;
    expect(image.src).toBe("https://assets.example.test/assets/conversation-export/brand/sample-a/icon.png");
    image.dispatchEvent(new Event("load"));
    expect(favicon.rel).toBe("icon");
    expect(favicon.type).toBe("image/png");
    expect(favicon.href).toBe(image.src);

    applyConversationExportFavicon("sample-b");
    expect(image.src).toBe("https://assets.example.test/assets/conversation-export/brand/sample-b/icon.png");
    image.dispatchEvent(new Event("error"));
    expect(document.querySelectorAll(selector)).toHaveLength(1);
    const fallback = document.querySelector<HTMLLinkElement>(selector)!;
    expect(fallback.type).toBe("image/svg+xml");
    expect(fallback.getAttribute("href")).toBe(defaultIcon);
    applyConversationExportFavicon(null);
    expect(document.querySelector(selector)).toBeNull();
  });

  it("rejects unsafe IDs and missing or untrusted runtime URLs", () => {
    expect(publicShareBrandIcon("sample-a")).toBe(defaultIcon);
    const script = document.createElement("script");
    script.id = "conversation-export-runtime";
    document.head.append(script);
    script.src = runtime;
    for (const id of ["../other", "file", "UPPER", ""]) {
      expect(publicShareBrandIcon(id)).toBe(defaultIcon);
      applyConversationExportFavicon(id);
      expect(document.querySelector('link[rel="icon"]')).toBeNull();
    }
    for (const src of ["file:///runtime.js", "javascript:alert(1)", runtime.replace("https:", "http:"),
      runtime.replace("assets.example", "user@assets.example"), "https://example.test/other.js"]) {
      script.src = src;
      expect(publicShareBrandIcon("sample-a")).toBe(defaultIcon);
    }
  });

  it.each([
    "not-json",
    JSON.stringify({ id: "sample-a", productName: "Sample A", openScheme: "javascript" + ":alert" }),
    JSON.stringify({ id: "javascript", productName: "Name", openScheme: "javascript" }),
    JSON.stringify({ id: "sample-a", productName: "Name", openScheme: "other" }),
    JSON.stringify({ id: "bad/id", productName: "Name", openScheme: "safe" }),
    JSON.stringify({ id: "safe", productName: "", openScheme: "safe" }),
  ])("rejects malformed or unsafe metadata", (value) => {
    setBrandMeta(value);
    expect(readPublicShareBrand()).toBeNull();
  });
});
