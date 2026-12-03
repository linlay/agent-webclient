/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ApiError, cancelConnectorAuth, connectConnector, getConnectorAuthStatus, getConnectorConnection, logoutConnectorAuth, prepareConnector, startConnectorAuth } from "@/shared/data";
import type { ConnectorAuthSession, ConnectorSummary } from "@/shared/data";
import { message } from "antd";
import { I18nProvider } from "@/shared/i18n";
import { ConnectorAuthPanel } from "./ConnectorAuthPanel";
import { ConnectorComponents } from "./ConnectorComponents";

jest.mock("@/shared/data", () => ({
  ApiError: jest.requireActual("@/shared/data/api/http").ApiError,
  getConnectorAuthStatus: jest.fn(), startConnectorAuth: jest.fn(), cancelConnectorAuth: jest.fn(), logoutConnectorAuth: jest.fn(),
  getConnectorConnection: jest.fn(), connectConnector: jest.fn(), prepareConnector: jest.fn(),
}));
const item: ConnectorSummary = { id: "configured-cli", name: "Configured CLI", version: "1.0", type: "cli", authMode: "self", hasCli: true, hasMcp: false, hasBin: true, skills: [] };
const tokenItem: ConnectorSummary = { ...item, authMode: "token", tokenSchema: { fields: [{ key: "API_KEY", label: "API Key", type: "password", required: true }] } };
const onConfigure = jest.fn();
const onCredentialsChange = jest.fn();
const onStatusChange = jest.fn();
let root: Root;
let container: HTMLDivElement;
const response = (status: ConnectorAuthSession["status"], values: Partial<ConnectorAuthSession> = {}) => ({ code: 0, msg: "", data: { connectorId: item.id, sessionId: "session-1", expiresAt: new Date(Date.now() + 900_000).toISOString(), status, ...values } });
async function mount(connector = item, locale: "zh-CN" | "en-US" = "zh-CN") {
  await act(async () => root.render(React.createElement(I18nProvider, { locale, persistLocale: false }, React.createElement(React.Fragment, null,
    React.createElement(ConnectorAuthPanel, { key: `${connector.id}/${connector.authMode}`, item: connector, onConfigure, onCredentialsChange, onStatusChange }),
    React.createElement(ConnectorComponents, { item: connector, tools: [] }),
  ))));
}
const button = (text: string) => Array.from(container.querySelectorAll("button")).find(node => node.textContent === text)!;
const click = async (text: string) => { expect(button(text)).toBeDefined(); await act(async () => button(text).click()); };
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
  jest.resetAllMocks();
  jest.mocked(getConnectorAuthStatus).mockResolvedValue(response("unauthorized"));
  jest.mocked(startConnectorAuth).mockResolvedValue(response("pending", { authorizationUrl: "https://official.example/authorize?state=test" }));
  jest.mocked(cancelConnectorAuth).mockResolvedValue({ code: 0, msg: "", data: { id: item.id, status: "canceled" } });
  jest.mocked(logoutConnectorAuth).mockResolvedValue({ code: 0, msg: "", data: { id: item.id, status: "unauthorized" } });
  jest.mocked(getConnectorConnection).mockImplementation(async id => ({ code: 0, msg: "", data: { connectorId: id, configured: false, configurationRequired: true, readiness: "configuration_required", authentication: { connectorId: id, sessionId: "", status: "delegated", expiresAt: "" }, capabilities: { canConnect: true, canDisconnect: true, canCheck: true, authMode: "self", authBrowser: "system", hasCli: false, hasMcp: false } } }));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); jest.useRealTimers(); jest.restoreAllMocks(); });

