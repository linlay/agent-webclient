/** @jest-environment jsdom */
import React, { act, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ContentBlock } from "./ContentBlock";
import { TimelineInteractionProvider } from "./TimelineInteractionContext";
import { MarkdownContent } from "@/features/viewers/components/MarkdownContent";
import { HOST_FILE_LINK_GLOBAL } from "@/shared/contracts/generated/agentWebclientBridge";

// Keep the parser out of the test, but reconcile the real custom anchor component.
// Changing components.a must remount it, just as the Markdown renderer does.
jest.mock("@ant-design/x-markdown", () => ({
  XMarkdown: ({ components, children }: any) => {
    const href = /\[link\]\((.*)\)/.exec(children)?.[1];
    return React.createElement(components.a, { href }, "link");
  },
}));
jest.mock("@/features/viewers/components/MarkdownCode", () => ({ MarkdownCode: () => null }));
jest.mock("@/shared/ui/markdown-code/ConversationMarkdownCode", () => ({ ConversationMarkdownCode: () => null }));
jest.mock("@/shared/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock("@/shared/config/featureFlags", () => ({ isVoiceEnabled: () => false }));
jest.mock("@/shared/data/desktop/desktopContextMenu", () => ({ useDesktopContextMenuTarget: () => undefined }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const openTarget = jest.fn();
function FocusProbe({ href, open = openTarget, agentKey = "demo" }: { href: string; open?: typeof openTarget; agentKey?: string }) {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setRevision(value => value + 1);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);
  // ConnectedConversationStage rebuilds this context on app state changes,
  // while useOpenTarget intentionally keeps the operation reference stable.
  return <TimelineInteractionProvider value={{
    conversationActive: revision > 0,
    surfaceContext: { chatId: "chat_01", agentKey },
    openTarget: open,
    renderMarkdown: props => <MarkdownContent {...props} />,
  }}>
    <ContentBlock node={{ id: "answer", kind: "content", role: "assistant", text: `[link](${href})`, ts: 1 }} />
  </TimelineInteractionProvider>;
}

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  openTarget.mockClear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

it.each([
  { mode: "Desktop accepts", desktop: true, backend: "platform", opened: true, calls: 1 },
  { mode: "Desktop declines", desktop: true, backend: "platform", opened: false, calls: 1 },
  { mode: "missing open method", desktop: true, backend: "platform", opened: undefined, calls: 0 },
  { mode: "browser", desktop: false, backend: "platform", opened: false, calls: 0 },
  { mode: "Gateway", desktop: true, backend: "gateway", opened: false, calls: 0 },
])("routes a timeline file link once ($mode)", async ({ desktop, backend, opened, calls }) => {
  const href = "/Users/demo/report.md:12";
  const open = jest.fn().mockResolvedValue(opened);
  const bridge = { open: opened === undefined ? undefined : open };
  const config = globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__;
  const host = window as Window & { [HOST_FILE_LINK_GLOBAL]?: typeof bridge };
  const original = host[HOST_FILE_LINK_GLOBAL];
  try {
    host[HOST_FILE_LINK_GLOBAL] = bridge;
    globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { DESKTOP_APP: desktop, BACKEND_MODE: backend };
    await act(async () => root.render(<FocusProbe href={href} />));
    await act(async () => container.querySelector("a")!.click());
    expect(open).toHaveBeenCalledTimes(calls);
    if (calls) expect(open).toHaveBeenCalledWith(href, "chat_01", "demo");
    expect(openTarget).toHaveBeenCalledTimes(opened ? 0 : 1);
    if (!opened) expect(openTarget).toHaveBeenCalledWith(expect.objectContaining({
      kind: "file", agentKey: "demo", path: "/Users/demo/report.md", line: 12,
    }));
    await act(async () => root.render(<MarkdownContent content={`[link](${href})`} chatId="other" onWorkspaceFileLinkClick={openTarget} />));
    await act(async () => container.querySelector("a")!.click());
    expect(open).toHaveBeenCalledTimes(calls);
    expect(openTarget).toHaveBeenCalledTimes(opened ? 1 : 2);
  } finally {
    globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = config;
    if (original) host[HOST_FILE_LINK_GLOBAL] = original;
    else delete host[HOST_FILE_LINK_GLOBAL];
  }
});

it.each([
  ["https://example.com/report", { kind: "web", url: "https://example.com/report" }],
  ["/Users/demo/project/report.md", { kind: "file", agentKey: "demo", path: "/Users/demo/project/report.md" }],
  ["@chat/artifacts/run_01/report.html", { kind: "resource", chatId: "chat_01", file: "@chat/artifacts/run_01/report.html" }],
  ["@workspace/src/app.ts:42:3", { kind: "file", agentKey: "demo", path: "src/app.ts", line: 42 }],
])("keeps %s mounted through focus and opens WorkPanel on the first click", async (href, intent) => {
  await act(async () => root.render(<FocusProbe href={String(href)} />));
  const anchor = container.querySelector("a")!;
  act(() => anchor.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
  await act(async () => window.dispatchEvent(new Event("focus")));
  expect(container.querySelector("a")).toBe(anchor);
  await act(async () => anchor.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));
  expect(openTarget).toHaveBeenCalledTimes(1);
  expect(openTarget).toHaveBeenCalledWith(expect.objectContaining(intent as object));
});

it.each(["artifacts/run_01/report.html", "src/app.ts"])("does not guess the root of the unscoped path %s", async (href) => {
  await act(async () => root.render(<FocusProbe href={href} />));
  const anchor = container.querySelector("a")!;
  expect(anchor.getAttribute("href")).toBeNull();
  expect(anchor.getAttribute("title")).toBe("markdown.link.scopeRequired");
  await act(async () => anchor.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));
  expect(openTarget).not.toHaveBeenCalled();
});

it("resolves a relative link against the document base and opens that file", async () => {
  await act(async () => root.render(<MarkdownContent
    content="[link](Agent配置合并.md)"
    chatId="chat_01"
    agentKey="demo"
    linkBase={{ scope: "workspace", path: "docs/README.md" }}
    onWorkspaceFileLinkClick={link => openTarget({ kind: "file", path: link.filePath })}
  />));
  const anchor = container.querySelector("a")!;
  expect(anchor.getAttribute("title")).toBeNull();
  await act(async () => anchor.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));
  expect(openTarget).toHaveBeenCalledWith({ kind: "file", path: "docs/Agent配置合并.md" });
});

it("uses the updated operation and Agent identity after a genuine context change", async () => {
  const href = "/Users/demo/project/report.md";
  await act(async () => root.render(<FocusProbe href={href} />));
  const nextOpen = jest.fn();
  await act(async () => root.render(<FocusProbe href={href} open={nextOpen} agentKey="next" />));
  await act(async () => container.querySelector("a")!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  expect(openTarget).not.toHaveBeenCalled();
  expect(nextOpen).toHaveBeenCalledWith(expect.objectContaining({ kind: "file", agentKey: "next" }));
});

it("never opens a workspace alias with a parent segment", async () => {
  await act(async () => root.render(<FocusProbe href="@workspace/../env/errors.md:13" />));
  const anchor = container.querySelector("a")!;
  expect(anchor.getAttribute("href")).toBeNull();
  await act(async () => anchor.click());
  expect(openTarget).not.toHaveBeenCalled();
});
