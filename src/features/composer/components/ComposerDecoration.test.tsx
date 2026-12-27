/** @jest-environment jsdom */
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
        <ComposerDecoration writing={false} /><textarea defaultValue="draft" />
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