it("shows CLI preparation independently of account authorization", async () => {
  jest.mocked(getConnectorConnection).mockResolvedValue({
    code: 0, msg: "", data: {
      connectorId: item.id, configured: false, configurationRequired: true, readiness: "configuration_required",
      authentication: response("unauthorized").data,
      capabilities: {
        canConnect: true, canDisconnect: true, canCheck: true, authMode: "self", authBrowser: "system",
        hasCli: true, hasMcp: false,
      },
      preparation: { connectorId: item.id, status: "ready" },
    },
  });
  await mount();
  expect(container.textContent).toContain("CLI 已就绪");
  expect(button("登录")).toBeDefined();
});

it.each(["pending", "failed", "canceled"] as const)("prepares a signed-out OneID CLI from %s in the overview", async initial => {
  let status: "pending" | "failed" | "canceled" | "preparing" | "ready" = initial;
  jest.mocked(getConnectorConnection).mockImplementation(async id => ({ code: 0, msg: "", data: {
    connectorId: id, configured: false, configurationRequired: true, readiness: "configuration_required",
    authentication: response("unauthorized").data, preparation: { connectorId: id, status },
    capabilities: { canConnect: true, canDisconnect: true, canCheck: true, authMode: "oneid", authBrowser: "system", hasCli: true, hasMcp: false },
  } }));
  jest.mocked(prepareConnector).mockImplementation(async id => {
    status = "preparing";
    return { code: 0, msg: "", data: { connectorId: id, status } };
  });
  await mount({ ...item, authMode: "oneid" });
  expect(prepareConnector).not.toHaveBeenCalled();
  await click(initial === "pending" ? "准备 CLI" : "重新准备 CLI");
  expect(container.textContent).toContain("正在准备 CLI");
  status = "ready";
  await act(async () => jest.advanceTimersByTime(2_000));
  expect(container.textContent).toContain("CLI 已就绪");
  expect(container.textContent).toContain("未登录");
  expect(button("准备 CLI")).toBeUndefined();
  expect(prepareConnector).toHaveBeenCalledTimes(1);
  expect(startConnectorAuth).not.toHaveBeenCalled();
});

it.each(["self"] as const)("offers a safe manual link for authMode=%s and only displays success after server confirmation", async mode => {
  const open = jest.spyOn(window, "open").mockReturnValue(null);
  await mount({ ...item, authMode: mode });
  await click("登录");
  expect(container.textContent).toContain("等待扫码 / 授权");
  const link = container.querySelector<HTMLAnchorElement>('a[target="_blank"]')!;
  expect(link.textContent).toContain("打开授权页面");
  expect(link.href).toBe("https://official.example/authorize?state=test");
  expect(link.rel).toBe("noopener noreferrer");
  expect(link.getAttribute("referrerpolicy")).toBe("no-referrer");
  expect(open).not.toHaveBeenCalled();
  expect(container.textContent).not.toContain("服务端已确认账号授权成功");
  jest.mocked(getConnectorAuthStatus).mockResolvedValueOnce(response("authorized"));
  await act(async () => jest.advanceTimersByTime(2_000));
  expect(container.querySelector("a")).toBeNull();
  expect(container.textContent).toContain("已授权");
  expect(button("退出登录")).toBeDefined();
  expect(onCredentialsChange).toHaveBeenCalledTimes(1);
});

it("cancels and retries within the existing detail panel", async () => {
  await mount();
  await click("登录");
  await click("取消登录");
  expect(container.textContent).toContain("已取消");
  expect(container.querySelector("a")).toBeNull();
  expect(cancelConnectorAuth).toHaveBeenCalledTimes(1);
  await click("重新登录");
  expect(startConnectorAuth).toHaveBeenCalledTimes(2);
  expect(container.querySelector("a")).not.toBeNull();
});

it("requires explicit deployment-wide logout confirmation and then displays signed out", async () => {
  jest.mocked(getConnectorAuthStatus).mockResolvedValueOnce(response("authorized"));
  await mount();
  await click("退出登录");
  expect(container.textContent).toContain("影响使用此账号的智能体");
  expect(logoutConnectorAuth).not.toHaveBeenCalled();
  await click("保留登录");
  expect(logoutConnectorAuth).not.toHaveBeenCalled();
  await click("退出登录");
  await click("确认退出登录");
  expect(logoutConnectorAuth).toHaveBeenCalledTimes(1);
  expect(container.textContent).toContain("未登录");
});

