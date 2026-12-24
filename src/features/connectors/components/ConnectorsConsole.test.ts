/** @jest-environment jsdom */
import React, { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { deleteConnector, ApiError, checkAdminConnector, getAdminConnectors, getAdminTools, getConnectorSkills, getConnectorSkillDetail, getConnectorAuthStatus, getConnectorDefinition, updateConnectorDefinition } from "@/shared/data";
import type { ConnectorSummary } from "@/shared/data";
import { I18nProvider } from "@/shared/i18n";
import { ConnectorsConsole } from "./ConnectorsConsole";

import { dataQueryCache } from "@/shared/data/query/serverState";
import { getConnectorOrder, putConnectorOrder } from "@/shared/data/api/routedClient";
let serverOrder: string[] = [];
jest.mock("@/shared/data/api/routedClient", () => ({
  ...jest.requireActual("@/shared/data/api/routedClient"),
  getConnectorOrder: jest.fn(), putConnectorOrder: jest.fn(),
}));
const push = { subscribe: jest.fn(() => jest.fn()) };
const blocker = { state: "unblocked" };
jest.mock("react-router-dom", () => ({ useBlocker: () => blocker, useNavigate: () => jest.fn() }));
jest.mock("@/features/transport/hooks/useRealtimeTransport", () => ({ usePushTransport: () => push }));
jest.mock("./ConnectorImportModal", () => ({ ConnectorImportModal: () => null }));
jest.mock("@/shared/ui/CodeEditor", () => ({
  CodeEditor: ({ value, disabled, onChange, options, language, path, theme }: import("@/shared/ui/CodeEditor").CodeEditorProps) => React.createElement("textarea", {
    value, readOnly: disabled, "aria-label": options?.ariaLabel,
    "data-language": language, "data-path": path, "data-theme": theme,
    onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => onChange?.(event.target.value),
  }),
}));
jest.mock("@/shared/data", () => ({
  ApiError: jest.requireActual("@/shared/data/api/http").ApiError,
  checkAdminConnector: jest.fn(), checkConnectorConnection: jest.fn(), getConnectorConnection: jest.fn(), prepareConnector: jest.fn(),
  getAgents: jest.fn(), getAdminAgentConnectors: jest.fn(),
  invalidateAgentDetail: jest.fn(), deleteConnector: jest.fn(), getAdminConnectors: jest.fn(), getAdminTools: jest.fn(), getConnectorDefinition: jest.fn(), updateConnectorDefinition: jest.fn(), importConnectorArchive: jest.fn(),
  getConnectorSkills: jest.fn(), getConnectorSkillDetail: jest.fn(),
  getConnectorAuthStatus: jest.fn(), startConnectorAuth: jest.fn(), cancelConnectorAuth: jest.fn(), logoutConnectorAuth: jest.fn(),
}));
const item: ConnectorSummary = { id: "demo", name: "Demo connector", version: "1.0", description: "Connector description", icon: "assets/icon.svg", type: "cli", authMode: "self", hasCli: true, hasMcp: true, hasBin: true, skills: [], mcp: [] };
let container: HTMLDivElement;
let root: Root;
const button = (text: string) => Array.from(container.querySelectorAll("button")).find(node => node.textContent?.replace(" •", "") === text)!;
const click = async (text: string) => { expect(button(text)).toBeDefined(); await act(async () => button(text).click()); };
const refreshList = async () => { await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="刷新列表"]')!.click()); };
const detail = () => container.querySelector('nav[aria-label="连接器详情"]')!.parentElement!;
const moreButton = (name: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="${name} 的更多操作"]`)!;
const openMore = async (name: string) => { expect(moreButton(name)).toBeDefined(); await act(async () => moreButton(name).click()); };
const menuItem = (text: string) => Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find(node => node.textContent?.includes(text))!;
const clickMenu = async (text: string) => { expect(menuItem(text)).toBeDefined(); await act(async () => menuItem(text).click()); };
function Harness({ locale = "zh-CN", mobile = false, initialId = "demo" }: { locale?: "zh-CN" | "en-US"; mobile?: boolean; initialId?: string }) {
  const [id, setId] = useState(initialId);
  return React.createElement(I18nProvider, { locale, persistLocale: false }, React.createElement(ConnectorsConsole, { routeId: id, onRouteIdChange: setId, mobile }));
}
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.resetAllMocks();
  dataQueryCache.clear();
  serverOrder = [];
  jest.mocked(getConnectorOrder).mockImplementation(async () => ({ code: 0, msg: "", data: { version: 1, order: [...serverOrder] } }));
  jest.mocked(putConnectorOrder).mockImplementation(async ({ id, pinned }) => {
    serverOrder = serverOrder.filter(id => id !== id);
    if (pinned) serverOrder.unshift(id);
    return { code: 0, msg: "", data: { version: 1, order: [...serverOrder] } };
  });
  push.subscribe.mockImplementation(() => jest.fn());
  jest.mocked(getAdminConnectors).mockResolvedValue({ code: 0, msg: "", data: { connectors: [item] } });
  jest.mocked(getAdminTools).mockResolvedValue({ code: 0, msg: "", data: [] });
  jest.mocked(getConnectorDefinition).mockImplementation(async target => ({ code: 0, msg: "", data: { ...target, sha256: "original", content: JSON.stringify(target.file === "connector.json" ? item : target.file === "mcp.json" ? { mcpServers: { main: { type: "http", url: "https://mcp.example" } } } : { auth: "configured-cli login" }) } }));
  jest.mocked(getConnectorAuthStatus).mockImplementation(async id => ({ code: 0, msg: "", data: {
    connectorId: id, sessionId: "", status: "unauthorized" } }));
  jest.mocked(getConnectorSkills).mockResolvedValue({ code: 0, msg: "", data: { connectorId: "demo", skills: [] } });
  container = document.createElement("div");
  container.className = "layout-mobile";
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); jest.restoreAllMocks(); });
const mount = async (locale: "zh-CN" | "en-US" = "zh-CN", mobile = false, initialId?: string) => { await act(async () => root.render(React.createElement(Harness, { locale, mobile, initialId }))); };

it("shows invalid package diagnostics without authorization checks and allows deletion", async () => {
  // Invalid admin entries have no validated manifest or capability metadata.
  const invalid = { id: "demo", name: "jira-cli", status: "invalid", error: "view.json: unexpected end of JSON input", canDelete: true, readOnly: false, builtin: false, skills: [] } as unknown as ConnectorSummary;
  jest.mocked(getAdminConnectors).mockResolvedValue({ code: 0, msg: "", data: { connectors: [invalid] } });
  await mount();
  expect(container.textContent).toContain("连接器校验失败");
  expect(container.textContent).toContain(invalid.error);
  expect(container.textContent).not.toContain("检查中");
  expect(container.querySelector('[aria-label="账号授权"]')).toBeNull();
  expect(getConnectorAuthStatus).not.toHaveBeenCalled();
  expect(getConnectorDefinition).not.toHaveBeenCalled();
  jest.spyOn(window, "confirm").mockReturnValue(true);
  jest.mocked(deleteConnector).mockResolvedValueOnce({ code: 0, msg: "", data: { id: "demo", deleted: true } });
  jest.mocked(getAdminConnectors).mockResolvedValue({ code: 0, msg: "", data: { connectors: [] } });
  await openMore("jira-cli");
  await clickMenu("删除");
  expect(deleteConnector).toHaveBeenCalledWith("demo");
  expect(container.querySelectorAll("aside strong")).toHaveLength(0);
});

it("keeps only save and a more action in the mobile tab bar", async () => {
  await mount("zh-CN", true);
  const save = container.querySelector<HTMLButtonElement>(
    'button[aria-label="保存"]',
  );
  const more = container.querySelector<HTMLButtonElement>(
    'button[aria-label="更多操作"]',
  );
  expect(save).not.toBeNull();
  expect(more).not.toBeNull();
  expect(save?.className).toContain("is-icon-only");
  expect(more?.className).toContain("is-icon-only");
  expect(save?.textContent?.trim()).toBe("");
  expect(more?.textContent?.trim()).toBe("");
  expect(container.querySelector('button[aria-label="检查"]')).toBeNull();
  expect(container.querySelector('button[aria-label="重新加载配置"]')).toBeNull();
});

it.each([false, true])("checks Liteploy in place from the detail actions (mobile=%s)", async mobile => {
  const liteploy = { ...item, id: "liteploy", name: "Liteploy", authMode: "oneid", hasMcp: false } satisfies ConnectorSummary;
  jest.mocked(getAdminConnectors).mockResolvedValue({ code: 0, msg: "", data: { connectors: [liteploy] } });
  jest.mocked(getConnectorDefinition).mockImplementation(async target => ({
    code: 0, msg: "", data: { ...target, sha256: "liteploy", content: JSON.stringify(target.file === "cli.json"
      ? { status: { darwin: '"$CONNECTOR_BIN_DIR/liteploy" config test', linux: '"$CONNECTOR_BIN_DIR/liteploy" config test' }, statusMatch: "^Server connection OK", versionCheck: { command: { darwin: "liteploy --version" } } }
      : liteploy) },
  }));
  let finish!: (response: Awaited<ReturnType<typeof checkAdminConnector>>) => void;
  jest.mocked(checkAdminConnector).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await mount("zh-CN", mobile, liteploy.id);
  if (mobile) {
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="更多操作"]')!.click());
  }
  const check = () => {
    const target = mobile
      ? Array.from(container.querySelectorAll<HTMLButtonElement>(".connectors-actions-row")).find(node => node.textContent === "检查")
      : container.querySelector<HTMLButtonElement>('button[aria-label="检查"]');
    expect(target).toBeInstanceOf(HTMLButtonElement);
    return target!.click();
  };
  await act(async () => check());
  const result = () => detail().querySelector('[aria-label="连接器检查结果"]')!;
  expect(result().textContent).toContain("检查中…");
  expect(checkAdminConnector).toHaveBeenCalledWith("liteploy", expect.any(AbortSignal));
  const data = { connectorId: "liteploy", authMode: liteploy.authMode, checks: [{ kind: "cli", code: "cli_passed", status: "passed" } as const], message: "private response text" };
  await act(async () => finish({ code: 0, msg: "", data }));
  expect(result().textContent).toContain("已运行连接器声明的 CLI 状态命令");
  expect(result().textContent).not.toContain(data.message);
  const api = jest.requireMock("@/shared/data");
  expect(api.checkConnectorConnection).not.toHaveBeenCalled();
  expect(api.prepareConnector).not.toHaveBeenCalled();
  expect(api.getAgents).not.toHaveBeenCalled();
  expect(api.getAdminAgentConnectors).not.toHaveBeenCalled();
  expect(mockOpenAssistant).not.toHaveBeenCalled();
  expect(window.location.pathname).toBe("/");
});

it("labels local-only checks separately from live checks", async () => {
  const connector = { ...item, authMode: "none", hasMcp: false } satisfies ConnectorSummary;
  jest.mocked(getAdminConnectors).mockResolvedValue({ code: 0, msg: "", data: { connectors: [connector] } });
  jest.mocked(checkAdminConnector).mockResolvedValueOnce({ code: 0, msg: "", data: {
    connectorId: item.id, authMode: connector.authMode, checks: [{ kind: "cli", code: "cli_local", status: "passed" }],
  } });
  await mount();
  await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="检查"]')!.click());
  const result = detail().querySelector('[aria-label="连接器检查结果"]')!;
  expect(result.querySelector('[role="status"]')?.textContent).toBe("本地校验通过");
  expect(result.querySelector("li")?.textContent).toContain("本地校验通过");
});

it("shows fresh OneID tool counts and replaces them with a safe, stage-specific failure when checked again", async () => {
  const connector = { ...item, type: "mcp", authMode: "oneid", hasCli: false, mcp: [{ serverKey: "main", status: "ready", toolCount: 6 }] } satisfies ConnectorSummary;
  jest.mocked(getAdminConnectors).mockResolvedValue({ code: 0, msg: "", data: { connectors: [connector] } });
  const data = { connectorId: item.id, authMode: connector.authMode };
  const target = { kind: "mcp", component: "main", transport: "http" } as const;
  const failure = { ...target, status: "failed", code: "permission_denied", httpStatus: 403, stage: "tools/list", message: "private diagnostic" } as const;
  jest.mocked(checkAdminConnector)
    .mockResolvedValueOnce({ code: 0, msg: "", data: { ...data, checks: [{ ...target, status: "passed", code: "mcp_passed", count: 3 }] } })
    .mockResolvedValueOnce({ code: 0, msg: "", data: { ...data, checks: [failure] } })
    .mockResolvedValueOnce({ code: 0, msg: "", data: { ...data, checks: [{ ...failure, code: "authorization_required", httpStatus: 401 }] } });
  await mount();
  const check = () => act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="检查"]')!.click());
  const result = () => detail().querySelector('[aria-label="连接器检查结果"]')!.textContent!;
  await check();
  expect(result()).toContain("MCP main (Streamable HTTP)");
  expect(result()).toContain("OneID");
  expect(result()).toContain("初始化");
  expect(result()).toContain("3 个工具");
  expect(result()).not.toContain("6 个工具");
  await check();
  expect(result()).toContain("获取工具列表");
  expect(result()).toContain("HTTP 403");
  expect(result()).toContain("权限");
  expect(result()).not.toContain(failure.message);
  expect(result()).not.toContain("3 个工具");
  await check();
  expect(result()).toContain("HTTP 401");
  expect(result()).toContain("OneID");
  expect(result()).toContain("桌面端重新登录");
  expect(checkAdminConnector).toHaveBeenCalledTimes(3);
});

it("cancels a pending check when switching connectors and ignores its late result", async () => {
  const oneid = { ...item, authMode: "oneid", hasMcp: false } satisfies ConnectorSummary;
  const next = { ...oneid, id: "next", name: "Next connector" };
  jest.mocked(getAdminConnectors).mockResolvedValue({ code: 0, msg: "", data: { connectors: [oneid, next] } });
  jest.mocked(getConnectorDefinition).mockImplementation(async target => ({
    code: 0, msg: "", data: { ...target, sha256: "saved", content: JSON.stringify(target.file === "cli.json" ? { status: { darwin: "demo status" } } : oneid) },
  }));
  let finish!: (response: Awaited<ReturnType<typeof checkAdminConnector>>) => void;
  jest.mocked(checkAdminConnector).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await mount("en-US");
  expect(container.querySelector('button[aria-label="Save"]')).not.toBeNull();
  await click("Check");
  const signal = jest.mocked(checkAdminConnector).mock.calls[0][1];
  await act(async () => Array.from(container.querySelectorAll<HTMLElement>("aside strong")).find(node => node.textContent === next.name)!.click());
  expect(signal?.aborted).toBe(true);
  await act(async () => finish({ code: 0, msg: "", data: { connectorId: oneid.id, authMode: oneid.authMode, checks: [{ kind: "cli", code: "cli_passed", status: "passed" }] } }));
  expect(container.querySelector('[aria-label="Connector check results"]')).toBeNull();
});

it("moves the connector list into a left drawer on mobile", async () => {
  await mount("zh-CN", true);
  const drawer = container.querySelector(".connectors-mobile-list-drawer");
  expect(drawer).not.toBeNull();
  expect(drawer?.querySelector("aside")).not.toBeNull();
  expect(drawer?.textContent).toContain("Demo connector");
});

it("loads the definition and authorization when an invalid package is repaired", async () => {
  jest.mocked(getAdminConnectors).mockResolvedValueOnce({ code: 0, msg: "", data: { connectors: [{ ...item, status: "invalid", error: "invalid view.json", canDelete: true }] } });
  await mount();
  expect(getConnectorDefinition).not.toHaveBeenCalled();
  expect(getConnectorAuthStatus).not.toHaveBeenCalled();
  await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  expect(getConnectorDefinition).toHaveBeenCalledTimes(1);
  expect(getConnectorAuthStatus).toHaveBeenCalledTimes(1);
  expect(container.textContent).not.toContain("连接器校验失败");
  expect(container.textContent).not.toContain("invalid view.json");
});

it("resolves canonical null CLI auth in both catalog rows and the selected overview", async () => {
  const connectors = [
    { ...item, authMode: "self", name: "企业微信" },
    { ...item, id: "tmeet", authMode: "self", name: "腾讯会议" },
  ];
  jest.mocked(getAdminConnectors).mockResolvedValue({ code: 0, msg: "", data: { connectors } });
  jest.mocked(getConnectorAuthStatus).mockImplementation(async id => ({ code: 0, msg: "", data: {
    connectorId: id, sessionId: "", status: id === item.id ? "authorized" : "setup_required",
  } }));
  await mount();
  expect(getConnectorAuthStatus).toHaveBeenCalledTimes(2);
  expect(container.querySelector("aside")?.textContent).toContain("已授权");
  expect(container.querySelector("aside")?.textContent).toContain("待准备依赖");
  expect(detail().querySelector('[aria-label="账号授权"]')?.textContent).toContain("已授权");
  expect(container.textContent).not.toContain("检查中");
  expect(container.textContent).not.toContain("正在获取授权状态");
});

it("uses overview as the single manifest editor and removes the redundant detail header", async () => {
  await mount();
  expect(detail().querySelector("header")).toBeNull();
  expect(detail().querySelector("h2")).toBeNull();
  expect(detail().querySelector<HTMLInputElement>("input:not([readonly])")?.value).toBe(item.name);
  expect(detail().querySelectorAll('[aria-label="基本信息"]')).toHaveLength(1);
  expect(button("connector.json")).toBeUndefined();
  await click("配置");
  expect(button("connector.json")).toBeUndefined();
  expect(button("mcp.json")).toBeDefined();
  expect(button("cli.json")).toBeDefined();
  expect(detail().querySelector('[aria-label="基本信息"]')).toBeNull();
  expect(detail().querySelector('[aria-label="账号授权"]')).toBeNull();
  await click("cli.json");
  expect(detail().querySelector<HTMLTextAreaElement>("textarea")?.value).toContain("configured-cli login");
  await click("概览");
  expect(detail().querySelector('[aria-label="基本信息"]')).not.toBeNull();
  expect(getConnectorAuthStatus).toHaveBeenCalledTimes(1);
});

it("updates only the selected MCP component default and preserves both types of tool overrides", async () => {
  const main = {
    type: "streamableHttp", url: "https://mcp.test", requestModelProof: true,
    tools: [{ name: "lookup", requestModelProof: false }],
    platform: { tools: [{ name: "submit", requires_model_proof: true }] },
  };
  const other = { type: "stdio", command: "demo" };
  const content = JSON.stringify({ mcpServers: { main, other } });
  jest.mocked(getConnectorDefinition).mockImplementation(async target => ({
    code: 0, msg: "", data: { ...target, sha256: "original", content: target.file === "mcp.json" ? content : JSON.stringify(item) },
  }));
  jest.mocked(updateConnectorDefinition).mockImplementation(async params => ({
    code: 0, msg: "", data: { ...params, sha256: "saved" },
  }));
  await mount();
  await click("配置");
  const switches = detail().querySelectorAll<HTMLButtonElement>('[role="switch"]');
  expect(Array.from(switches, node => node.getAttribute("aria-checked"))).toEqual(["true", "false"]);
  await act(async () => switches[0].click());
  await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="保存"]')!.click());
  const [saved] = jest.mocked(updateConnectorDefinition).mock.calls[0];
  expect(saved).toMatchObject({ file: "mcp.json", baseSha256: "original" });
  expect(JSON.parse(saved.content)).toEqual({ mcpServers: { main: { ...main, requestModelProof: false }, other } });
});

it("keeps an unsaved overview draft when switching to component configuration is canceled", async () => {
  await mount();
  await click("JSON 源码");
  const textarea = detail().querySelector<HTMLTextAreaElement>('textarea[aria-label="JSON 配置"]')!;
  const changed = JSON.stringify({ ...item, description: "Unsaved description" });
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, changed);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });
  jest.spyOn(window, "confirm").mockReturnValue(false);
  await click("配置");
  expect(window.confirm).toHaveBeenCalledTimes(1);
  expect(button("概览").getAttribute("aria-current")).toBe("page");
  expect(textarea.value).toBe(changed);
  expect(getConnectorDefinition).toHaveBeenCalledTimes(1);
  jest.mocked(window.confirm).mockReturnValue(true);
  await click("配置");
  expect(button("配置").getAttribute("aria-current")).toBe("page");
});

it("refreshes list authorization and MCP data without overwriting the manifest draft", async () => {
  await mount();
  const input = detail().querySelector<HTMLInputElement>("input:not([readonly])")!;
  const before = "Unsaved manifest name";
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, before);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  jest.mocked(getConnectorAuthStatus).mockResolvedValueOnce({ code: 0, msg: "", data: { connectorId: item.id, sessionId: "", status: "authorized" } });
  await refreshList();
  expect(container.querySelector("aside")?.textContent).toContain("已授权");
  expect(getAdminConnectors).toHaveBeenCalledTimes(3);
  expect(getAdminTools).not.toHaveBeenCalled();
  expect(getConnectorDefinition).toHaveBeenCalledTimes(1);
  expect(detail().querySelector<HTMLInputElement>("input:not([readonly])")?.value).toBe(before);
});

it("does not report installed connectors as missing when platform authentication fails", async () => {
  jest.mocked(getAdminConnectors).mockRejectedValueOnce(new ApiError("unauthorized", { status: 401 }));
  await mount();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("智能体平台身份认证失败");
  expect(container.textContent).not.toContain("找不到连接器");
  expect(container.textContent).not.toContain("已安装 0 个");
});

it("saves overview fields to connector.json with the current base hash", async () => {
  await mount();
  const name = detail().querySelector<HTMLInputElement>("input:not([readonly])")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "Renamed connector");
    name.dispatchEvent(new Event("input", { bubbles: true }));
  });
  jest.mocked(updateConnectorDefinition).mockImplementation(async params => ({ code: 0, msg: "", data: { ...params, sha256: "saved" } }));
  await click("保存");
  expect(updateConnectorDefinition).toHaveBeenCalledWith(expect.objectContaining({ id: "demo", file: "connector.json", baseSha256: "original", content: expect.stringContaining("Renamed connector") }));
  expect(JSON.parse(jest.mocked(updateConnectorDefinition).mock.calls[0][0].content).icon).toBe(item.icon);
  expect(button("概览").textContent).toBe("概览");
});

it("keeps built-in fields and the Monaco JSON source read-only", async () => {
  jest.mocked(getAdminConnectors).mockResolvedValue({ code: 0, msg: "", data: { connectors: [{ ...item, builtin: true, readOnly: true }] } });
  await mount();
  const basics = detail().querySelector('[aria-label="基本信息"]')!;
  const fields = Array.from(basics.querySelectorAll("input"));
  expect(fields.map(input => input.value)).toEqual([item.id, "CLI", "self", item.name, item.version]);
  expect(fields.every(input => input.readOnly)).toBe(true);
  expect(basics.querySelector("textarea")?.readOnly).toBe(true);
  expect(basics.textContent).toContain("只读");
  expect(basics.textContent).not.toContain("可在 JSON 源码中编辑");
  expect(button("保存")).toBeUndefined();
  expect(button("删除连接器")).toBeUndefined();
  await openMore("Demo connector");
  expect(menuItem("删除").getAttribute("aria-disabled")).toBe("true");
  await click("JSON 源码");
  const editor = basics.querySelector("textarea")!;
  expect(editor.value).toContain(item.id);
  expect(editor.readOnly).toBe(true);
  expect(editor.dataset.language).toBe("json");
  expect(editor.dataset.path).toBe("connector:///demo/connector.json");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(editor, "{}");
    editor.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await click("基本信息");
  expect(basics.querySelectorAll("input")[3].value).toBe(item.name);
  expect(updateConnectorDefinition).not.toHaveBeenCalled();
});

it("edits and saves CLI JSON through the Monaco editor without changing the file identity", async () => {
  await mount();
  await click("配置");
  await click("cli.json");
  const editor = detail().querySelector<HTMLTextAreaElement>('textarea[aria-label="JSON 配置"]')!;
  expect(editor.readOnly).toBe(false);
  expect(editor.dataset.language).toBe("json");
  expect(editor.dataset.path).toBe("connector:///demo/cli.json");
  const changed = JSON.stringify({ auth: "updated-cli login" }, null, 2);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(editor, changed);
    editor.dispatchEvent(new Event("input", { bubbles: true }));
  });
  jest.mocked(updateConnectorDefinition).mockImplementation(async params => ({ code: 0, msg: "", data: { ...params, sha256: "saved" } }));
  await click("保存");
  expect(updateConnectorDefinition).toHaveBeenCalledWith({ id: item.id, file: "cli.json", content: changed, baseSha256: "original" });
});


it("shows three tabs, moves component details into configuration, and keeps skill browsing read-only", async () => {
  const skill = { id: "demo-guide", displayName: "Demo Guide", description: "Read connector records", version: "2.0.0", path: "skills/demo-guide/SKILL.md", size: 120, updatedAt: 0 };
  jest.mocked(getAdminConnectors).mockResolvedValue({ code: 0, msg: "", data: { connectors: [{ ...item, skills: [skill.id], mcp: [{ serverKey: "demo", status: "unmounted", toolCount: 0 }] }] } });
  jest.mocked(getConnectorSkills).mockResolvedValue({ code: 0, msg: "", data: { connectorId: "demo", skills: [skill] } });
  jest.mocked(getConnectorSkillDetail).mockResolvedValue({ code: 0, msg: "", data: { connectorId: "demo", skill, content: "---\nname: demo-guide\ndescription: Read connector records\n---\n# Complete guide\nQuery records with the CLI.", sha256: "skill-hash" } });
  await mount();
  expect(detail().textContent).not.toContain("MCP 组件与工具");
  expect(getConnectorSkills).not.toHaveBeenCalled();
  await click("配置");
  expect(detail().textContent).toContain("MCP 组件与工具");
  expect(detail().textContent).toContain("未挂载");
  await click("技能1");
  expect(getConnectorSkills).toHaveBeenCalledWith("demo");
  expect(getConnectorSkillDetail).toHaveBeenCalledWith("demo", "demo-guide");
  expect(detail().textContent).toContain("Demo Guide");
  expect(detail().textContent).toContain("Read connector records");
  expect(detail().textContent).toContain("2.0.0");
  expect(detail().textContent).toContain("Complete guide");
  expect(button("保存")).toBeDefined();
  await click("源码");
  expect(detail().querySelector("pre")?.textContent).toContain("name: demo-guide");
});

it("preserves a manifest draft while inspecting the empty skills tab", async () => {
  await mount();
  const input = detail().querySelector<HTMLInputElement>("input:not([readonly])")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Draft name");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await click("技能0");
  expect(detail().textContent).toContain("此连接器未附带技能");
  await click("概览");
  expect(detail().querySelector<HTMLInputElement>("input:not([readonly])")?.value).toBe("Draft name");
  expect(getConnectorDefinition).toHaveBeenCalledTimes(1);
});

it("uses compact name/version and status/type rows without exposing the connector id in the list", async () => {
  await mount();
  const listItem = container.querySelector('aside button[aria-current="true"]')!;
  expect(listItem.querySelector("code")).toBeNull();
  const heading = listItem.querySelector("strong")!.parentElement!;
  expect(heading.querySelector("strong")?.textContent).toBe(item.name);
  expect(listItem.parentElement?.querySelector('button[aria-label="Demo connector 的更多操作"]')).toBeDefined();
  const footer = listItem.lastElementChild!;
  expect(heading.lastElementChild?.textContent).toBe("v1.0");
  expect(footer.firstElementChild?.textContent).toContain("未登录");
  expect(footer.children[1]?.textContent).toContain("CLIMCP");
  expect(container.querySelector('aside button[aria-label="新增连接器"]')?.getAttribute("title")).toBe("新增连接器");
  expect(container.textContent).not.toContain("可通过 ZIP 导入外部连接器");
});


it("checks unselected connectors independently while the list and configuration remain usable", async () => {
  const other = { ...item, id: "other", name: "Other connector" };
  jest.mocked(getAdminConnectors).mockResolvedValue({ code: 0, msg: "", data: { connectors: [item, other] } });
  let resolveSlow!: (value: any) => void;
  jest.mocked(getConnectorAuthStatus).mockImplementation(id => id === "demo" ? new Promise(resolve => { resolveSlow = resolve; }) : Promise.resolve({ code: 0, msg: "", data: {
    connectorId: id, sessionId: "", status: "authorized" } }));
  await mount();
  const rows = () => Array.from(container.querySelectorAll("aside button")).filter(node => node.querySelector("strong"));
  expect(rows()[0].textContent).toContain("检查中");
  expect(rows()[1].textContent).toContain("已授权");
  expect(container.textContent).not.toContain("尚未确认");
  expect(detail().querySelector<HTMLInputElement>("input:not([readonly])")?.value).toBe(item.name);
  await click("配置");
  expect(getConnectorAuthStatus).toHaveBeenCalledTimes(2);
  await act(async () => resolveSlow({ code: 0, msg: "", data: { connectorId: "demo", sessionId: "", status: "unauthorized" } }));
  expect(rows()[0].textContent).toContain("未登录");
  expect(rows()[1].textContent).toContain("已授权");
});

it("ignores click on already selected item without duplicating auth check or hiding its known status", async () => {
  await mount();
  const row = container.querySelector<HTMLButtonElement>('aside button[aria-current="true"]')!;
  let resolveCheck!: (value: any) => void;
  jest.mocked(getConnectorAuthStatus).mockImplementationOnce(() => new Promise(resolve => { resolveCheck = resolve; }));
  await act(async () => { row.click(); row.click(); });
  expect(getConnectorAuthStatus).toHaveBeenCalledTimes(1);
  expect(row.textContent).toContain("未登录");
  expect(row.textContent).not.toContain("尚未确认");
  expect(button("重新检查状态")).toBeUndefined();
  await refreshList();
  expect(getConnectorAuthStatus).toHaveBeenCalledTimes(2);
  await act(async () => resolveCheck({ code: 0, msg: "", data: { connectorId: "demo", sessionId: "", status: "authorized" } }));
  expect(row.textContent).toContain("已授权");
  expect(detail().querySelector('[role="status"]')?.textContent).toBe("已授权");
});

it("keeps the last known status on errors and shares retries between list and details", async () => {
  await mount();
  const row = container.querySelector<HTMLButtonElement>('aside button[aria-current="true"]')!;
  jest.mocked(getConnectorAuthStatus).mockRejectedValueOnce(new Error("network offline"));
  await refreshList();
  expect(row.textContent).toContain("未登录 · 检查失败");
  expect(detail().querySelector('[role="alert"]')?.textContent).toContain("network offline");
  await refreshList();
  expect(row.textContent).not.toContain("检查失败");
  expect(getConnectorAuthStatus).toHaveBeenCalledTimes(3);
});

it("aborts old checks and recreates observers correctly under StrictMode", async () => {
  const signals: AbortSignal[] = [];
  jest.mocked(getConnectorAuthStatus).mockImplementation((_id, signal) => {
    signals.push(signal!);
    return new Promise(() => {});
  });
  await act(async () => root.render(React.createElement(React.StrictMode, null, React.createElement(Harness))));
  expect(signals.filter(signal => !signal.aborted)).toHaveLength(1);
  await act(async () => root.render(null));
  expect(signals.every(signal => signal.aborted)).toBe(true);
});

it("pins a read-only connector without changing selection or discarding a draft, and restores on remount", async () => {
  const other = { ...item, id: "builtin.other", name: "Other connector", builtin: true, readOnly: true };
  jest.mocked(getAdminConnectors).mockResolvedValue({ code: 0, msg: "", data: { connectors: [item, other] } });
  await mount();
  const input = detail().querySelector<HTMLInputElement>("input:not([readonly])")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Unsaved name");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const names = () => Array.from(container.querySelectorAll("aside strong")).map(node => node.textContent);
  const rowNames = () => Array.from(container.querySelectorAll("aside button")).filter(node => node.querySelector("strong"));
  const rowPin = (name: string) => rowNames().find(node => node.querySelector("strong")?.textContent === name)?.querySelector('[data-material-icon="push_pin"]');
  await openMore("Other connector");
  await clickMenu("置顶");
  expect(putConnectorOrder).toHaveBeenLastCalledWith({ id: "builtin.other", pinned: true });
  expect(names()).toEqual(["Other connector", "Demo connector"]);
  expect(rowPin("Other connector")).not.toBeNull();
  expect(rowPin("Demo connector")).toBeNull();
  expect(container.querySelector('aside button[aria-current="true"] strong')?.textContent).toBe(item.name);
  expect(input.value).toBe("Unsaved name");
  expect(getConnectorDefinition).toHaveBeenCalledTimes(1);
  expect(container.querySelector("button button")).toBeNull();
  await act(async () => root.render(null));
  await mount();
  expect(names()[0]).toBe("Other connector");
  expect(rowPin("Other connector")).not.toBeNull();
  await openMore("Other connector");
  await clickMenu("取消置顶");
  expect(names()).toEqual(["Demo connector", "Other connector"]);
  expect(rowPin("Other connector")).toBeNull();
});

it("preserves connector order on save failure and reads remote pins when focused", async () => {
  const other = { ...item, id: "other", name: "Other connector" };
  jest.mocked(getAdminConnectors).mockResolvedValue({ code: 0, msg: "", data: { connectors: [item, other] } });
  await mount();
  jest.mocked(putConnectorOrder).mockRejectedValueOnce(new Error("offline"));
  await openMore("Other connector");
  await clickMenu("置顶");
  expect(container.querySelector("aside strong")?.textContent).toBe(item.name);
  expect(container.textContent).toContain("无法同步连接器置顶");
  serverOrder = ["other"];
  await act(async () => window.dispatchEvent(new Event("focus")));
  expect(container.querySelector("aside strong")?.textContent).toBe("Other connector");
  expect(container.textContent).not.toContain("无法同步连接器置顶");
});


it.each([
  { locale: "zh-CN" as const, more: "Demo connector 的更多操作", action: "删除", countText: "3 个智能体", detachText: "自动移除挂载" },
  { locale: "en-US" as const, more: "More actions for Demo connector", action: "Delete", countText: "3 Agents", detachText: "remove their mounts" },
])("briefly confirms the mount count and automatic detachment ($locale)", async ({ locale, more, action, countText, detachText }) => {
  jest.mocked(getAdminConnectors).mockResolvedValue({ code: 0, msg: "", data: { connectors: [{ ...item, mountedAgentCount: 3 }] } });
  await mount(locale);
  jest.spyOn(window, "confirm").mockReturnValue(false);
  const moreAction = container.querySelector<HTMLButtonElement>(`button[aria-label="${more}"]`);
  expect(moreAction).not.toBeNull();
  await act(async () => moreAction!.click());
  await clickMenu(action);
  expect(window.confirm).toHaveBeenCalledTimes(1);
  const prompt = jest.mocked(window.confirm).mock.calls[0][0];
  expect(prompt).toContain(item.name);
  expect(prompt).toContain(countText);
  expect(prompt).toContain(detachText);
  expect(prompt.length).toBeLessThan(150);
  expect(deleteConnector).not.toHaveBeenCalled();
});

it("confirms the package identity before deleting and leaves the list usable after deleting the last item", async () => {
  await mount();
  jest.spyOn(window, "confirm").mockReturnValue(false);
  await openMore("Demo connector");
  await clickMenu("删除");
  expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("Demo connector"));
  expect(deleteConnector).not.toHaveBeenCalled();
  jest.mocked(window.confirm).mockReturnValue(true);
  jest.mocked(deleteConnector).mockResolvedValueOnce({ code: 0, msg: "", data: { id: "demo", deleted: true } });
  jest.mocked(getAdminConnectors).mockResolvedValue({ code: 0, msg: "", data: { connectors: [] } });
  await openMore("Demo connector");
  await clickMenu("删除");
  expect(deleteConnector).toHaveBeenCalledWith("demo");
  expect(container.textContent).not.toContain("找不到连接器");
  expect(container.querySelectorAll("aside strong")).toHaveLength(0);
  expect(container.querySelector('button[aria-label="新增连接器"]')).not.toBeNull();
});

it("keeps a cleanup retry above the empty catalog and reports success only when cleanup completes", async () => {
  await mount();
  jest.spyOn(window, "confirm").mockReturnValue(true);
  jest.mocked(deleteConnector).mockRejectedValueOnce(new ApiError("state directory is busy", { status: 500, code: "connector_cleanup_pending" }));
  await openMore(item.name);
  await clickMenu("删除");
  const cleanupAlert = () => button("重试清理")?.closest('[role="alert"]');
  expect(cleanupAlert()?.textContent).toContain("本地状态清理未完成");
  expect(cleanupAlert()?.textContent).toContain(item.name);
  expect(cleanupAlert()?.textContent).toContain("state directory is busy");
  expect(document.body.textContent).not.toContain("连接器 demo 已删除");

  jest.mocked(getAdminConnectors).mockResolvedValue({ code: 0, msg: "", data: { connectors: [] } });
  await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="刷新列表"]')!.click());
  expect(container.querySelectorAll("aside strong")).toHaveLength(0);
  expect(cleanupAlert()?.textContent).toContain("本地状态清理未完成");
  jest.mocked(deleteConnector).mockRejectedValueOnce(new ApiError("cleanup remains blocked", { status: 500, code: "connector_cleanup_pending" }));
  await click("重试清理");
  expect(cleanupAlert()?.textContent).toContain("cleanup remains blocked");
  expect(document.body.textContent).not.toContain("连接器 demo 已删除");

  jest.mocked(deleteConnector).mockResolvedValueOnce({ code: 0, msg: "", data: { id: item.id, deleted: true } });
  await click("重试清理");
  expect(button("重试清理")).toBeUndefined();
  expect(container.textContent).not.toContain("本地状态清理未完成");
  expect(document.body.textContent).toContain("连接器 demo 已删除");
  expect(deleteConnector).toHaveBeenCalledTimes(3);
  expect(jest.mocked(deleteConnector).mock.calls.every(([id]) => id === item.id)).toBe(true);
  expect(window.confirm).toHaveBeenCalledTimes(1);
  expect(jest.requireMock("@/shared/data").startConnectorAuth).not.toHaveBeenCalled();
});

it.each([false, true])("displays blocking Agent names from an HTTP envelope (structured=%s)", async structured => {
  await mount();
  jest.spyOn(window, "confirm").mockReturnValue(true);
  jest.mocked(deleteConnector).mockRejectedValueOnce(jest.requireActual("@/shared/data/api/http").createPlatformApiError({
    code: 409, msg: "connector is still used by agents: researcher, coder",
    data: { error: { agentKeys: ["researcher", "coder"], ...(structured ? { code: "connector_in_use", message: "connector is still used by agents: researcher, coder", status: 409 } : {}) } },
  }, { status: 409, data: { error: { agentKeys: ["researcher", "coder"] } }, fallbackMessage: "HTTP 409" }));
  await openMore("Demo connector");
  await clickMenu("删除");
  expect(detail().querySelector('[role="alert"]')?.textContent).toContain("researcher, coder");
  expect(detail().textContent).toContain("请结束后重试");
  expect(container.querySelector("aside strong")?.textContent).toBe(item.name);
});

const mockOpenAssistant = jest.fn();
jest.mock("@/features/resource-assistant/hooks/useResourceAssistant", () => ({ useResourceAssistant: () => ({ open: mockOpenAssistant, opening: false }) }));

it("keeps the writable configuration and save action beside conversation editing", async () => {
  await mount();
  expect(button("保存")).toBeDefined();
  await openMore("Demo connector");
  await clickMenu("通过对话编辑");
  expect(mockOpenAssistant).toHaveBeenCalledWith({ kind: "connector", target: { id: "demo", name: "Demo connector" } });
  expect(updateConnectorDefinition).not.toHaveBeenCalled();
});

it.each([false, true])("shows native computer tools without requesting a removed definition (mobile=%s)", async mobile => {
  const nativeTools = ["computer_list_apps", "computer_get_app_state", "computer_act"];
  const computer: ConnectorSummary = {
    ...item, id: "builtin.computer-control", name: "Computer Control", type: "native", authMode: "none",
    builtin: true, readOnly: true, hasNative: true, hasCli: false, hasMcp: false, hasBin: false, mcp: [],
    skills: ["computer-control"], nativeTools,
    tools: nativeTools.map(key => ({ key, name: key, kind: "backend", sourceType: "native", sourceCategory: "platform" })),
  };
  jest.mocked(getAdminConnectors).mockResolvedValue({ code: 0, msg: "", data: { connectors: [computer] } });
  await mount("zh-CN", mobile, computer.id);
  expect(button("配置")).toBeUndefined();
  expect(detail().textContent?.match(/桌面客户端的主对话/g)).toHaveLength(1);
  for (const key of nativeTools) expect(detail().textContent).toContain(key);
  expect(getConnectorDefinition).toHaveBeenCalledTimes(1);
  expect(getConnectorDefinition).toHaveBeenCalledWith({ id: computer.id, file: "connector.json" });
  expect(detail().textContent).not.toContain("native.json");
});

it("resets native tool search when changing from Web Control to Computer Control", async () => {
  const native = (id: string, nativeTools: string[]): ConnectorSummary => ({
    ...item, id, name: id, type: "native", authMode: "none", builtin: true, readOnly: true,
    hasNative: true, hasCli: false, hasMcp: false, hasBin: false, mcp: [], nativeTools,
    tools: nativeTools.map(key => ({ key, name: key, kind: "backend", sourceType: "native", sourceCategory: "platform" })),
  });
  const web = native("builtin.web-control", ["surface_read", ...Array.from({ length: 8 }, (_, i) => "other_" + i)]);
  const computer = native("builtin.computer-control", ["computer_list_apps", "computer_get_app_state", "computer_act"]);
  jest.mocked(getAdminConnectors).mockResolvedValue({ code: 0, msg: "", data: { connectors: [web, computer] } });
  await mount("zh-CN", false, web.id);
  const input = detail().querySelector<HTMLInputElement>('input[aria-label="搜索工具名称或描述…"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "surface_read");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(detail().textContent).not.toContain("other_0");
  await act(async () => Array.from(container.querySelectorAll<HTMLElement>("aside strong")).find(node => node.textContent === computer.name)!.click());
  expect(detail().textContent).toContain("computer_list_apps");
  expect(detail().textContent).not.toContain("没有匹配的工具");
  expect(getConnectorDefinition).toHaveBeenLastCalledWith({ id: computer.id, file: "connector.json" });
});

it("no_auth list and detail consistently show no configuration required",async()=>{
 const desktop:ConnectorSummary={...item,type:"native",hasNative:true,hasCli:false,hasMcp:false,authMode:"none",builtin:true,readOnly:true};
 jest.mocked(getAdminConnectors).mockResolvedValue({code:0,msg:"",data:{connectors:[desktop]}});
 await act(async()=>root.render(React.createElement(Harness)));
 expect(container.textContent).toContain("无需配置");
 expect(container.textContent).not.toContain("检查中");
 expect(container.textContent).not.toContain("完成配置");
 expect(getConnectorAuthStatus).not.toHaveBeenCalled();
});
