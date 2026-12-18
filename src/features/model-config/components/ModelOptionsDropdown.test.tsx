/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ConfigProvider } from "antd";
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
  models: [
    { key: "a", name: "Model A", isVision: true },
    { key: "b", name: "Model B with a long provider name", isVision: false },
    { key: "c", name: "Model C" },
  ],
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
/** 移动端面板把每个可选行渲染成原生按钮，分组标题不是按钮。 */
function option(text: string) {
  return [...document.querySelectorAll<HTMLElement>('button[role="menuitem"]')].find(node => node.textContent?.includes(text))!;
}
function modelRow(text: string) {
  return [...document.querySelectorAll<HTMLElement>(".ant-dropdown-menu-item")]
    .filter(node => node.textContent?.includes(text))[0]!;
}
function menuItemRows() {
  return [...document.querySelectorAll<HTMLElement>(".ant-dropdown-menu-item")];
}
it.each(["/", "/mobile"])("marks only vision models next to their name on %s", async path => {
  window.history.replaceState({}, "", path);
  await open();
  const row = path === "/" ? modelRow : option;
  const icon = row("Model A").querySelector('[data-model-name] + [role="img"]');
  expect(icon?.getAttribute("aria-label")).toBe("composer.query.model.vision");
  expect(icon?.getAttribute("title")).toBeNull();
  await act(async () => {
    icon!.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
  });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 200)); });
  expect(document.querySelector('[role="tooltip"]')?.textContent).toContain("composer.query.model.vision");
  for (const model of ["Model B", "Model C"]) {
    expect(row(model).querySelector(".query-model-menu-vision")).toBeNull();
  }
});
it("lists reasoning, speed mode and models inline in the same pane", async () => {
  await open();
  // 分组标题和档位选项都在同一层：没有二级菜单，也没有返回按钮。
  expect(document.body.textContent).toContain("composer.query.reasoning.group");
  expect(document.body.textContent).toContain("composer.query.serviceTier.group");
  expect(document.querySelector('[aria-haspopup="menu"]')).toBeNull();
  expect([...document.querySelectorAll("button")].some(button => button.textContent === "Back")).toBe(false);
  // 智能与速度的选项都是分段选择里的选项，分组带行内标记供样式对齐。
  expect(option("High").className).toContain("query-model-chip");
  expect(option("High").className).toContain("is-selected");
  expect(option("Standard").className).toContain("query-model-chip");
  expect([...document.querySelectorAll('[role="group"]')].some(node => node.className.includes("query-model-settings-group"))).toBe(true);
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Refresh models"]')!.click());
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(select).not.toHaveBeenCalled();
  await act(async () => option("High").click());
  expect(select).toHaveBeenCalledWith(expect.objectContaining({ key: "reasoning:HIGH" }));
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

it("selects reasoning and speed mode directly from the mobile pane", async () => {
  await open();
  await act(async () => option("Medium").click());
  expect(select).toHaveBeenLastCalledWith(expect.objectContaining({ key: "reasoning:MEDIUM" }));
  // 选择后面板关闭；重新打开后速度同样直接可选，不需要再进一层。
  await act(async () => host.querySelector<HTMLButtonElement>("button")!.click());
  await act(async () => option("Standard").click());
  expect(select).toHaveBeenLastCalledWith(expect.objectContaining({ key: "serviceTier:STANDARD" }));
});
it("keeps every model selectable on desktop with current-row styling and no check icon", async () => {
  window.history.replaceState({}, "", "/");
  await open();
  // 模型分组表头在上，速度与智能两行档位在它下面。
  const titles = [...document.querySelectorAll<HTMLElement>(".ant-dropdown-menu-item-group-title")];
  expect(titles).toHaveLength(3);
  expect(titles[0]?.textContent).toContain("composer.query.model.group");
  expect(titles[1]?.textContent).toBe("composer.query.serviceTier.group");
  expect(titles[2]?.textContent).toBe("composer.query.reasoning.group");
  // 两行档位是独立分组，位于列表滚动区外，样式据此对齐 label 列并让选项靠右。
  const menuRoot = document.querySelector<HTMLElement>(".ant-dropdown-menu")!;
  expect(menuRoot.querySelectorAll(":scope > .query-model-settings-group")).toHaveLength(2);
  expect(menuRoot.firstElementChild?.classList.contains("query-model-list-group")).toBe(true);
  expect(document.querySelector(".query-model-list-group .query-model-settings-group")).toBeNull();
  expect(document.querySelector(".ant-dropdown-menu-submenu-title")).toBeNull();
  expect(document.querySelector(".ant-menu")).toBeNull();
  expect(modelRow("Model A").className).toContain("query-model-option");
  expect(modelRow("Model A").className).toContain("is-current");
  expect(modelRow("Model A").getAttribute("aria-current")).toBe("true");
  expect(modelRow("Model B").className).toContain("query-model-option");
  expect(modelRow("Model B").className).not.toContain("is-current");
  expect(modelRow("Model B").getAttribute("aria-current")).toBeNull();
  expect(modelRow("Model A").querySelector('[data-material-icon="check"]')).toBeNull();
  expect(modelRow("Model B").querySelector('[data-material-icon="check"]')).toBeNull();
  await act(async () => modelRow("Model B").click());
  expect(select).toHaveBeenLastCalledWith(expect.objectContaining({ key: "model:b" }));
});

it("marks the current model row without a check icon on mobile", async () => {
  await open();
  expect(option("Model A").className).toContain("query-model-option");
  expect(option("Model A").className).toContain("is-current");
  expect(option("Model A").getAttribute("aria-current")).toBe("true");
  expect(option("Model B").className).not.toContain("is-current");
  expect(option("Model A").querySelector('[data-material-icon="check"]')).toBeNull();
});
it("shows reasoning and speed mode without hovering a submenu on desktop", async () => {
  window.history.replaceState({}, "", "/");
  await open();
  const highRow = menuItemRows().find(node => node.textContent?.includes("High"))!;
  expect(highRow.className).toContain("query-model-chip");
  expect(highRow.className).toContain("is-selected");
  expect(menuItemRows().some(node => node.textContent?.includes("Standard"))).toBe(true);
  expect(document.querySelector(".ant-menu-submenu-popup")).toBeNull();
  await act(async () => menuItemRows().find(node => node.textContent?.includes("High"))!.click());
  expect(select).toHaveBeenLastCalledWith(expect.objectContaining({ key: "reasoning:HIGH" }));
});
it("selects speed mode from the first-level menu", async () => {
  window.history.replaceState({}, "", "/");
  await open();
  const tierOption = menuItemRows().find(node => node.textContent?.includes("Standard"))!;
  expect(tierOption).toBeDefined();
  await act(async () => tierOption.click());
  expect(select).toHaveBeenLastCalledWith(expect.objectContaining({ key: "serviceTier:STANDARD" }));
});
