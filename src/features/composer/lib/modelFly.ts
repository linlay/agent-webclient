export const MODEL_FLY_DURATION_MS = 500;

// 菜单关闭前保留模型名，沿用原标签的样式和菜单项底色。
export function captureModelName(row?: HTMLElement | null) {
  const name = row?.querySelector<HTMLElement>("[data-model-name]");
  if (!row || !name?.textContent?.trim() || !row.animate ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return null;
  const origin = name.getBoundingClientRect();
  if (!origin.width) return null;

  const chip = document.createElement("div");
  const text = name.cloneNode(true) as HTMLElement;
  text.removeAttribute("data-model-name");
  const { fontSize, fontFamily, lineHeight, letterSpacing, color } = getComputedStyle(name);
  Object.assign(text.style, { fontSize, fontFamily, lineHeight, letterSpacing, color });
  const { padding, borderRadius } = getComputedStyle(row);
  let backgroundColor = "transparent";
  for (let el: HTMLElement | null = row; el; el = el.parentElement) {
    backgroundColor = getComputedStyle(el).backgroundColor;
    if (backgroundColor && !/^(transparent|rgba\(0,\s*0,\s*0,\s*0\))$/.test(backgroundColor)) break;
  }
  chip.setAttribute("aria-hidden", "true");
  chip.dataset.modelFly = "true";
  Object.assign(chip.style, {
    position: "fixed", left: "0", top: "0", zIndex: "2000", pointerEvents: "none",
    display: "inline-flex", alignItems: "center", padding, borderRadius, backgroundColor,
  });
  chip.append(text);
  document.body.append(chip);
  const placed = text.getBoundingClientRect();
  const translate = (rect: DOMRect) => `translate(${rect.left - placed.left}px, ${rect.top - placed.top}px)`;
  chip.style.transform = translate(origin);
  const remove = () => chip.remove();
  const fade = (duration = 140) => {
    const out = chip.animate({ opacity: [1, 0] }, { duration, fill: "both" });
    out.onfinish = out.oncancel = remove;
  };

  function fly(label: HTMLElement, done: () => void) {
    const target = label.getBoundingClientRect();
    if (!target.width) return null;
    const style = getComputedStyle(label);
    text.style.fontSize = style.fontSize;
    const width = Math.min(text.getBoundingClientRect().width, parseFloat(style.maxWidth) || 320);
    text.style.maxWidth = `${Math.max(1, width)}px`;
    const timing = { duration: MODEL_FLY_DURATION_MS, fill: "both" } as const;
    const motion = { ...timing, easing: "cubic-bezier(.2,.8,.2,1)" };
    const move = chip.animate({ transform: [translate(origin), translate(target)] }, motion);
    text.animate({ fontSize: [fontSize, style.fontSize] }, motion);
    chip.animate([{ backgroundColor }, { backgroundColor, offset: 0.35 }, { backgroundColor: "transparent" }], timing);
    const area = label.animate({ minWidth: [`${target.width}px`, text.style.maxWidth] },
      { duration: 180, easing: "ease-out", fill: "both" });
    const cover = label.animate([{ opacity: 1 }, { opacity: 1, offset: 0.55 }, { opacity: 0 }], timing);
    move.onfinish = () => { fade(120); done(); };
    return () => {
      move.onfinish = null;
      area.cancel();
      cover.cancel();
    };
  }
  return { clickedAt: performance.now(), fly, fade, remove };
}
