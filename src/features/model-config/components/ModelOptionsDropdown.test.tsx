/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ConfigProvider } from "antd";
import { Simulate } from "react-dom/test-utils";
import { ModelOptionsDropdown } from "./ModelOptionsDropdown";
import { buildModelMenuItems } from "./ModelMenuPresenter";

jest.mock("@/shared/i18n", () => ({ useI18n: () => ({ t: (key: string) => key === "composer.addMenu.back" ? "Back" : key }) }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root;
let host: HTMLDivElement;
const select = jest.fn();
const refresh = jest.fn();
const openChange = jest.fn();
const items = () => buildModelMenuItems({
  models: [{ key: "a", name: "Model A" }, { key: "b", name: "Model B with a long provider name" }],
  reasoningEfforts: [{ key: "HIGH", label: "High" }, { key: "MEDIUM", label: "Medium" }],
  modelOverride: { key: "a", reasoningEffort: "HIGH" },
  modelListAction: { label: "Refresh models", onTrigger: refresh }, status: "loaded", t: key => key,
});
beforeEach(() => {
  jest.clearAllMocks();
  window.history.replaceState({}, "", "/mobile");
  window.matchMedia = jest.fn().mockImplementation(() => ({ matches: false, addListener: jest.fn(), removeListener: jest.fn() }));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); window.history.replaceState({}, "", "/"); });
async function open() {
  await act(async () => root.render(<ConfigProvider theme={{ token: { motion: false } }}>
    <ModelOptionsDropdown menu={{ items: items(), onClick: select }} onOpenChange={openChange} trigger={["click"]}>
      <button data-testid="model-trigger">Models</button>
    </ModelOptionsDropdown>
  </ConfigProvider>));
  await act(async () => host.querySelector<HTMLButtonElement>("button")!.click());
}
function item(text: string) {
  return [...document.querySelectorAll<HTMLElement>('button[role="menuitem"], .ant-dropdown-menu-submenu-title')].find(node => node.textContent?.includes(text))!;
}
function modelRow(text: string) {
  return [...document.querySelectorAll<HTMLElement>(".ant-dropdown-menu-item")]
    .filter(node => node.textContent?.includes(text))[0]!;
}
function menuItemRows() {
  return [...document.querySelectorAll<HTMLElement>(".ant-dropdown-menu-item")];
}
function backButton() {
  return [...document.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Back")!;
}
it("lists models directly with the settings rows under the header, navigating into them in the same pane", async () => {
  await open();
  // 表头下面是两个档位入口：label + 当前值 + chevron-right。
  expect(item("composer.query.reasoning.group").textContent).toContain("High");
  expect(item("composer.query.reasoning.group").querySelector('[data-material-icon="chevron_right"]')).not.toBeNull();
  expect(item("composer.query.serviceTier.group").textContent).toContain("Standard");
  expect(document.querySelector(".ant-menu-submenu-popup")).toBeNull();
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Refresh models"]')!.click());
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(select).not.toHaveBeenCalled();
  await act(async () => item("composer.query.reasoning.group").click());
  expect(select).not.toHaveBeenCalled();
  expect(backButton()).toBeDefined();
  expect(item("High")).toBeDefined();
  await act(async () => backButton().click());
  expect(item("Model B")).toBeDefined();
  await act(async () => item("Model B").click());
  expect(select).toHaveBeenCalledWith(expect.objectContaining({ key: "model:b" }));
  expect(openChange).toHaveBeenLastCalledWith(false, { source: "menu" });
});
it("renders the mobile model pane inside the shared headerless bottom sheet", async () => {
  await open();
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  expect(dialog).not.toBeNull();
  // 面板本身不画标题栏：关闭靠遮罩、Esc 与下拉手势。
  expect(document.querySelector(".ant-drawer-header")).toBeNull();
  expect(document.querySelector(".ant-drawer-title")).toBeNull();
  const labelledBy = dialog.getAttribute("aria-labelledby");
  expect(labelledBy).toBeTruthy();
  expect(document.getElementById(labelledBy!)?.textContent).toBe("composer.query.model.title");
});

it("selects reasoning inside the settings submenu", async () => {
  await open();
  await act(async () => item("composer.query.reasoning.group").click());
  await act(async () => item("Medium").click());
  expect(select).toHaveBeenCalledWith(expect.objectContaining({ key: "reasoning:MEDIUM" }));
});
it("keeps every model selectable on desktop with a check on the current one", async () => {
  window.history.replaceState({}, "", "/");
  await open();
  const titles = [...document.querySelectorAll<HTMLElement>(".ant-dropdown-menu-submenu-title")];
  expect(titles).toHaveLength(2);
  expect(titles[0]?.textContent).toContain("composer.query.reasoning.group");
  expect(titles[1]?.textContent).toContain("composer.query.serviceTier.group");
  expect(titles[0]?.querySelector(".ant-dropdown-menu-submenu-arrow")).not.toBeNull();
  expect(modelRow("Model A").querySelector('[data-material-icon="check"]')).not.toBeNull();
  expect(modelRow("Model B").querySelector('[data-material-icon="check"]')).toBeNull();
  expect(document.querySelector(".ant-menu")).toBeNull();
  await act(async () => modelRow("Model B").click());
  expect(select).toHaveBeenLastCalledWith(expect.objectContaining({ key: "model:b" }));
});
it("opens reasoning and speed mode by hovering the rows under the header", async () => {
  window.history.replaceState({}, "", "/");
  await open();
  // 二级内容只在 hover 档位入口之后渲染。
  expect(menuItemRows().some(node => node.textContent?.includes("High"))).toBe(false);
  const reasoningTitle = document.querySelector<HTMLElement>(".ant-dropdown-menu-submenu-title")!;
  await act(async () => {
    Simulate.mouseEnter(reasoningTitle);
    await new Promise(resolve => setTimeout(resolve, 300));
  });
  expect(reasoningTitle.getAttribute("aria-expanded")).toBe("true");
  await act(async () => [...menuItemRows()]
    .find(node => node.textContent?.includes("High"))!.click());
  expect(select).toHaveBeenLastCalledWith(expect.objectContaining({ key: "reasoning:HIGH" }));
});
it("opens speed mode by hovering its row under the header too", async () => {
  window.history.replaceState({}, "", "/");
  await open();
  expect(menuItemRows().some(node => node.textContent?.includes("Standard"))).toBe(false);
  const titles = [...document.querySelectorAll<HTMLElement>(".ant-dropdown-menu-submenu-title")];
  await act(async () => {
    Simulate.mouseEnter(titles[1]);
    await new Promise(resolve => setTimeout(resolve, 300));
  });
  expect(titles[1]?.getAttribute("aria-expanded")).toBe("true");
  const tierOption = menuItemRows().find(node => node.textContent?.includes("Standard"))!;
  expect(tierOption).toBeDefined();
  await act(async () => tierOption.click());
  expect(select).toHaveBeenLastCalledWith(expect.objectContaining({ key: "serviceTier:STANDARD" }));
});
