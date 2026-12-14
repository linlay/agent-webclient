/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { HOST_FILE_LINK_GLOBAL, type HostFileLinkBridge } from "@/shared/contracts/generated/agentWebclientBridge";
import { getAgentFile } from "@/shared/data";
import { parseWorkspaceFileHref } from "@/shared/ui/markdownWorkspaceLinks";
import { useOpenTarget } from "./useOpenTarget";

const mockDispatch = jest.fn();
const mockPanel = { openDescriptor: jest.fn() };
const mockError = jest.fn();
const mockState = {
  chatId: "active", currentRunAgentKey: "active-agent", chatAgentById: new Map(), chats: [],
  currentAgent: { key: "active-agent", mode: "TEAM" },
  agents: [{ key: "team", mode: "TEAM" }], artifacts: [],
};
jest.mock("@/app/state/AppContext", () => ({
  useAppDispatch: () => mockDispatch, useAppState: () => mockState,
}));
jest.mock("@/features/transport/components/RealtimeTransportProvider", () => ({
  useOptionalWorkPanelTransport: () => mockPanel,
}));
jest.mock("@/shared/data", () => ({ ...jest.requireActual("@/shared/data"), getAgentFile: jest.fn() }));
jest.mock("@/shared/ui/useAppMessage", () => ({ useAppMessage: () => ({ error: mockError }) }));
jest.mock("@/shared/i18n", () => ({ useI18n: () => ({
  t: (key: string, values: { detail: string }) => [key, values.detail],
}) }));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const host = window as Window & { [HOST_FILE_LINK_GLOBAL]?: Partial<HostFileLinkBridge> };
const originalBridge = host[HOST_FILE_LINK_GLOBAL];
const originalConfig = globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__;
const open = jest.fn();
const readFile = jest.mocked(getAgentFile);
let root: Root;
let openTarget: ReturnType<typeof useOpenTarget>;
function Probe() {
  openTarget = useOpenTarget();
  return null;
}

function file(href = "/work/report.md:12", agentKey = "demo", chatId = "history") {
  const link = parseWorkspaceFileHref(href)!;
  return { version: 1, kind: "file", agentKey, path: link.filePath, line: link.line, toggle: true,
    chatLink: { chatId, href } } as const;
}

beforeEach(() => {
  jest.clearAllMocks();
  globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { DESKTOP_APP: true, BACKEND_MODE: "platform" };
  host[HOST_FILE_LINK_GLOBAL] = { open: open.mockResolvedValue(true) };
  readFile.mockResolvedValue({ data: { path: "docs/report.md" } } as Awaited<ReturnType<typeof getAgentFile>>);
  mockPanel.openDescriptor.mockResolvedValue(undefined);
  root = createRoot(document.createElement("div"));
  act(() => root.render(<Probe />));
});
afterEach(() => {
  act(() => root.unmount());
  globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = originalConfig;
  if (originalBridge) host[HOST_FILE_LINK_GLOBAL] = originalBridge;
  else delete host[HOST_FILE_LINK_GLOBAL];
});

it.each(["/work/report.md:12:3", "C:\\work\\report.md:12", "d:/work/report.md"])(
  "offers the original click to Desktop synchronously and stops when accepted: %s", async href => {
    await act(async () => {
      expect(openTarget(file(href))).toBe(true);
      expect(open).toHaveBeenCalledWith(href, "history", "demo");
    });
    expect(open).toHaveBeenCalledTimes(1);
    expect(readFile).not.toHaveBeenCalled();
    expect(mockPanel.openDescriptor).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
  },
);

