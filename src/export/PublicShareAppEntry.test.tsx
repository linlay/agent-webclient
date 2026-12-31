/** @jest-environment jsdom */

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PublicShareAppEntry } from "./PublicShareAppEntry";
import defaultIcon from "./brand-icons/assistant-default.svg";
import type { PublicShareBrand } from "./publicShareBrand";

const brand: PublicShareBrand = {
  id: "sample-a",
  productName: "Sample A",
  openUrl: "sample-a://open",
  downloadPageUrl: "https://example.test/download",
};

let host: HTMLDivElement;
let root: Root;

function setVisibility(value: DocumentVisibilityState): void {
  Object.defineProperty(document, "visibilityState", { configurable: true, value });
}

function renderEntry(value: PublicShareBrand = brand): void {
  act(() => root.render(<PublicShareAppEntry brand={value} sharePath="/share/share_1" hasAttachments locale="zh-CN" />));
}

function clickAppEntry(): void {
  const entry = host.querySelector<HTMLAnchorElement>('a[href^="sample-a://chat?share="]')!;
  entry.addEventListener("click", (event) => event.preventDefault(), { capture: true, once: true });
  act(() => entry.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));
}

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});

beforeEach(() => {
  jest.useFakeTimers();
  setVisibility("visible");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.style.overflow = "";
  jest.useRealTimers();
});

it("falls back only once for both the entry and dialog", () => {
  const runtime = document.createElement("script");
  runtime.id = "conversation-export-runtime";
  runtime.src = "http://127.0.0.1:11959/assets/conversation-export/dev/runtime.js";
  document.head.append(runtime);
  try {
    renderEntry();
    clickAppEntry();
    const icons = host.querySelectorAll("img");
    expect(icons).toHaveLength(2);
    for (const icon of icons) {
      expect(icon.src).toBe("http://127.0.0.1:11959/assets/conversation-export/brand/sample-a/icon.png");
      const setter = jest.spyOn(icon, "src", "set");
      act(() => { icon.dispatchEvent(new Event("error")); icon.dispatchEvent(new Event("error")); });
      expect(icon.getAttribute("src")).toBe(defaultIcon);
      expect(setter).toHaveBeenCalledTimes(1);
      setter.mockRestore();
    }
  } finally { runtime.remove(); }
});

it("shows a stable opening prompt immediately without inferring launch failure", () => {
  renderEntry();
  clickAppEntry();

  const dialog = host.querySelector('[role="dialog"]');
  expect(dialog?.textContent).toContain("正在打开 Sample A");
  expect(dialog?.textContent).toContain("若未安装，可点击「前往下载」。");
  const download = host.querySelector<HTMLAnchorElement>('a[href="https://example.test/download"]')!;
  expect(download.textContent).toBe("前往下载");
  expect(download.target).toBe("_blank");
  expect(download.rel).toBe("noopener noreferrer");

  act(() => jest.advanceTimersByTime(2_000));
  expect(host.querySelector('[role="dialog"]')?.textContent).toBe(dialog?.textContent);
});

it("keeps the prompt open when Chrome's external-app confirmation blurs the page", () => {
  renderEntry();
  clickAppEntry();
  act(() => window.dispatchEvent(new Event("blur")));
  expect(host.querySelector('[role="dialog"]')?.textContent).toContain("正在打开 Sample A");
});

it.each(["visibilitychange", "pagehide"])("closes the prompt when the page leaves through %s", (eventName) => {
  renderEntry();
  clickAppEntry();
  if (eventName === "visibilitychange") setVisibility("hidden");
  act(() => (eventName === "pagehide" ? window : document).dispatchEvent(new Event(eventName)));

  expect(host.querySelector('[role="dialog"]')).toBeNull();
  act(() => jest.advanceTimersByTime(2_000));
  expect(host.querySelector('[role="dialog"]')).toBeNull();
});

it("closes through Escape and after the explicit download action", () => {
  renderEntry();
  const trigger = host.querySelector<HTMLAnchorElement>('a[href^="sample-a://chat?share="]')!;
  const restoreFocus = jest.spyOn(trigger, "focus");
  clickAppEntry();
  expect(host.querySelector('[data-share-scroll-lock]')).not.toBeNull();
  act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  expect(host.querySelector('[data-share-scroll-lock]')).toBeNull();
  act(() => jest.runOnlyPendingTimers());
  expect(restoreFocus).toHaveBeenCalledWith({ preventScroll: true });

  clickAppEntry();
  const download = host.querySelector<HTMLAnchorElement>('a[href="https://example.test/download"]')!;
  download.addEventListener("click", (event) => event.preventDefault(), { capture: true, once: true });
  act(() => download.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));
  expect(host.querySelector('[role="dialog"]')).toBeNull();
});

it("keeps the original direct app link behavior when no download page is configured", () => {
  renderEntry({ id: "sample-a", productName: "Sample A", openUrl: "sample-a://open" });
  clickAppEntry();
  act(() => jest.advanceTimersByTime(2_000));
  expect(host.querySelector('[role="dialog"]')).toBeNull();
});

it("lets a reader opt out without opening the app or persisting the choice", () => {
  renderEntry();
  const checkbox = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  const link = host.querySelector("a")!;
  expect(checkbox.checked).toBe(true);
  expect(checkbox.closest("a")).toBeNull();
  expect(link.href).toBe("sample-a://chat?share=" + encodeURIComponent(window.location.origin + "/share/share_1"));
  expect(host.textContent).toContain("仅带文字，图片和文件不会带入");
  act(() => checkbox.click());
  expect(link.href).toBe(brand.openUrl);
  expect(link.textContent).toContain("打开 Sample A");
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  act(() => root.render(null));
  renderEntry();
  expect(host.querySelector<HTMLInputElement>("input")?.checked).toBe(true);
});