it("shows request failures and recovers after reopening the panel", async () => {
  jest.mocked(getConnectorAuthStatus).mockRejectedValueOnce(new ApiError("HTTP 404", { status: 404 }));
  await mount();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("Platform 已更新到支持连接器授权的版本");
  expect(button("登录")).toBeUndefined();
  expect(button("重新检查状态")).toBeUndefined();
  await act(async () => root.render(null));
  await mount();
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(button("登录")).toBeDefined();
});

it("blocks unsafe links and offers cancellation instead of navigating", async () => {
  jest.mocked(getConnectorAuthStatus).mockResolvedValueOnce(response("pending", { authorizationUrl: "javascript:alert(document.cookie)" }));
  await mount();
  expect(container.querySelector("a")).toBeNull();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("授权链接不安全");
  expect(button("取消登录")).toBeDefined();
});

it("shows a CLI device code and withholds the link when the CLI opens the browser", async () => {
  jest.mocked(getConnectorAuthStatus).mockResolvedValueOnce(response("pending", { userCode: "AB-12" }));
  await mount();
  expect(container.textContent).toContain("设备码：AB-12");
  expect(container.textContent).toContain("请在连接器打开的浏览器中完成登录");
  expect(container.querySelector("a")).toBeNull();
});

it("distinguishes MCP tool availability from OAuth login in English", async () => {
  const mcp: ConnectorSummary = { ...item, type: "mcp", authMode: "mcp", hasCli: false, hasMcp: true, mcp: [{ serverKey: "demo.main", status: "unavailable", toolCount: 0 }] };
  jest.mocked(getConnectorAuthStatus).mockResolvedValueOnce(response("authorized"));
  await mount(mcp, "en-US");
  expect(container.textContent).toContain("Authorized");
  expect(container.textContent).toContain("Unavailable");
  expect(container.textContent).toContain("same machine running Platform");
  expect(container.textContent).toContain("checked separately");
  expect(button("Sign out")).toBeDefined();
});

it("clears old token credentials before opening a separate form without editing definitions", async () => {
  await mount(tokenItem);
  await click("重新绑定");
  expect(container.textContent).toContain("先清除旧凭据");
  expect(logoutConnectorAuth).not.toHaveBeenCalled();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  await click("清除并继续");
  expect(logoutConnectorAuth).toHaveBeenCalledTimes(1);
  expect(onConfigure).not.toHaveBeenCalled();
  expect(document.querySelector('[role="dialog"] input[aria-label="API Key"]')).not.toBeNull();
  expect(getConnectorAuthStatus).toHaveBeenCalledTimes(1);
  expect(button("登录")).toBeUndefined();
});

it("keeps existing credentials when the user cancels reconnection confirmation", async () => {
  jest.mocked(getConnectorAuthStatus).mockResolvedValue(response("configured"));
  await mount(tokenItem);
  await click("重新绑定");
  await click("取消");
  expect(logoutConnectorAuth).not.toHaveBeenCalled();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(button("重新绑定")).toBeDefined();
});

it("waits for one successful clear response before opening an empty form", async () => {
  let finish!: (value: Awaited<ReturnType<typeof logoutConnectorAuth>>) => void;
  jest.mocked(logoutConnectorAuth).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  await mount(tokenItem);
  await click("重新绑定");
  await click("清除并继续");
  await click("清除并继续");
  expect(logoutConnectorAuth).toHaveBeenCalledTimes(1);
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(button("清除并继续").disabled).toBe(true);
  expect(button("重新检查状态")).toBeUndefined();
  await act(async () => finish({ code: 0, msg: "", data: { id: item.id, status: "unauthorized" } }));
  const field = document.querySelector<HTMLInputElement>('[role="dialog"] input[aria-label="API Key"]');
  expect(field).not.toBeNull();
  expect(field?.value).toBe("");
  expect(field?.disabled).toBe(false);
});

