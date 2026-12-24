import { useEffect, useRef } from "react";
import { SeasonalPainter, type Season } from "../lib/seasonalPainter";
import styles from "./ComposerSeason.module.css";

type Props = { season: Season; length: number; dark: boolean; newChat: boolean };

export function ComposerSeason({ season, dark, length, newChat }: Props) {
  const sky = useRef<HTMLCanvasElement>(null);
  const card = useRef<HTMLCanvasElement>(null);
  const onText = useRef<(size: number) => void>();
  const initialLength = useRef(length);

  useEffect(() => {
    const top = sky.current, body = card.current;
    const host = body?.parentElement;
    const flakes = top?.getContext("2d"), frost = body?.getContext("2d");
    if (!top || !body || !host || !flakes || !frost) return;
    const painter = new SeasonalPainter(flakes, frost, season, dark, initialLength.current);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let inView = true, frame = 0, last = 0;
    const running = () => !document.hidden && inView && !reduced.matches;
    const resize = () => {
      const w = host.clientWidth, h = host.clientHeight;
      if (!w || !h) return;
      const radius = Math.ceil(parseFloat(getComputedStyle(host).borderTopRightRadius)) || 0;
      // Keep fine veins and crystal branches legible on 1x displays too.
      const dpr = Math.max(1.5, Math.min(2, window.devicePixelRatio || 1));
      const above = 96;
      for (const [context, height] of [[flakes, above + radius + 12], [frost, h]] as const) {
        context.canvas.width = Math.round(w * dpr);
        context.canvas.height = Math.round(height * dpr);
        context.canvas.style.height = height + "px";
        context.setTransform(dpr, 0, 0, dpr, 0, 0);
        context.imageSmoothingQuality = "high";
      }
      top.style.top = -above + "px";
      painter.resize(w, h, radius, above);
    };
    const tick = (time: number) => {
      if (time - last >= 30) {
        painter.frame(Math.min(0.05, (time - last) / 1000));
        last = time;
      }
      frame = requestAnimationFrame(tick);
    };
    const sync = () => {
      cancelAnimationFrame(frame);
      if (running()) frame = requestAnimationFrame(tick);
    };
    const observer = new ResizeObserver(resize);
    const visibility = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; sync(); });
    observer.observe(host);
    visibility.observe(host);
    reduced.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("resize", resize);
    onText.current = size => painter.updateText(size, running());
    resize();
    sync();
    return () => {
      onText.current = undefined;
      cancelAnimationFrame(frame);
      observer.disconnect();
      visibility.disconnect();
      reduced.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("resize", resize);
    };
  }, [season, dark]);
  useEffect(() => {
    initialLength.current = length;
    onText.current?.(length);
  }, [length]);

  return (
    <span className={styles.scene} aria-hidden="true" data-composer-season={season}
      data-new-chat={newChat} data-writing={length > 0}>
      <canvas ref={sky} />
      <canvas ref={card} className={styles.frost} />
    </span>
  );
}
