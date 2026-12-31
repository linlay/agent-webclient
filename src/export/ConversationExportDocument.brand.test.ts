/** @jest-environment jsdom */

import React, { act } from "react";
import { createRoot } from "react-dom/client";
import type { ConversationSnapshotV1 } from "./conversationSnapshotV1";
import { ConversationExportDocument } from "./ConversationExportDocument";
import { readPublicShareBrand } from "./publicShareBrand";

Object.assign(globalThis, { TextEncoder: require("util").TextEncoder });
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const { renderToStaticMarkup } = require("react-dom/server") as typeof import("react-dom/server");
let versionMeta: HTMLMetaElement;
beforeEach(() => {
  versionMeta = document.createElement("meta");
  versionMeta.name = "conversation-export-asset-set";
  versionMeta.content = "a".repeat(64);
  document.head.append(versionMeta);
});
afterEach(() => versionMeta.remove());

jest.mock("./conversationSnapshotV1", () => ({ snapshotV1PreviewData: () => ({}) }));
jest.mock("@/features/conversation/components/ConversationPreview", () => {
  const ReactRuntime = require("react") as typeof React;
  return { ConversationPreview: ({ renderRunHeader, renderMarkdown }: {
    renderRunHeader: (run: { runId: string }) => React.ReactNode;
    renderMarkdown: (props: { content: string; chatId: string }) => React.ReactNode;
  }) =>
    ReactRuntime.createElement("section", null,
      renderRunHeader({ runId: "run-one" }), renderRunHeader({ runId: "run-two" }),
      renderMarkdown({ chatId: "", content: "[HTML](artifacts/run-1/page.html) [PDF](artifacts/run-1/report.pdf) [OLD](/api/resource?file=chat/artifacts/run-1/page.html) [NEW](<@chat/artifacts/run-1/报告 (1).pdf>) [MISSING](@chat/artifacts/run-1/absent.pdf) ![Generated](generated.png)" })) };
});
jest.mock("@/shared/ui/markdown-code/ConversationMarkdownCode", () => ({ ConversationMarkdownCode: () => null }));

const snapshot: ConversationSnapshotV1 = {
  version: 1, title: "Shared conversation", locale: "zh-CN", createdAt: 1, capturedAt: 2,
  turns: [
    { runId: "run-one", queryAt: 1, startedAt: 1, outcome: "completed",
      assistant: { name: "测试助手甲", mode: "CODER", iconName: "proxy", iconColor: "#358E8A" }, nodes: [] },
    { runId: "run-two", queryAt: 2, startedAt: 2, outcome: "completed", nodes: [] },
  ],
  attachments: [],
};

it("retains inline image DOM across repeated Markdown renders", () => {
  window.history.replaceState({}, "", "/share/share-1");
  const value = { ...snapshot, attachments: [{ id: "1".repeat(24), name: "generated.png", sourceRef: "generated.png", mimeType: "image/png" }] };
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    act(() => root.render(React.createElement(ConversationExportDocument, { snapshot: value })));
    const image = container.querySelector('img[alt="generated.png"]');
    expect(image).not.toBeNull();
    const frame = image!.parentElement!;
    for (let index = 0; index < 5; index += 1) {
      act(() => root.render(React.createElement(ConversationExportDocument, { snapshot: value })));
      expect(container.querySelector('img[alt="generated.png"]')).toBe(image);
    }
    act(() => image!.dispatchEvent(new Event("error")));
    expect(frame.querySelector('[role="status"]')?.textContent).toContain("generated.png");
  } finally { act(() => root.unmount()); container.remove(); }
});

it("uses each run's assistant identity and falls back for an older turn", () => {
  window.history.replaceState({}, "", "/");
  const html = renderToStaticMarkup(React.createElement(ConversationExportDocument, { snapshot }));
  expect(html).toContain('data-agent-icon-name="proxy"');
  expect(html).toContain("测试助手甲");
  expect(html).toContain('data-agent-icon-name="general"');
  expect(html).toContain("助手");
  expect(html).not.toContain("data-agent-pointer-enabled");
  expect(html).not.toContain("继续聊");
  expect(html).not.toContain("复制对话");
});

