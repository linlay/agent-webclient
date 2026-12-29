/** @jest-environment jsdom */
import fs from "node:fs";
import path from "node:path";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { SkinVisualContext } from "@/shared/ui/SkinVisual";
import { COMPOSER_SVG_PREFIX } from "@/shared/contracts/generated/agentWebclientBridge";
import { ComposerDecoration } from "./ComposerDecoration";

const source = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -32 800 64"><circle r="1"><animate attributeName="cy" values="-1;30" dur="3s"/></circle></svg>';
const svg = COMPOSER_SVG_PREFIX + btoa(source);
const still = COMPOSER_SVG_PREFIX + btoa(source.replace(/<animate[^>]+\/>/, ""));

test("optional art changes independently of the editor and respects page visibility and reduced motion", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const original = window.matchMedia;
  const preference = Object.assign(new EventTarget(), { matches: false });
  window.matchMedia = jest.fn().mockReturnValue(preference);
  const hidden = jest.spyOn(document, "hidden", "get").mockReturnValue(false);
  const element = document.createElement("div");
  const root = createRoot(element);
  const getAsset = jest.fn(async () => svg);
  const render = async (active: boolean) => {
    await act(async () => root.render(
      <SkinVisualContext.Provider value={{ identity: String(active), decorations: active ? ["composer.top"] : [], getAsset }}>
        <ComposerDecoration draftLength={0} /><textarea defaultValue="draft" />
      </SkinVisualContext.Provider>
    ));
  };
  try {
    await render(false);
    const editor = element.querySelector("textarea");
    expect(getAsset).not.toHaveBeenCalled();
    expect(element.querySelector("[data-composer-decoration]")).toBeNull();
    await render(true);
    expect(getAsset).toHaveBeenCalledTimes(1);
    expect(getAsset).toHaveBeenCalledWith("composer.top");
    const image = element.querySelector<HTMLElement>('[data-composer-decoration="composer.top"]')!;
    expect(image.style.backgroundImage).toContain(svg);
    expect(image.style.height).toBe("64px");
    expect(image.style.backgroundSize).toBe("800px 100%");
    expect(element.querySelector("svg")).toBeNull();
    act(() => { preference.matches = true; preference.dispatchEvent(new Event("change")); });
    expect(image.style.backgroundImage).toContain(still);
    act(() => { hidden.mockReturnValue(true); preference.matches = false; preference.dispatchEvent(new Event("change")); });
    expect(image.style.backgroundImage).toContain(still);
    act(() => { hidden.mockReturnValue(false); document.dispatchEvent(new Event("visibilitychange")); });
    expect(image.style.backgroundImage).toContain(svg);
    await render(false);
    expect(element.querySelector("[data-composer-decoration]")).toBeNull();
    expect(element.querySelector("textarea")).toBe(editor);
  } finally {
    act(() => root.unmount());
    hidden.mockRestore();
    window.matchMedia = original;
  }
});

test("the optional particle slot follows the current skin, visibility and motion preference", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const original = window.matchMedia;
  const preference = Object.assign(new EventTarget(), { matches: false });
  window.matchMedia = jest.fn().mockReturnValue(preference);
  const hidden = jest.spyOn(document, "hidden", "get").mockReturnValue(false);
  const host = document.createElement("div");
  const root = createRoot(host);
  let finish!: (value: string) => void;
  const pending = new Promise<string>(resolve => { finish = resolve; });
  const getAsset = jest.fn((): Promise<string | null> => pending);
  const skin = { identity: "stars", hasParticle: true, getAsset };
  const editor = () => host.querySelector("textarea");
  const canvas = () => host.querySelector("canvas");
  const render = async (active: boolean, length: number) => {
    await act(async () => root.render(
      <SkinVisualContext.Provider value={active ? skin : null}>
        <ComposerDecoration draftLength={length} /><textarea defaultValue="draft" />
      </SkinVisualContext.Provider>
    ));
  };
  try {
    await render(false, 0);
    const first = editor();
    expect(canvas()).toBeNull();
    expect(getAsset).not.toHaveBeenCalled();
    await render(true, 0);
    const layer = canvas();
    expect(layer).not.toBeNull();
    expect(layer?.hasAttribute("data-composer-particle")).toBe(false);
    expect(getAsset).toHaveBeenCalledWith("composer.particle");
    await render(true, 4);
    expect(canvas()).toBe(layer);
    expect(getAsset).toHaveBeenCalledTimes(1);
    act(() => { preference.matches = true; preference.dispatchEvent(new Event("change")); });
    expect(canvas()).toBeNull();
    act(() => { preference.matches = false; preference.dispatchEvent(new Event("change")); });
    expect(canvas()).not.toBeNull();
    act(() => { hidden.mockReturnValue(true); document.dispatchEvent(new Event("visibilitychange")); });
    expect(canvas()).toBeNull();
    await render(false, 4);
    await act(async () => finish("data:image/png;base64,stale"));
    expect(canvas()).toBeNull();
    hidden.mockReturnValue(false);
    getAsset.mockResolvedValueOnce(null);
    await render(true, 4);
    expect(host.querySelector("[data-composer-particle]")).toBeNull();
    expect(editor()).toBe(first);
    expect(editor()?.value).toBe("draft");
  } finally {
    act(() => root.unmount());
    hidden.mockRestore();
    window.matchMedia = original;
  }
});

