export const MODEL_FLY_DURATION_MS = 280;

// 菜单关闭前保留模型名，沿用原标签的样式，立即平滑飞落到目标按钮位置。
export function captureModelName(row?: HTMLElement | null) {
  const name = row?.querySelector<HTMLElement>("[data-model-name]");
  if (!row || !name?.textContent?.trim() || !row.animate ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return null;
  const origin = name.getBoundingClientRect();
  if (!origin.width) return null;

  const chip = document.createElement("div");
  const text = name.cloneNode(true) as HTMLElement;
  text.removeAttribute("data-model-name");
  const { fontSize, fontWeight, fontFamily, lineHeight, letterSpacing, color } = getComputedStyle(name);
  Object.assign(text.style, { fontSize, fontWeight, fontFamily, lineHeight, letterSpacing, color });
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
    label.style.opacity = "0";
    const timing = { duration: MODEL_FLY_DURATION_MS, fill: "both" } as const;
    const motion = { ...timing, easing: "cubic-bezier(.2,.9,.3,1)" };
    const move = chip.animate({ transform: [translate(origin), translate(target)] }, motion);
    text.animate(
      {
        fontSize: [fontSize, style.fontSize],
        fontWeight: [fontWeight, style.fontWeight],
        color: [color, style.color],
      },
      motion,
    );
    chip.animate([{ backgroundColor }, { backgroundColor: "transparent", offset: 0.6 }, { backgroundColor: "transparent" }], timing);
    let settled = false;
    const restoreLabel = () => {
      label.style.opacity = "";
    };
    const settle = () => {
      if (settled) return;
      settled = true;
      // 先同步恢复目标文本可见，再移除浮层，避免异步重渲染造成 1 帧空白闪烁。
      restoreLabel();
      remove();
      done();
    };
    move.onfinish = settle;
    move.oncancel = settle;
    return () => {
      move.onfinish = null;
      move.oncancel = null;
      settled = true;
      restoreLabel();
      remove();
    };
  }
  return { clickedAt: performance.now(), fly, fade, remove };
}