it.each([
  ["sample-a", "Sample A"],
  ["sample-b", "Sample B"],
])("uses the %s launch scheme and only the public share path", (id, productName) => {
  window.history.replaceState({}, "", "/share/share-1?attachment=abc#detail");
  const meta = document.createElement("meta");
  meta.name = "conversation-export-public-brand";
  meta.content = JSON.stringify({ id, productName, openScheme: id });
  document.head.append(meta);
  const publicBrand = readPublicShareBrand();
  meta.remove();
  const html = renderToStaticMarkup(React.createElement(ConversationExportDocument, {
    snapshot, canReshare: true, publicBrand,
  }));
  expect(html).toContain(`href="${id}://chat?share=${encodeURIComponent(window.location.origin + "/share/share-1")}"`);
  expect(html).not.toContain("仅带文字");
  expect(html).toContain(`在 ${productName} 继续聊`);
  expect(html).toContain("关闭应用入口");
  expect(html).toContain("<main data-agent-pointer-disabled");
  expect(html.match(/data-agent-identity="" data-agent-pointer-enabled=""/g)).toHaveLength(2);
  expect(html.match(/data-agent-pointer-disabled/g)).toHaveLength(1);
});

it("previews HTML resources and offers other formal resources for download", () => {
  window.history.replaceState({}, "", "/share/share-1");
  const html = renderToStaticMarkup(React.createElement(ConversationExportDocument, {
    snapshot: {
      ...snapshot,
      attachments: [
        { id: "0123456789abcdef01234567", name: "page.html", mimeType: "text/html",
          size: 1, sha256: "a".repeat(64), sourceRef: "artifacts/run-1/page.html" },
        { id: "abcdef0123456789abcdef01", name: "report.pdf", mimeType: "application/pdf",
          size: 1, sha256: "b".repeat(64), sourceRef: "artifacts/run-1/report.pdf" },
      ],
    },
  }));
  expect(html).toContain("page.html");
  expect(html).toContain('href="/share/share-1/attachments/0123456789abcdef01234567/preview"');
  expect(html).toContain("report.pdf");
  expect(html).toContain('href="/share/share-1/attachments/abcdef0123456789abcdef01/download"');
  expect(html).toContain('>HTML</a>');
  expect(html).toContain('>PDF</a>');
  expect(html).not.toContain('>OLD</a>');
  expect(html).toContain("OLD — 附件不存在或链接无效");
});

it.each([false, true])("keeps inline media and lists only published files (published=%s)", (hasPublished) => {
  window.history.replaceState({}, "", "/share/share-1");
  const image = { id: "1".repeat(24), name: "generated.png", sourceRef: "generated.png", mimeType: "image/png" };
  const published = hasPublished ? [{ id: "2".repeat(24), name: "page.html", sourceRef: "artifacts/run-1/page.html", mimeType: "text/html" }] : [];
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(React.createElement(ConversationExportDocument, {
    snapshot: { ...snapshot, attachments: [image, ...published] },
  }));
  const section = host.querySelector('section[aria-label="附件"]');
  expect(Boolean(section)).toBe(hasPublished);
  expect(Array.from(section?.querySelectorAll("a") ?? [], (link) => link.textContent))
    .toEqual(published.map((item) => item.name));
  expect(host.querySelector('img[alt="generated.png"]')?.getAttribute("src"))
    .toBe(`/share/share-1/attachments/${image.id}/preview`);
});

// The body names a published file as "@chat/<literal path>", while the snapshot
// keeps Platform's encoded bare sourceRef; both must resolve to the attachment.
it("links an @chat/ body reference to its published attachment", () => {
  window.history.replaceState({}, "", "/share/share-1");
  const html = renderToStaticMarkup(React.createElement(ConversationExportDocument, {
    snapshot: {
      ...snapshot,
      attachments: [
        { id: "fedcba9876543210fedcba98", name: "报告 (1).pdf", mimeType: "application/pdf",
          size: 1, sha256: "c".repeat(64), sourceRef: "artifacts/run-1/%E6%8A%A5%E5%91%8A%20%281%29.pdf" },
      ],
    },
  }));
  expect(html).toContain('href="/share/share-1/attachments/fedcba9876543210fedcba98/download">NEW</a>');
  // An unpublished reference stays plain text rather than a dead link.
  expect(html).toContain("MISSING — 附件不存在或链接无效");
});