test("particles gather on input, spread out again and stop offscreen even with a pending SVG", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const saved = { matchMedia: window.matchMedia, ResizeObserver: window.ResizeObserver, IntersectionObserver: window.IntersectionObserver, Image };
  const xs: number[] = [];
  let frames = 0;
  const context = {
    setTransform() {},
    clearRect() { frames++; xs.length = 0; },
    drawImage(_sprite: unknown, x: number) { xs.push(x); },
  };
  const width = () => Math.max(...xs) - Math.min(...xs);
  let visibility!: (entries: { isIntersecting: boolean }[]) => void;
  const media = Object.assign(new EventTarget(), { matches: false });
  Object.assign(globalThis, {
    IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => media,
    Image: class { naturalWidth = 32; naturalHeight = 32; async decode() {} },
    ResizeObserver: class {
      constructor(private report: (items: unknown[]) => void) {}
      observe() { this.report([{ contentRect: { width: 800, height: 64 } }]); }
      disconnect() {}
    },
    IntersectionObserver: class {
      constructor(callback: typeof visibility) { visibility = callback; }
      observe() { visibility([{ isIntersecting: true }]); }
      disconnect() {}
    },
  });
  jest.useFakeTimers();
  jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
  const getAsset = jest.fn((slot: string) => slot === "composer.particle"
    ? Promise.resolve("data:image/png;base64,star") : new Promise<null>(() => {}));
  const skin = { identity: "stars", decorations: ["composer.top" as const], hasParticle: true, getAsset };
  const draw = async (length: number) => act(async () => root.render(
    <SkinVisualContext.Provider value={skin}><ComposerDecoration draftLength={length} /></SkinVisualContext.Provider>
  ));
  try {
    await draw(0);
    expect(host.querySelector("[data-composer-particle]")).not.toBeNull();
    jest.advanceTimersByTime(400);
    expect(width()).toBeGreaterThan(600);
    expect(frames).toBeLessThanOrEqual(7);
    frames = 0;
    await draw(1);
    jest.advanceTimersByTime(400);
    expect(width()).toBeLessThan(260);
    expect(frames).toBeGreaterThanOrEqual(11);
    jest.advanceTimersByTime(1600);
    expect(width()).toBeGreaterThan(600);
    jest.advanceTimersByTime(600);
    frames = 0;
    jest.advanceTimersByTime(400);
    expect(frames).toBeGreaterThan(0);
    expect(frames).toBeLessThanOrEqual(7);
    visibility([{ isIntersecting: true }, { isIntersecting: false }]);
    xs.length = 0;
    jest.advanceTimersByTime(150);
    expect(xs).toHaveLength(0);
    visibility([{ isIntersecting: true }]);
    jest.advanceTimersByTime(100);
    expect(width()).toBeGreaterThan(600);
  } finally {
    act(() => root.unmount());
    jest.restoreAllMocks();
    jest.useRealTimers();
    Object.assign(globalThis, saved);
  }
});

test("keeps composer backdrop blur free of dock clip-path backdrop roots", () => {
  const layoutCss = fs.readFileSync(
    path.join(process.cwd(), "src", "app", "layout", "ShellPresentation.module.css"),
    "utf8",
  );
  const blockMatch = layoutCss.match(
    /\.bottom-dock-inner:has\(\[data-composer-decoration="composer\.top"\],\s*\[data-composer-particle\]\)[^{]*\{([^}]*)\}/,
  );
  expect(blockMatch).not.toBeNull();
  const blockBody = blockMatch![1];
  expect(blockBody).toMatch(/overflow-x:\s*clip/);
  expect(blockBody).toMatch(/overflow-y:\s*visible/);
  expect(blockBody).toMatch(/--composer-top-limit:\s*64px/);
  expect(blockBody).not.toMatch(/clip-path/);
});
