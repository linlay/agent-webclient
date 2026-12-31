/** @jest-environment jsdom */
import React, { act } from "react";
import { ApiError } from "@/shared/data/api/http";
import { createRoot, type Root } from "react-dom/client";
import { ContentViewerPanel } from "./ContentViewerPanel";
import { DocumentTextEditor } from "./DocumentTextEditor";
import { canUseDesktopCurrentResourceActions, checkDesktopCurrentResourceActionsAvailable, requestDesktopCurrentResourceAction } from "@/shared/data/desktop/desktopCurrentResourceAction";
import { isAppMode, isDesktopAppMode } from "@/shared/utils/routing";
import { getDesktopDocumentOpenOptions, openDesktopDocumentInLocalApp } from "../lib/desktopDocumentOpen";
import { getAgentFile } from "@/shared/data";
import { downloadViewerTarget, openStandaloneViewerTarget, readViewerResourceMetadata, readViewerResourceDocument } from "@/features/viewers/lib/viewerRuntime";
import { buildFileViewerTarget, type ViewerTarget } from "@/features/viewers/lib/viewerTarget";
import { canUseStandaloneFileActions, getStandaloneFileCapabilities } from "@/shared/data/standalone/standaloneFileActions";
import { useAuthenticatedResourceUrl } from "@/shared/ui/useAuthenticatedResourceUrl";
import { I18nProvider } from "@/shared/i18n";
import { getDocumentPreviewCapabilities, prepareDocumentPreview } from "@/shared/data/api/requests/documentPreview";

jest.mock("@/shared/data/desktop/desktopCurrentResourceAction", () => ({
  ...jest.requireActual("@/shared/data/desktop/desktopCurrentResourceAction"),
  canUseDesktopCurrentResourceActions: jest.fn(() => false),
  checkDesktopCurrentResourceActionsAvailable: jest.fn(async () => true),
  requestDesktopCurrentResourceAction: jest.fn(async () => ({ ok: true })),
}));
jest.mock("@/shared/utils/routing", () => ({ ...jest.requireActual("@/shared/utils/routing"), isAppMode: jest.fn(() => false), isDesktopAppMode: jest.fn(() => false) }));
jest.mock("../lib/desktopDocumentOpen", () => ({
  ...jest.requireActual("../lib/desktopDocumentOpen"),
  getDesktopDocumentOpenOptions: jest.fn(), openDesktopDocumentInLocalApp: jest.fn(),
}));
jest.mock("@/app/state/AppContext", () => ({ useAppState: () => ({ chatId: "chat-1", chats: [] }) }));
jest.mock("@/shared/data", () => ({ getAgentFile: jest.fn() }));
jest.mock("@/shared/ui/useAuthenticatedResourceUrl", () => ({ useAuthenticatedResourceUrl: jest.fn(() => ({ url: "", loading: false, error: null })) }));
jest.mock("@/shared/data/api/requests/documentPreview", () => ({ getDocumentPreviewCapabilities: jest.fn(async () => ({ data: { enabled: false } })), prepareDocumentPreview: jest.fn() }));
jest.mock("./DocumentTextEditor", () => ({ DocumentTextEditor: jest.fn(() => null) }));
jest.mock("./BrowserImageEditor", () => ({ BrowserImageEditor: () => null }));
jest.mock("@/features/viewers/lib/viewerRuntime", () => ({
  downloadViewerTarget: jest.fn(), openStandaloneViewerTarget: jest.fn(), readViewerResourceMetadata: jest.fn(), readViewerResourceDocument: jest.fn(),
}));
jest.mock("@/shared/data/standalone/standaloneFileActions", () => ({
  canUseStandaloneFileActions: jest.fn(), getStandaloneFileCapabilities: jest.fn(),
}));

const target: ViewerTarget = {
  type: "resource", name: "项目立项建议书.doc", url: "artifacts/report.doc",
  downloadUrl: "artifacts/report.doc", contentKind: "office",
  source: { kind: "artifact", agentKey: "agent-1", chatId: "chat-1", resourceId: "artifact-1", relativePath: "artifacts/report.doc" },
};
const capabilities = { token: "token", platform: "darwin" as const, maxBytes: 1024 };