it.each([
  { name: "Desktop declines", intent: file(), declined: true },
  { name: "missing bridge", intent: file(), bridge: "missing" },
  { name: "missing method", intent: file(), bridge: "empty" },
  { name: "Gateway", intent: file(), gateway: true },
  { name: "document preview", intent: { ...file(), chatLink: undefined } },
  { name: "file URL", intent: file("file:///work/report.md:12") },
  { name: "team in directory", intent: file(undefined, "team") },
  { name: "current team", intent: file(undefined, "active-agent", "active") },
  { name: "remote", intent: file(undefined, "~2~demo", "~2~chat") },
  { name: "no chat", intent: file(undefined, "demo", "") },
  { name: "no explicit agent", intent: file(undefined, "", "active") },
])("opens the Workspace path once without click metadata ($name)", async ({ intent, declined, bridge, gateway }) => {
  if (declined) open.mockResolvedValueOnce(false);
  if (bridge === "missing") delete host[HOST_FILE_LINK_GLOBAL];
  if (bridge === "empty") host[HOST_FILE_LINK_GLOBAL] = {};
  if (gateway) globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { DESKTOP_APP: true, BACKEND_MODE: "gateway" };
  await act(async () => { expect(openTarget(intent)).toBe(true); });
  const agentKey = intent.agentKey || "active-agent";
  expect(open).toHaveBeenCalledTimes(declined ? 1 : 0);
  expect(readFile).toHaveBeenCalledTimes(1);
  expect(readFile).toHaveBeenCalledWith({ agentKey, path: "/work/report.md" });
  expect(mockPanel.openDescriptor).toHaveBeenCalledTimes(1);
  expect(mockPanel.openDescriptor).toHaveBeenCalledWith({
    kind: "webclient", module: "file", title: "report.md", context: { agentKey, path: "docs/report.md" },
    route: "/file-viewer/" + agentKey + "?path=docs%2Freport.md&line=12",
  });
  expect(mockError).not.toHaveBeenCalled();
});

it("opens a workspace alias directly without resolving or invoking the bridge", () => {
  expect(openTarget(file("@workspace/docs/report.md:12"))).toBe(true);
  expect(mockPanel.openDescriptor).toHaveBeenCalledTimes(1);
  expect(readFile).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();
});

it("keeps the remote chat identity on resource links", () => {
  expect(openTarget({
    version: 1, kind: "resource", agentKey: "~2~demo", chatId: "~2~chat", file: "@chat/artifacts/report.md",
  })).toBe(true);
  expect(mockPanel.openDescriptor).toHaveBeenCalledTimes(1);
  expect(mockPanel.openDescriptor).toHaveBeenCalledWith(expect.objectContaining({
    module: "artifact", context: expect.objectContaining({ agentKey: "~2~demo", chatId: "~2~chat" }),
  }));
  expect(open).not.toHaveBeenCalled();
  expect(readFile).not.toHaveBeenCalled();
});

it("opens one browser sidebar after resolution", async () => {
  globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { DESKTOP_APP: false, BACKEND_MODE: "platform" };
  await act(async () => { expect(openTarget(file())).toBe(true); });
  expect(open).not.toHaveBeenCalled();
  expect(readFile).toHaveBeenCalledTimes(1);
  expect(mockDispatch).toHaveBeenCalledTimes(1);
  expect(mockDispatch).toHaveBeenCalledWith({
    type: "OPEN_RIGHT_SIDEBAR", tab: "viewer",
    viewerTarget: expect.objectContaining({ path: "docs/report.md", agentKey: "demo", line: 12 }),
  });
});

it.each(["throw", "reject", "workspace"])("reports one failure and stops (%s)", async reason => {
  const error = new Error("unavailable");
  if (reason === "throw") open.mockImplementationOnce(() => { throw error; });
  if (reason === "reject") open.mockRejectedValueOnce(error);
  if (reason === "workspace") {
    open.mockResolvedValueOnce(false);
    readFile.mockRejectedValueOnce(error);
  }
  await act(async () => { expect(openTarget(file())).toBe(true); });
  expect(open).toHaveBeenCalledTimes(1);
  expect(readFile).toHaveBeenCalledTimes(reason === "workspace" ? 1 : 0);
  expect(mockError).toHaveBeenCalledTimes(1);
  expect(mockError).toHaveBeenCalledWith(["markdown.link.resolveFailed", "unavailable"]);
  expect(mockPanel.openDescriptor).not.toHaveBeenCalled();
});