it("opens a canonical Markdown HTML link without a HEAD probe", () => {
  window.history.replaceState({}, "", "/share/share-1");
  const host = document.createElement("div");
  const root = createRoot(host);
  const previousFetch = globalThis.fetch;
  const fetchSpy = jest.fn();
  globalThis.fetch = fetchSpy as typeof fetch;
  const page = { ...snapshot, attachments: [{
    id: "0123456789abcdef01234567", name: "page.html", mimeType: "text/html",
    sourceRef: "artifacts/run-1/page.html",
  }] };
  try {
    act(() => root.render(React.createElement(ConversationExportDocument, { snapshot: page })));
    const link = Array.from(host.querySelectorAll("a")).find((item) => item.textContent === "HTML");
    expect(link).toBeDefined();
    act(() => link!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
    expect(host.querySelector("iframe")?.getAttribute("src"))
      .toBe(`/share/share-1/attachments/0123456789abcdef01234567/preview?embed=1&assetSet=${versionMeta.content}`);
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    globalThis.fetch = previousFetch;
  }
});

it("keeps the iframe on expand, keeps expansion across files, and resets after closing", () => {
  window.history.replaceState({}, "", "/share/share-1");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const attachments = [
    { id: "0123456789abcdef01234567", name: "page.html", mimeType: "text/html", sourceRef: "artifacts/run-1/page.html" },
    { id: "abcdef0123456789abcdef01", name: "other.html", mimeType: "text/html", sourceRef: "other.html" },
  ];
  const button = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  const open = () => act(() => Array.from(host.querySelectorAll("a")).find((item) => item.textContent === attachments[0].name)!
    .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  const previousOverflow = document.body.style.overflow;
  try {
    act(() => root.render(React.createElement(ConversationExportDocument, { snapshot: { ...snapshot, attachments }, canReshare: true })));
    const trigger = Array.from(host.querySelectorAll("a")).find((item) => item.textContent === attachments[0].name)!;
    const restoreFocus = jest.spyOn(trigger, "focus");
    open();
    expect(host.querySelector('[data-share-scroll-lock]')).not.toBeNull();
    expect(document.body.style.overflow).toBe(previousOverflow);
    const frame = host.querySelector("iframe");
    expect(button("展开").querySelector('[data-material-icon="expand_content"]')).not.toBeNull();
    act(() => button("展开").click());
    expect(host.querySelector("iframe")).toBe(frame);
    expect(button("收起").getAttribute("aria-expanded")).toBe("true");
    expect(button("收起").querySelector('[data-material-icon="collapse_content"]')).not.toBeNull();
    act(() => host.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!.click());
    act(() => {
      Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
        .find((item) => item.textContent === attachments[1].name)!.click();
    });
    expect(button("收起").getAttribute("aria-expanded")).toBe("true");
    const link = host.querySelector<HTMLAnchorElement>('a[aria-label="独立打开"]')!;
    expect(link.getAttribute("href")).toContain(`?attachment=${attachments[1].id}`);
    expect(link.target).toBe("_blank");
    expect(link.rel).toBe("noopener noreferrer");
    act(() => button("关闭").focus());
    act(() => button("关闭").click());
    expect(document.activeElement).toBe(trigger);
    expect(restoreFocus).toHaveBeenCalledWith({ preventScroll: true });
    expect(host.querySelector('[data-share-scroll-lock]')).toBeNull();
    expect(document.body.style.overflow).toBe(previousOverflow);
    expect(host.querySelector("iframe")).toBeNull();
    open();
    expect(button("展开").getAttribute("aria-expanded")).toBe("false");
  } finally {
    act(() => root.unmount()); host.remove();
  }
  expect(document.body.style.overflow).toBe(previousOverflow);
});

it("does not enable online attachment actions in a local export", () => {
  window.history.replaceState({}, "", "/local-export.html?attachment=0123456789abcdef01234567");
  const html = renderToStaticMarkup(React.createElement(ConversationExportDocument, {
    snapshot: { ...snapshot, attachments: [{ id: "0123456789abcdef01234567", name: "page.html", mimeType: "text/html", sourceRef: "artifacts/run-1/page.html" }] },
  }));
  expect(html).toContain("仅在线分享页面可预览");
  expect(html).not.toContain("<iframe");
  expect(html).not.toContain("/attachments/");
});

it("does not offer a context link for a single-use share", () => {
  window.history.replaceState({}, "", "/share/share-1");
  const html = renderToStaticMarkup(React.createElement(ConversationExportDocument, {
    snapshot, canReshare: false, publicBrand: { id: "sample-b", productName: "Sample B", openUrl: "sample-b://open" },
  }));
  expect(html).toContain('href="sample-b://open"');
  expect(html).not.toContain("chat?share=");
});