describe("standalone document panel", () => {
  let root: Root;
  let container: HTMLDivElement;
  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks();
    jest.mocked(isAppMode).mockReturnValue(false);
    jest.mocked(isDesktopAppMode).mockReturnValue(false);
    jest.mocked(getDesktopDocumentOpenOptions).mockResolvedValue({ available: true, applications: [{ id: "app-word", name: "Microsoft Word", isDefault: true }] });
    jest.mocked(openDesktopDocumentInLocalApp).mockResolvedValue({ ok: true, status: "launch-requested" });
    jest.mocked(canUseDesktopCurrentResourceActions).mockReturnValue(false);
    jest.mocked(canUseStandaloneFileActions).mockReturnValue(true);
    jest.mocked(useAuthenticatedResourceUrl).mockReturnValue({ url: "", loading: false, error: null });
    jest.mocked(getStandaloneFileCapabilities).mockResolvedValue(capabilities);
    jest.mocked(readViewerResourceMetadata).mockResolvedValue({ documentKind: "document-office", mimeType: "application/test", sizeBytes: 36800 } as never);
    jest.mocked(getDocumentPreviewCapabilities).mockResolvedValue({ data: { enabled: false } } as never);
    jest.mocked(openStandaloneViewerTarget).mockResolvedValue(undefined);
    jest.mocked(downloadViewerTarget).mockResolvedValue(undefined);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    jest.restoreAllMocks();
    delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  });
  async function render(refreshRequest = 0, nextTarget = target) {
    await act(async () => root.render(React.createElement(
      I18nProvider, { locale: "zh-CN", persistLocale: false },
      React.createElement(ContentViewerPanel, { target: nextTarget, refreshRequest }),
    )));
  }

  it.each([".gitignore", "Makefile", ".env.example"])("shows loading from the first frame until %s has an authoritative file response", async (path) => {
    const file = buildFileViewerTarget({ agentKey: "coder", path })!;
    let finish!: (response: Awaited<ReturnType<typeof getAgentFile>>) => void;
    jest.mocked(getAgentFile).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const frames: string[] = [];
    await act(async () => root.render(React.createElement(
      I18nProvider, { locale: "zh-CN", persistLocale: false },
      React.createElement(React.Profiler, { id: "file-preview", onRender: () => { frames.push(container.textContent || ""); } },
        React.createElement(ContentViewerPanel, { target: file, showLineNumbers: true }),
      ),
    )));

    expect(getAgentFile).toHaveBeenCalledWith({ agentKey: "coder", path });
    expect(frames[0]).toContain("正在加载文件内容...");
    expect(frames.every((frame) => !frame.includes("XLSX") && !frame.includes("下载"))).toBe(true);
    expect(container.querySelector("section")).toBeNull();
    expect(container.querySelector("button")).toBeNull();
    expect(DocumentTextEditor).not.toHaveBeenCalled();

    await act(async () => finish({ code: 0, msg: "success", data: {
      agentKey: "coder", workspaceRoot: "/projects/coder", requestedPath: path,
      path, absolutePath: `/projects/coder/${path}`, name: path, kind: "file",
      contentKind: "text", documentKind: "document-text", mimeType: "text/plain",
      content: "node_modules/\ndist/", sizeBytes: 19, truncated: false,
    } }));

    expect(jest.mocked(DocumentTextEditor).mock.calls.at(-1)?.[0].value).toBe("node_modules/\ndist/");
    expect(container.textContent).not.toContain("XLSX");
    expect(container.querySelector("section")).toBeNull();
  });

  it("retains a transfer limit message after a failed metadata request", async () => {
    jest.mocked(readViewerResourceMetadata).mockRejectedValueOnce(new Error("405"));
    jest.mocked(useAuthenticatedResourceUrl).mockReturnValue({ url: "", loading: false, error: new Error("文件超过当前通道的传输上限。") });
    await render(0, {type: "resource", name:"a.pdf",url:"@chat/a.pdf",downloadUrl:"@chat/a.pdf",contentKind:"pdf"});
    expect(container.textContent).toContain("传输上限");
    expect(downloadViewerTarget).not.toHaveBeenCalled();
  });

  it.each(["office", "pdf", "text", "html"] as const)("shows one transfer failure for %s", async contentKind => {
    const error = new ApiError("transfer failed", { status: contentKind === "office" ? 413 : 429 });
    jest.mocked(readViewerResourceMetadata).mockRejectedValueOnce(error);
    if (contentKind === "text" || contentKind === "html") jest.mocked(readViewerResourceDocument).mockRejectedValueOnce(error);
    if (contentKind === "pdf" || contentKind === "html") jest.mocked(useAuthenticatedResourceUrl).mockReturnValue({ url: "", loading: false, error });
    await render(0, { ...target, name: "a." + contentKind, contentKind });
    expect(container.textContent?.match(/transfer failed/g)).toHaveLength(1);
  });

  it("reports a failed text read after metadata identifies the document", async () => {
    jest.mocked(readViewerResourceMetadata).mockResolvedValueOnce({ documentKind: "document-text", revision: "1" });
    jest.mocked(readViewerResourceDocument).mockRejectedValueOnce(new Error("read failed"));
    await render();
    expect(container.textContent?.match(/read failed/g)).toHaveLength(1);
  });

  it("keeps the HTML fallback when the text request fails", async () => {
    jest.mocked(readViewerResourceMetadata).mockRejectedValueOnce(new ApiError("busy", { status: 429 }));
    jest.mocked(readViewerResourceDocument).mockRejectedValueOnce(new Error("busy"));
    jest.mocked(useAuthenticatedResourceUrl).mockReturnValue({ url: "blob:html", loading: false, error: null });
    await render(0, { ...target, name: "a.html", contentKind: "html" });
    expect(container.querySelector("iframe")?.src).toBe("blob:html");
    expect(container.textContent).not.toContain("busy");
  });

  it("keeps manual download after HEAD 405", async () => {
    jest.mocked(readViewerResourceMetadata).mockRejectedValueOnce(new ApiError("unsupported", {status: 405}));
    await render();
    expect(container.textContent).not.toContain("unsupported");
    await act(async () => Array.from(container.querySelectorAll("button")).find(b => b.textContent?.replace(/\s/g, "") === "下载")!.click());
    expect(downloadViewerTarget).toHaveBeenCalledTimes(1);
  });

  it("shows a workspace file request error without a binary download fallback", async () => {
    jest.mocked(getAgentFile).mockRejectedValueOnce(new Error("Workspace file access denied"));
    await render(0, buildFileViewerTarget({ agentKey: "coder", path: ".gitignore" })!);

    expect(container.textContent).toBe("Workspace file access denied");
    expect(container.querySelector("button")).toBeNull();
    expect(container.textContent).not.toContain("XLSX");
  });

  it.each(["MacIntel", "Win32"])("keeps Desktop actions in the card and uses the host bridge on %s", async (platform) => {
    jest.spyOn(window.navigator, "platform", "get").mockReturnValue(platform);
    jest.spyOn(window.navigator, "userAgent", "get").mockReturnValue(platform === "MacIntel" ? "Mozilla/5.0 (Macintosh)" : "Mozilla/5.0 (Windows NT 10.0)");
    jest.mocked(isAppMode).mockReturnValue(true);
    jest.mocked(isDesktopAppMode).mockReturnValue(true);
    jest.mocked(canUseDesktopCurrentResourceActions).mockReturnValue(true);
    await act(async () => root.render(React.createElement(
      I18nProvider, { locale: "zh-CN", persistLocale: false },
      React.createElement(ContentViewerPanel, { target, enableDesktopLocalResourceActions: true }),
    )));
    const card = container.querySelector("section")!;
    const buttons = Array.from(card.querySelectorAll("button"));
    expect(buttons).toHaveLength(3);
    expect(container.querySelectorAll("button")).toHaveLength(3);
    expect(buttons.map((button) => button.textContent)).toEqual([
      "用 Word 打开", "下载", platform === "MacIntel" ? "在访达中显示" : "在文件资源管理器中显示",
    ]);
    expect(buttons[0].compareDocumentPosition(buttons[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(buttons[1].parentElement?.contains(buttons[2])).toBe(true);
    expect(card.textContent).not.toContain("在线预览");
    expect(card.querySelector("details")).toBeNull();
    expect(getDocumentPreviewCapabilities).not.toHaveBeenCalled();
    expect(card.textContent).not.toContain("另存");
    expect(card.textContent).not.toContain("副本");
    expect(checkDesktopCurrentResourceActionsAvailable).toHaveBeenCalled();
    expect(getStandaloneFileCapabilities).not.toHaveBeenCalled();
    await act(async () => buttons[2].click());
    expect(requestDesktopCurrentResourceAction).toHaveBeenLastCalledWith("reveal", {
      chatId: "chat-1", profile: "artifact", relativePath: "artifacts/report.doc",
    });
    await act(async () => buttons[0].click());
    expect(openDesktopDocumentInLocalApp).toHaveBeenCalledWith(target.source, "app-word");
    expect(requestDesktopCurrentResourceAction).not.toHaveBeenCalledWith("open-default", expect.anything());
    expect(openStandaloneViewerTarget).not.toHaveBeenCalled();
    expect(downloadViewerTarget).not.toHaveBeenCalled();
  });

  it("preserves default opening on an older Desktop without direct-open capability", async () => {
    jest.mocked(isAppMode).mockReturnValue(true);
    jest.mocked(isDesktopAppMode).mockReturnValue(true);
    jest.mocked(canUseDesktopCurrentResourceActions).mockReturnValue(true);
    jest.mocked(getDesktopDocumentOpenOptions).mockResolvedValue({ available: false });
    await act(async () => root.render(React.createElement(
      I18nProvider, { locale: "zh-CN", persistLocale: false },
      React.createElement(ContentViewerPanel, { target, enableDesktopLocalResourceActions: true }),
    )));
    const buttons = Array.from(container.querySelectorAll("button"));
    expect(buttons.map((button) => button.textContent)).toEqual([
      "用默认应用打开", "下载", "在访达中显示",
    ]);
    await act(async () => buttons[0].click());
    expect(requestDesktopCurrentResourceAction).toHaveBeenCalledWith("open-default", {
      chatId: "chat-1", profile: "artifact", relativePath: "artifacts/report.doc",
    });
    expect(openDesktopDocumentInLocalApp).not.toHaveBeenCalled();
    expect(openStandaloneViewerTarget).not.toHaveBeenCalled();
  });

  it("does not offer a default fallback when neither Desktop capability is available", async () => {
    jest.mocked(isAppMode).mockReturnValue(true);
    jest.mocked(isDesktopAppMode).mockReturnValue(true);
    jest.mocked(getDesktopDocumentOpenOptions).mockResolvedValue({ available: false });
    await render();
    expect(Array.from(container.querySelectorAll("button")).map((button) => button.textContent))
      .toEqual(["下载"]);
    expect(container.querySelector("details")).toBeNull();
  });

  it("opens a workspace Office file directly without a Resource Viewer identity", async () => {
    jest.mocked(isAppMode).mockReturnValue(true);
    jest.mocked(isDesktopAppMode).mockReturnValue(true);
    const file: ViewerTarget = { type: "file", agentKey: "coder", path: "预算.xlsx", name: "预算.xlsx", contentKind: "office" };
    jest.mocked(getAgentFile).mockResolvedValue({ data: {
      agentKey: "coder", requestedPath: file.path, path: file.path, name: file.name,
      contentKind: "binary", documentKind: "document-office", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", sizeBytes: 1000,
    } } as never);
    jest.mocked(getDesktopDocumentOpenOptions).mockResolvedValue({ available: true, applications: [{ id: "app-excel", name: "Microsoft Excel", isDefault: true }] });
    await render(0, file);
    const button = Array.from(container.querySelectorAll("button")).find((entry) => entry.textContent === "用 Excel 打开");
    expect(button).toBeDefined();
    await act(async () => button!.click());
    expect(openDesktopDocumentInLocalApp).toHaveBeenCalledWith({ kind: "workspace-file", agentKey: "coder", path: "预算.xlsx" }, "app-excel");
    expect(getDocumentPreviewCapabilities).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain("在线预览");
    expect(checkDesktopCurrentResourceActionsAvailable).not.toHaveBeenCalled();
    expect(requestDesktopCurrentResourceAction).not.toHaveBeenCalled();
    expect(getStandaloneFileCapabilities).not.toHaveBeenCalled();
  });

  it.each(["workspace", "reference"] as const)("shows the %s PDF preview without a local-app toolbar in Desktop", async (kind) => {
    jest.mocked(isAppMode).mockReturnValue(true);
    jest.mocked(isDesktopAppMode).mockReturnValue(true);
    const reference = { kind: "reference" as const, agentKey: "coder", chatId: "chat-1", resourceId: "pdf-reference", relativePath: "guide.pdf" };
    const file: ViewerTarget = kind === "workspace"
      ? { type: "file", agentKey: "coder", path: "guide.pdf", name: "guide.pdf", contentKind: "pdf" }
      : { type: "resource", name: "guide.pdf", url: "guide.pdf", downloadUrl: "guide.pdf", contentKind: "pdf", source: reference };
    jest.mocked(getAgentFile).mockResolvedValue({ data: {
      agentKey: "coder", requestedPath: "guide.pdf", path: "guide.pdf", name: "guide.pdf", contentKind: "binary", documentKind: "document-pdf", mimeType: "application/pdf",
    } } as never);
    jest.mocked(readViewerResourceMetadata).mockResolvedValue({ documentKind: "document-pdf", mimeType: "application/pdf" } as never);
    jest.mocked(useAuthenticatedResourceUrl).mockReturnValue({ url: "blob:pdf-preview", loading: false, error: null });
    jest.mocked(getDesktopDocumentOpenOptions).mockResolvedValue({ available: true, applications: [{ id: "app-preview", name: "预览", isDefault: true }] });
    await render(0, file);
    const preview = container.querySelector('iframe[title="guide.pdf"]');
    expect(preview?.getAttribute("src")).toBe("blob:pdf-preview");
    expect(container.querySelector("section")).toBeNull();
    const button = Array.from(container.querySelectorAll("button")).find((entry) => entry.textContent === "用 预览 打开");
    expect(button).toBeUndefined();
    expect(getDesktopDocumentOpenOptions).not.toHaveBeenCalled();
    expect(openDesktopDocumentInLocalApp).not.toHaveBeenCalled();
    expect(requestDesktopCurrentResourceAction).not.toHaveBeenCalled();
    expect(downloadViewerTarget).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain("在线预览");
  });

  it("retains PDF preview without a host document-open capability", async () => {
    jest.mocked(isAppMode).mockReturnValue(true);
    jest.mocked(isDesktopAppMode).mockReturnValue(true);
    jest.mocked(readViewerResourceMetadata).mockResolvedValue({ documentKind: "document-pdf", mimeType: "application/pdf" } as never);
    jest.mocked(useAuthenticatedResourceUrl).mockReturnValue({ url: "blob:pdf-preview", loading: false, error: null });
    jest.mocked(getDesktopDocumentOpenOptions).mockResolvedValue({ available: false });
    await render(0, { type: "resource", name: "guide.pdf", url: "guide.pdf", downloadUrl: "guide.pdf", contentKind: "pdf",
      source: { kind: "reference", agentKey: "coder", chatId: "chat-1", resourceId: "pdf-reference", relativePath: "guide.pdf" } });
    expect(container.querySelector('iframe[title="guide.pdf"]')).not.toBeNull();
    expect(container.querySelector("button")).toBeNull();
    expect(openDesktopDocumentInLocalApp).not.toHaveBeenCalled();
  });

  describe("Desktop offline Office preview", () => {
    const office = (extension: string, kind: "artifact" | "reference" = "reference"): Extract<ViewerTarget, { type: "resource" }> => {
      const name = `报告.${extension}`;
      const path = kind === "artifact" ? `artifacts/${name}` : name;
      return {
        type: "resource", name, url: path, downloadUrl: path, contentKind: "office",
        source: { kind, agentKey: "coder", chatId: "chat-1", resourceId: "id-1", relativePath: path },
      };
    };
    const frameUrl = "cutej-local-file://e9f4b3ec-3baf-4c72-b4ee-dc2e1382c991/viewer";
    const otherFrameUrl = "zenmind-local-file://6ca1b92e-fce3-42ee-a25b-f68ebefac9b3/viewer";
    const preview = (url = frameUrl) => ({ ok: true, url });
    const workspaceOffice = ({ path, name }: Extract<ViewerTarget, { type: "file" }>) => ({ data: {
      agentKey: "coder", requestedPath: path, path, name, documentKind: "document-office", contentKind: "binary",
    } } as never);
    const previewDocumentOffice = jest.fn();
    async function startPendingPreview(file: ViewerTarget, refreshRequest = 0) {
      let finish!: (value: ReturnType<typeof preview>) => void;
      previewDocumentOffice.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
      await render(refreshRequest, file);
      return () => act(async () => finish(preview()));
    }
    async function click(label: string) {
      const button = Array.from(container.querySelectorAll("button")).find(item => item.textContent === label);
      expect(button).toBeDefined();
      await act(async () => button!.click());
    }
    const getCapabilities = jest.fn();
    beforeEach(() => {
      jest.mocked(isAppMode).mockReturnValue(true);
      jest.mocked(isDesktopAppMode).mockReturnValue(true);
      getCapabilities.mockResolvedValue({ ok: true, capabilities: ["workpanel.document.preview-office"] });
      previewDocumentOffice.mockResolvedValue(preview());
      window.__AGENT_WEBCLIENT_WORKPANEL_BRIDGE__ = {
        getCapabilities, previewDocumentOffice, openItem: jest.fn(), activateItem: jest.fn(), closeItem: jest.fn(),
      } as never;
    });
    afterEach(async () => {
      await act(async () => root.render(null));
      delete window.__AGENT_WEBCLIENT_WORKPANEL_BRIDGE__;
      jest.useRealTimers();
      expect(getDocumentPreviewCapabilities).not.toHaveBeenCalled();
      expect(prepareDocumentPreview).not.toHaveBeenCalled();
      expect(readViewerResourceDocument).not.toHaveBeenCalled();
      expect(openDesktopDocumentInLocalApp).not.toHaveBeenCalled();
      expect(DocumentTextEditor).not.toHaveBeenCalled();
    });
    it.each(["doc", "DOCX", "xls", "XLSX", "PPT", "pptx"])("shows the %s preview without an online request or file card flash", async (extension) => {
      const file = office(extension);
      const finish = await startPendingPreview(file);
      expect(container.querySelector("section")).toBeNull();
      expect(container.querySelector('[role="status"]')?.textContent).toContain("正在准备预览");
      expect(previewDocumentOffice).toHaveBeenCalledWith({ version: 6, source: file.source });
      await finish();
      expect(container.querySelector("iframe")?.src).toBe(frameUrl);
      const frame = container.querySelector("iframe")!;
      expect(frame.getAttribute("sandbox")).toBe("allow-scripts allow-same-origin");
      expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
      expect(frame.hasAttribute("allow")).toBe(false);
      expect(frame.title).toBe(file.name);
      expect(getDocumentPreviewCapabilities).not.toHaveBeenCalled();
      expect(getDesktopDocumentOpenOptions).not.toHaveBeenCalled();
      expect(downloadViewerTarget).not.toHaveBeenCalled();
      await render(0, { ...file });
      expect(previewDocumentOffice).toHaveBeenCalledTimes(1);
      await act(async () => root.render(null));
      expect(frame.isConnected).toBe(false);
    });
    it("preserves original actions on demand and returns to the same artifact preview", async () => {
      const file = office("docx", "artifact");
      await render(0, file);
      const frame = container.querySelector("iframe");
      await click("文件操作");
      expect(frame?.isConnected).toBe(true);
      expect(frame?.closest('[aria-hidden="true"]')).not.toBeNull();
      expect(container.textContent).not.toContain("在线预览");
      expect(getDesktopDocumentOpenOptions).toHaveBeenCalledWith(file.source);
      await click("下载");
      expect(downloadViewerTarget).toHaveBeenCalledWith(file, { chatId: "chat-1", teamChat: false });
      await click("返回预览");
      expect(container.querySelector("iframe")).toBe(frame);
      expect(frame?.closest('[aria-hidden="true"]')).toBeNull();
      expect(container.querySelector("iframe")?.src).toBe(frameUrl);
      expect(previewDocumentOffice).toHaveBeenCalledTimes(1);
    });
    it("keeps file actions available while preparing the viewer and does not interrupt them on completion", async () => {
      const finish = await startPendingPreview(office("xlsx"));
      expect(container.textContent).toContain("文件操作");
      await act(async () => container.querySelector("button")!.click());
      expect(container.textContent).toContain("下载");
      await finish();
      expect(container.textContent).toContain("下载");
      expect(container.querySelector("iframe")?.closest('[aria-hidden="true"]')).not.toBeNull();
      await act(async () => container.querySelector("button")!.click());
      expect(container.querySelector("section")).toBeNull();
      expect(container.querySelector("iframe")?.src).toBe(frameUrl);
    });
    it("waits for a workspace lookup and retries a pending surface registration", async () => {
      jest.useFakeTimers();
      const file = buildFileViewerTarget({ agentKey: "coder", path: "deck/幻灯片.pptx" })!;
      jest.mocked(getAgentFile).mockResolvedValueOnce(workspaceOffice(file));
      getCapabilities.mockResolvedValueOnce({ ok: false, error: { code: "surface_unavailable" } });
      await render(0, file);
      expect(previewDocumentOffice).not.toHaveBeenCalled();
      await act(async () => jest.advanceTimersByTimeAsync(150));
      expect(previewDocumentOffice).toHaveBeenCalledWith({
        version: 6, source: { kind: "workspace-file", agentKey: "coder", path: file.path },
      });
      expect(getDocumentPreviewCapabilities).not.toHaveBeenCalled();
    });
    it("retains the preview and its zoom when the project rebuilds an unchanged target", async () => {
      const file = buildFileViewerTarget({ agentKey: "coder", path: "报告.doc" })!;
      jest.mocked(getAgentFile).mockResolvedValue(workspaceOffice(file));
      await render(0, file);
      const frame = container.querySelector("iframe");
      expect(frame).not.toBeNull();
      await render(0, { ...file });
      expect(container.querySelector("iframe")).toBe(frame);
      expect(getAgentFile).toHaveBeenCalledTimes(1);
      expect(previewDocumentOffice).toHaveBeenCalledTimes(1);
    });
    it("releases the old preview on refresh and never displays stale frames across sources", async () => {
      const file = office("xlsx");
      await render(0, file);
      const frame = container.querySelector("iframe")!;
      const finishStalePreview = await startPendingPreview(file, 1);
      expect(frame.isConnected).toBe(false);
      expect(container.querySelector("iframe")).toBeNull();
      previewDocumentOffice.mockResolvedValueOnce(preview(otherFrameUrl));
      await render(1, { ...file, source: { ...file.source!, resourceId: "id-2" } });
      expect(previewDocumentOffice).toHaveBeenCalledTimes(3);
      await finishStalePreview();
      expect(container.querySelector("iframe")?.src).toBe(otherFrameUrl);
    });
    it.each([
      { ok: false }, { ok: true, url: null }, { ok: true, bytes: new ArrayBuffer(0) },
      preview("https://example.com/file.docx"), preview("blob:local-pdf"), preview("file:///app/report.docx"),
      preview(frameUrl.replace("cutej-", "other-")), preview("cutej-local-file://demo/report.docx"),
      preview(frameUrl.replace("://", "://account@")), preview(frameUrl.replace("/viewer", ":8080/viewer")),
      preview(frameUrl.replace("/viewer", "/report.docx")), preview(frameUrl.replace("/viewer", "/viewer.js")),
      preview(frameUrl + "?content"), preview(frameUrl + "#preview"),
    ])(
      "falls back to original actions on invalid or unavailable output %#", async (result) => {
        previewDocumentOffice.mockResolvedValueOnce(result);
        await render(0, office("xlsx"));
        expect(previewDocumentOffice).toHaveBeenCalledTimes(1);
        expect(container.querySelector("iframe")).toBeNull();
        expect(container.textContent).toContain("本地预览失败");
        expect(container.textContent).not.toContain("在线预览");
        expect(container.textContent).toContain("下载");
        await click("重试本地预览");
        expect(previewDocumentOffice).toHaveBeenCalledTimes(2);
        expect(container.querySelector("iframe")?.src).toBe(frameUrl);
      },
    );
    it("waits for current metadata when two resources share the same URL", async () => {
      const file = office("xls");
      await render(0, file);
      expect(previewDocumentOffice).toHaveBeenCalledTimes(1);
      let finish!: (value: Awaited<ReturnType<typeof readViewerResourceMetadata>>) => void;
      jest.mocked(readViewerResourceMetadata).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
      await render(0, { ...file, source: { ...file.source!, resourceId: "different" } });
      expect(previewDocumentOffice).toHaveBeenCalledTimes(1);
      expect(container.querySelector("iframe")).toBeNull();
      await act(async () => finish({ documentKind: "document-binary" } as never));
      expect(previewDocumentOffice).toHaveBeenCalledTimes(1);
      expect(container.querySelector("section")).not.toBeNull();
    });
    it("respects authority, document identity, host capability and Desktop mode", async () => {
      const file = office("docx");
      getCapabilities.mockResolvedValueOnce({ ok: true, capabilities: ["workpanel.open"] });
      await render(0, file);
      expect(container.querySelector("section")).not.toBeNull();
      await render(0, { ...file, source: undefined });
      await render(0, office("docm"));
      jest.mocked(readViewerResourceMetadata).mockResolvedValueOnce({ documentKind: "document-binary" } as never);
      await render(0, office("pptx"));
      jest.mocked(readViewerResourceMetadata).mockRejectedValueOnce(new Error("not authorized"));
      await render(0, office("xlsx"));
      jest.mocked(readViewerResourceMetadata).mockResolvedValueOnce({} as never);
      await render(0, office("doc"));
      expect(getCapabilities).toHaveBeenCalledTimes(1);
      expect(previewDocumentOffice).not.toHaveBeenCalled();
      expect(container.textContent).not.toContain("在线预览");
      await render(0, file);
      expect(getCapabilities).toHaveBeenCalledTimes(2);
      expect(previewDocumentOffice).toHaveBeenCalledTimes(1);
    });
    it("never uses a Desktop bridge injected into Standalone", async () => {
      jest.mocked(isDesktopAppMode).mockReturnValue(false);
      jest.mocked(isAppMode).mockReturnValue(false);
      await render(0, office("doc"));
      expect(getCapabilities).not.toHaveBeenCalled();
      expect(previewDocumentOffice).not.toHaveBeenCalled();
    });
  });

  describe.each([false, true])("Office preview in Desktop mode %s", (desktop) => {
    const reference = (extension: string): Extract<ViewerTarget, { type: "resource" }> => ({
      type: "resource", name: `申请表.${extension}`, url: `申请表.${extension}`, downloadUrl: `申请表.${extension}`, contentKind: "office",
      source: { kind: "reference", agentKey: "agent-1", chatId: "upload-chat", resourceId: "upload-1", relativePath: `申请表.${extension}` },
    });

    it.each(["docx", "pptx", "xlsx"])("keeps %s as metadata without a configured service", async (extension) => {
      jest.mocked(isAppMode).mockReturnValue(desktop);
      jest.mocked(isDesktopAppMode).mockReturnValue(desktop);
      const file = reference(extension);
      await render(0, file);
      expect(container.textContent).toContain(file.name);
      expect(container.textContent).toContain(extension.toUpperCase());
      expect(container.textContent).toContain("36.8 kB");
      const buttons = Array.from(container.querySelectorAll("button"));
      if (desktop) {
        expect(container.textContent).not.toContain("在线预览");
        expect(container.querySelector("details")).toBeNull();
        expect(getDocumentPreviewCapabilities).not.toHaveBeenCalled();
      } else {
        expect(container.textContent).toContain("未配置在线预览服务");
        expect(container.querySelector("details")).not.toBeNull();
        expect(buttons.find((button) => button.textContent === "在线预览")?.disabled).toBe(true);
      }
      expect(container.querySelector("iframe")).toBeNull();
      expect(readViewerResourceDocument).not.toHaveBeenCalled();
      expect(jest.mocked(useAuthenticatedResourceUrl).mock.calls.every(([url]) => url === "")).toBe(true);
      expect(downloadViewerTarget).not.toHaveBeenCalled();
      expect(readViewerResourceMetadata).toHaveBeenCalledWith(file.url, "upload-chat", expect.any(AbortSignal), false);
      await act(async () => buttons.find((button) => button.textContent?.replace(/\s/g, "") === "下载")!.click());
      expect(downloadViewerTarget).toHaveBeenCalledWith(file, { chatId: "upload-chat", teamChat: false });
    });

    it.each(["docx", "pptx", "xlsx"])("only offers a configured service for %s in Standalone", async (extension) => {
      jest.mocked(isAppMode).mockReturnValue(desktop);
      jest.mocked(isDesktopAppMode).mockReturnValue(desktop);
      const file = reference(extension);
      jest.mocked(getDocumentPreviewCapabilities).mockResolvedValue({ data: {
        enabled: true, supportedExtensions: ["docx", "pptx", "xlsx"], maxFileBytes: 52428800, openMode: "iframe",
      } } as never);
      if (desktop) {
        await render(0, file);
        expect(container.textContent).not.toContain("在线预览");
        expect(container.textContent).toContain("下载");
        expect(getDocumentPreviewCapabilities).not.toHaveBeenCalled();
        expect(prepareDocumentPreview).not.toHaveBeenCalled();
        expect(container.querySelector("iframe")).toBeNull();
        return;
      }
      jest.mocked(prepareDocumentPreview).mockResolvedValueOnce({ data: {
        previewId: "p1", sourceRevision: "r1", openMode: "iframe", url: "https://docs.test/s/p1", expiresAt: Date.now() + 86400000,
      } } as never);
      await render(0, file);
      expect(container.querySelector("iframe")).toBeNull();
      await act(async () => Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "在线预览")!.click());
      expect(prepareDocumentPreview).toHaveBeenCalledWith(expect.objectContaining({
        source: { kind: "chat-resource", chatId: "upload-chat", relativePath: file.url },
      }), expect.any(AbortSignal));
      expect(container.querySelector("iframe")?.src).toBe("https://docs.test/s/p1");
      expect(readViewerResourceDocument).not.toHaveBeenCalled();
      expect(downloadViewerTarget).not.toHaveBeenCalled();
    });
  });

  it("offers an online preview and routes all three working buttons to the selected file", async () => {
    await render();
    const buttons = Array.from(container.querySelectorAll("button"));
    expect(buttons.map((button) => button.textContent)).toEqual([
      "在线预览", "用默认应用打开", "下载", "在 Finder 中显示",
    ]);
    expect(buttons[0].disabled).toBe(true);
    expect(container.textContent).toContain("36.8 kB");
    expect(getDesktopDocumentOpenOptions).not.toHaveBeenCalled();
    expect(openDesktopDocumentInLocalApp).not.toHaveBeenCalled();
    expect(buttons[0].parentElement?.parentElement).toBe(buttons[1].parentElement);
    expect(buttons[2].parentElement).toBe(buttons[3].parentElement);
    await act(async () => buttons[2].click());
    expect(downloadViewerTarget).toHaveBeenCalledWith(target, { chatId: "chat-1", teamChat: false });
    for (const [index, action] of [[3, "reveal"], [1, "open-default"]] as const) {
      await act(async () => buttons[index].click());
      expect(openStandaloneViewerTarget).toHaveBeenLastCalledWith(action, target, { chatId: "chat-1", teamChat: false }, capabilities);
    }
  });

  it.each(["docx", "pptx", "xlsx"])("keeps the original %s panel when its host opens preview in a separate tab", async (extension) => {
    const onOpenOnlinePreview = jest.fn();
    const officeTarget: ViewerTarget = { ...target, name: `report.${extension}`, url: `artifacts/report.${extension}`, downloadUrl: `artifacts/report.${extension}` };
    const result = { previewId: "p1", sourceRevision: "r1", openMode: "iframe", url: "https://docs.test/s/p1", expiresAt: Date.now() + 86400000 };
    jest.mocked(getDocumentPreviewCapabilities).mockResolvedValueOnce({ data: {
      enabled: true, supportedExtensions: [extension], maxFileBytes: 52428800, openMode: "iframe",
    } } as never);
    jest.mocked(prepareDocumentPreview).mockResolvedValueOnce({ data: result } as never);
    await act(async () => root.render(React.createElement(I18nProvider, { locale: "zh-CN", persistLocale: false },
      React.createElement(ContentViewerPanel, { target: officeTarget, onOpenOnlinePreview }))));
    const button = Array.from(container.querySelectorAll("button")).find((item) => item.textContent === "在线预览");
    await act(async () => button!.click());
    expect(onOpenOnlinePreview).toHaveBeenCalledWith(expect.objectContaining({ target: officeTarget, chatId: "chat-1", result }));
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.textContent).toContain(`report.${extension}`);
    expect(container.textContent).toContain("在 Finder 中显示");
  });

  it("reloads metadata once per refresh and uses a fresh media cache lease", async () => {
    await render();
    jest.mocked(readViewerResourceMetadata).mockResolvedValue({ documentKind: "document-office", sizeBytes: 41000 } as never);
    await render(1);
    expect(readViewerResourceMetadata).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("41 kB");
    expect(jest.mocked(useAuthenticatedResourceUrl).mock.calls.at(-1)![2]!.refreshKey).toBeTruthy();
    await render(1);
    expect(readViewerResourceMetadata).toHaveBeenCalledTimes(2);
  });

  describe.each(["audio", "video"] as const)("%s preview recovery", (kind) => {
    const extension = kind === "video" ? "mp4" : "mp3";
    const file: ViewerTarget = {
      type: "resource", name: `recording.${extension}`,
      url: `artifacts/recording.${extension}`, downloadUrl: `artifacts/recording.${extension}`,
      contentKind: kind,
    };
    const failure = kind === "video" ? "视频加载失败，请下载查看。" : "音频加载失败，请下载查看。";
    const media = () => container.querySelector<HTMLMediaElement>(kind)!;
    const setError = (element: HTMLMediaElement, error: { code: number } | null) => {
      Object.defineProperty(element, "error", { configurable: true, value: error });
    };
    async function fail() {
      const element = media();
      setError(element, { code: 3 });
      await act(async () => element.dispatchEvent(new Event("error")));
      expect(container.textContent).toContain(failure);
      return element;
    }
    beforeEach(() => {
      jest.mocked(readViewerResourceMetadata).mockResolvedValue({ documentKind: `document-${kind}` } as never);
      jest.mocked(useAuthenticatedResourceUrl).mockReturnValue({ url: "blob:recording-1", loading: false, error: null });
    });

    it.each(["loadstart", "loadeddata", "canplay", "playing"])("clears the previous failure on recovered %s", async (event) => {
      await render(0, file);
      const element = await fail();
      setError(element, null);
      await act(async () => element.dispatchEvent(new Event(event)));
      expect(container.textContent).not.toContain(failure);
      expect(media()).toBe(element);
      expect(downloadViewerTarget).not.toHaveBeenCalled();
      await fail();
    });

    it("keeps a real failure visible through unrelated renders and stale readiness events", async () => {
      await render(0, file);
      const element = await fail();
      await render(0, file);
      await act(async () => element.dispatchEvent(new Event("canplay")));
      expect(container.textContent).toContain(failure);
    });

    it("ignores an error event when the media element has no current failure", async () => {
      await render(0, file);
      setError(media(), null);
      expect(media().error).toBeNull();
      await act(async () => media().dispatchEvent(new Event("error")));
      expect(container.textContent).not.toContain(failure);
    });

    it("does not carry a failure or late events into a fresh Blob for the same file", async () => {
      await render(0, file);
      const oldMedia = await fail();
      jest.mocked(useAuthenticatedResourceUrl).mockReturnValue({ url: "blob:recording-2", loading: false, error: null });
      await render(0, file);
      expect(media().getAttribute("src")).toBe("blob:recording-2");
      expect(container.textContent).not.toContain(failure);
      await act(async () => oldMedia.dispatchEvent(new Event("error")));
      expect(container.textContent).not.toContain(failure);
    });

    it("clears the failed attempt when the host refreshes the same file", async () => {
      await render(0, file);
      await fail();
      await render(1, file);
      expect(container.textContent).not.toContain(failure);
      expect(jest.mocked(useAuthenticatedResourceUrl).mock.calls.at(-1)![2]!.refreshKey).toBeTruthy();
    });

    it("clears a resource-fetch failure as soon as the current request recovers", async () => {
      jest.mocked(useAuthenticatedResourceUrl).mockReturnValue({ url: "", loading: false, error: new Error("Resource unavailable") });
      await render(0, file);
      expect(container.querySelector(".status-line")?.textContent).toBeTruthy();
      jest.mocked(useAuthenticatedResourceUrl).mockReturnValue({ url: "blob:recording-2", loading: false, error: null });
      await render(0, file);
      expect(media()).not.toBeNull();
      expect(container.querySelector(".status-line")).toBeNull();
    });
  });

  it("preserves unsaved text when refresh is cancelled and reloads only after confirmation", async () => {
    const file: ViewerTarget = { type: "file", agentKey: "coder", path: "draft.txt", name: "draft.txt", contentKind: "text" };
    jest.mocked(getAgentFile).mockResolvedValue({ data: {
      agentKey: "coder", requestedPath: "draft.txt", name: "draft.txt", contentKind: "text", documentKind: "document-text", content: "original", revision: "r1",
    } } as never);
    await render(0, file);
    const editor = () => jest.mocked(DocumentTextEditor).mock.calls.at(-1)![0];
    await act(async () => editor().onChange("unsaved edit"));
    const confirm = jest.spyOn(window, "confirm").mockReturnValue(false);
    await render(1, file);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(getAgentFile).toHaveBeenCalledTimes(1);
    expect(editor().value).toBe("unsaved edit");
    confirm.mockReturnValue(true);
    await render(2, file);
    expect(getAgentFile).toHaveBeenCalledTimes(2);
    expect(editor().value).toBe("original");
  });

  it("loads workspace image media via @workspace alias and agentKey instead of raw contentUrl", async () => {
    const file: ViewerTarget = {
      type: "file",
      agentKey: "cutej",
      path: "Users/like/Documents/231224004004.jpg",
      name: "231224004004.jpg",
      contentKind: "image",
    };
    jest.mocked(getAgentFile).mockResolvedValue({
      data: {
        agentKey: "cutej",
        requestedPath: "Users/like/Documents/231224004004.jpg",
        path: "Users/like/Documents/231224004004.jpg",
        name: "231224004004.jpg",
        contentKind: "binary",
        documentKind: "document-image",
        mimeType: "image/jpeg",
        contentUrl: "/api/file?agentKey=cutej&path=Users%2Flike%2FDocuments%2F231224004004.jpg&response=content",
      },
    } as never);
    jest.mocked(useAuthenticatedResourceUrl).mockClear();
    jest.mocked(useAuthenticatedResourceUrl).mockReturnValue({ url: "blob:ws-image", loading: false, error: null });

    await render(0, file);

    const calls = jest.mocked(useAuthenticatedResourceUrl).mock.calls;
    expect(calls.every(([url]) => !String(url || "").startsWith("/api/file"))).toBe(true);
    expect(calls.at(-1)).toEqual([
      "@workspace/Users/like/Documents/231224004004.jpg",
      "chat-1",
      expect.objectContaining({
        agentKey: "cutej",
        blobMimeTypeFallback: "image/jpeg",
      }),
    ]);
    expect(container.querySelector("img")?.getAttribute("src")).toBe("blob:ws-image");
  });
});