it.each(["zh-CN", "en-US"] as const)("blocks the form after a failed clear and allows a safe retry in %s", async locale => {
  jest.mocked(getConnectorAuthStatus).mockResolvedValue(response("configured"));
  jest.mocked(logoutConnectorAuth).mockRejectedValueOnce(new Error("echo synthetic-test-token"));
  await mount(tokenItem, locale);
  const rebind = locale === "zh-CN" ? "重新绑定" : "Reconnect";
  const clear = locale === "zh-CN" ? "清除并继续" : "Clear and continue";
  await click(rebind); await click(clear);
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(locale === "zh-CN" ? "未能确认旧凭据已清除" : "Could not confirm that the old credentials were cleared");
  expect(container.textContent).not.toContain("synthetic-test-token");
  await click(clear);
  expect(logoutConnectorAuth).toHaveBeenCalledTimes(2);
  expect(document.querySelector('[role="dialog"]')).not.toBeNull();
});

it("does not open a credential form after switching connectors while clearing", async () => {
  let finish!: (value: Awaited<ReturnType<typeof logoutConnectorAuth>>) => void;
  jest.mocked(logoutConnectorAuth).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  await mount(tokenItem);
  await click("重新绑定"); await click("清除并继续");
  jest.mocked(getConnectorAuthStatus).mockResolvedValue(response("unauthorized", { connectorId: "other" }));
  await mount({ ...tokenItem, id: "other" });
  await act(async () => finish({ code: 0, msg: "", data: { id: item.id, status: "unauthorized" } }));
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(button("重新绑定")).toBeDefined();
});

it.each([{ readOnly: true }, { builtin: true }])("does not offer credential mutation for read-only token connectors: %p", async restriction => {
  await mount({ ...item, authMode: "token", ...restriction });
  expect(button("重新绑定")).toBeUndefined();
  expect(button("配置连接凭据")).toBeUndefined();
  expect(logoutConnectorAuth).not.toHaveBeenCalled();
});

it("preserves working credentials when the connector cannot provide a valid replacement form", async () => {
  jest.mocked(getConnectorAuthStatus).mockResolvedValue(response("authorized"));
  await mount({ ...item, authMode: "token" });
  expect(button("重新绑定").disabled).toBe(true);
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("token-schema.json");
  await click("重新绑定");
  expect(logoutConnectorAuth).not.toHaveBeenCalled();
  expect(button("清除并继续")).toBeUndefined();
});
it("never renders raw token diagnostics which may echo private credentials", async () => {
  jest.mocked(getConnectorAuthStatus).mockResolvedValue(response("failed", { message: "echo synthetic-test-token" }));
  await mount({ ...item, authMode: "token" });
  expect(container.textContent).not.toContain("synthetic-test-token");
});

it("shows the none mode without querying authorization", async () => {
  await mount({ ...item, authMode: "none" });
  expect(container.textContent).toContain("此连接器无需认证");
  expect(getConnectorAuthStatus).not.toHaveBeenCalled();
  expect(button("登录")).toBeUndefined();
});

it.each(["zh-CN", "en-US"] as const)("displays delegated authentication without an endless spinner or login action in %s", async locale => {
  jest.mocked(getConnectorAuthStatus).mockResolvedValue(response("delegated"));
  await mount({ ...item, authMode: "self" }, locale);
  expect(container.textContent).toContain(locale === "zh-CN" ? "由连接器管理" : "Managed");
  expect(container.textContent).not.toContain(locale === "zh-CN" ? "检查中" : "Checking");
  expect(button(locale === "zh-CN" ? "登录" : "Sign in")).toBeUndefined();
  expect(button(locale === "zh-CN" ? "重新检查状态" : "Check status again")).toBeUndefined();
  expect(container.querySelector('[role="alert"]')).toBeNull();
});

