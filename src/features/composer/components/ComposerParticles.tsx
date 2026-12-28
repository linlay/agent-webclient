import { useEffect, useRef } from "react";
import type { SkinVisualSlot } from "@/shared/contracts/generated/agentWebclientBridge";
import styles from "./ComposerDecoration.module.css";

type Props = { getAsset: (slot: SkinVisualSlot) => Promise<string | null>; draftLength: number };

export function ComposerParticles({ getAsset, draftLength }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const previous = useRef(draftLength);
  const lastInput = useRef(-Infinity);
  useEffect(() => {
    if (previous.current !== draftLength) lastInput.current = draftLength ? performance.now() : -Infinity;
    previous.current = draftLength;
  }, [draftLength]);

  useEffect(() => {
    const element = canvas.current!;
    let disposed = false, frame = 0;
    let observer: IntersectionObserver | undefined;
    let resize: ResizeObserver | undefined;

    async function start() {
      const src = await getAsset("composer.particle");
      if (!src || disposed) return;
      const sprite = new Image();
      sprite.src = src;
      await sprite.decode();
      if (disposed || !sprite.naturalWidth || !sprite.naturalHeight) return;
      const ctx = element.getContext("2d");
      if (!ctx) return;

      let width = 0, height = 0, last = 0, pull = 0;
      resize = new ResizeObserver(([entry]) => {
        ({ width, height } = entry.contentRect);
        const scale = Math.min(2, window.devicePixelRatio || 1);
        element.width = Math.round(width * scale);
        element.height = Math.round(height * scale);
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
      });
      resize.observe(element);
      const draw = (now: number) => {
        if (disposed) return;
        frame = requestAnimationFrame(draw);
        const target = now - lastInput.current < 850 ? 1 : 0;
        // Halve the idle draw rate only after the particles have spread out.
        const interval = target === 0 && pull < 0.01 ? 64 : 30;
        if (!width || !height || now - last < interval) return;
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        // Keep the idle paths running while the particles converge, then ease back.
        pull += (target - pull) * (1 - Math.exp(-dt * (target ? 9 : 3)));
        ctx.clearRect(0, 0, width, height);
        const count = Math.min(28, Math.max(6, Math.round(width / 34)));
        for (let i = 0; i < count; i++) {
          const phase = i * 2.4 + now * 0.001;
          const spread = width * ((i + 0.5) / count - 0.5);
          const x = width / 2 + spread * (1 - 0.83 * pull) + Math.sin(phase) * 10;
          const y = height * (0.56 + Math.sin(i * 1.91 + now * 0.0013) * (0.32 - 0.12 * pull));
          const size = (10 + 4 * Math.cos(i * 1.7)) / Math.max(sprite.naturalWidth, sprite.naturalHeight);
          const w = sprite.naturalWidth * size, h = sprite.naturalHeight * size;
          ctx.globalAlpha = 0.68 + 0.3 * Math.cos(phase * 1.6);
          ctx.drawImage(sprite, x - w / 2, y - h / 2, w, h);
        }
      };
      observer = new IntersectionObserver(entries => {
        cancelAnimationFrame(frame);
        if (!disposed && entries.at(-1)?.isIntersecting) frame = requestAnimationFrame(draw);
      });
      observer.observe(element);
      // Only a usable image should enable the dock's decoration layout.
      element.dataset.composerParticle = "";
    }
    void start().catch(() => { /* An unreadable skin image must leave the editor usable. */ });
    return () => {
      disposed = true;
      delete element.dataset.composerParticle;
      cancelAnimationFrame(frame);
      resize?.disconnect();
      observer?.disconnect();
    };
  }, [getAsset]);

  return <canvas ref={canvas} className={styles.top} style={{ height: 64 }} />;
}