it.each(["unauthorized", "authorized"] as const)("shows Desktop identity %s with automatic status guidance and no manual refresh", async status => {
  jest.mocked(getConnectorAuthStatus).mockResolvedValue(response(status));
  await mount({ ...item, authMode: "oneid" });
  expect(container.textContent).toContain(status === "authorized" ? "已授权" : "未登录");
  expect(container.textContent).toContain("请在 Desktop 中登录或退出");
  expect(button("登录")).toBeUndefined();
  expect(button("退出登录")).toBeUndefined();
  expect(container.textContent).toContain("此处会自动更新状态");
  expect(button("重新检查状态")).toBeUndefined();
  expect(getConnectorAuthStatus).toHaveBeenCalledTimes(1);
});

it.each(["self", "oneid"] as const)("restores confirmation from real configured state after disconnect without remounting authMode=%s", async mode => {
  const messageSuccess = jest.spyOn(message, "success").mockImplementation(() => () => {});
  const status = mode === "self" ? "delegated" : "authorized";
  let configured = false;
  jest.mocked(getConnectorAuthStatus).mockResolvedValue(response(status));
  jest.mocked(connectConnector).mockImplementation(async () => { configured = true; return response(status); });
  jest.mocked(getConnectorConnection).mockImplementation(async id => ({ code: 0, msg: "", data: { connectorId: id, configured, configurationRequired: true, readiness: configured ? "ready" : "configuration_required", authentication: response(status).data, capabilities: { canConnect: true, canDisconnect: true, canCheck: true, authMode: mode, authBrowser: "system", hasCli: false, hasMcp: false } } }));
  await mount({ ...item, authMode: mode });
  await click("确认连接");
  expect(button("确认连接")).toBeUndefined();
  expect(messageSuccess).toHaveBeenCalledWith("连接已确认");
  configured = false;
  await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  expect(button("确认连接")).toBeDefined();
  await click("确认连接"); expect(connectConnector).toHaveBeenCalledTimes(2);
});

it.each(["self", "oneid"] as const)("shows canonical authMode=%s check errors and recovers after reopening", async mode => {
  jest.mocked(getConnectorAuthStatus).mockRejectedValueOnce(new ApiError("unauthorized", { status: 401 }));
  await mount({ ...item, authMode: mode });
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("Platform 身份认证未通过");
  expect(container.textContent).not.toContain("正在获取授权状态");
  expect(button("重新检查状态")).toBeUndefined();
  await act(async () => root.render(null));
  await mount({ ...item, authMode: mode });
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(container.textContent).toContain("未登录");
});

it("removes expired links while retaining an explicit retry action", async () => {
  jest.mocked(getConnectorAuthStatus).mockResolvedValueOnce(response("pending", { authorizationUrl: "https://official.example/login", expiresAt: new Date(Date.now() + 1_000).toISOString() }));
  await mount();
  await act(async () => jest.advanceTimersByTime(1_000));
  expect(container.textContent).toContain("登录已过期");
  expect(container.querySelector("a")).toBeNull();
  expect(button("重新登录")).toBeDefined();
});

it.each(["zh-CN","en-US"] as const)("Desktop no_auth has no configuration workflow in %s",async locale=>{
 await mount({...item,id:"builtin.platform-control",type:"native",hasNative:true,hasCli:false,authMode:"none",builtin:true,readOnly:true},locale);
 expect(container.textContent).toContain(locale==="zh-CN"?"无需配置":"No configuration required");
 expect(container.textContent).not.toContain(locale==="zh-CN"?"检查中":"Checking");
 expect(container.querySelectorAll("button")).toHaveLength(0);
 await act(async()=>jest.advanceTimersByTime(90_000));
 expect(getConnectorAuthStatus).not.toHaveBeenCalled();
 expect(startConnectorAuth).not.toHaveBeenCalled();
 expect(logoutConnectorAuth).not.toHaveBeenCalled();
});
