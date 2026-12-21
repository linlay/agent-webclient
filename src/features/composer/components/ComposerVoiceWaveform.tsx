import React, { useEffect, useRef } from "react";
import { bindCssModuleClasses } from "@/shared/utils/cssModuleClasses";
import composerPresentation from "@/features/composer/components/ComposerPresentation.module.css";

const presentationClasses = bindCssModuleClasses(composerPresentation);

const BAR_COUNT = 4;
/** 静音时也保留一点可见高度，条不会缩成一条线。 */
const MIN_SCALE = 0.18;
/** 没有电平来源（测试、导出快照）时的静态高度。 */
const REST_SCALE = 0.45;
/** 起音快、回落慢：电平抖动时条不会闪。 */
const RISE = 0.6;
const FALL = 0.2;

/**
 * 录音中的声纹：按帧读取麦克风分频段电平，直接写 transform，不触发 React 重渲染。
 * 只改 transform（合成器层），不触发布局与重绘。
 */
export const ComposerVoiceWaveform: React.FC<{
  readBands?: () => readonly number[];
}> = ({ readBands }) => {
  const bars = useRef<(HTMLSpanElement | null)[]>([]);
  const levels = useRef<number[]>(Array.from({ length: BAR_COUNT }, () => 0));

  useEffect(() => {
    if (!readBands || typeof requestAnimationFrame !== "function") return;
    if (typeof window !== "undefined"
      && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let frame = requestAnimationFrame(function tick() {
      const bands = readBands();
      for (let index = 0; index < BAR_COUNT; index += 1) {
        const target = Math.min(1, Math.max(0, Number(bands[index] ?? 0)));
        const previous = levels.current[index];
        const next = previous + (target - previous) * (target > previous ? RISE : FALL);
        levels.current[index] = next;
        const bar = bars.current[index];
        if (bar) bar.style.transform = `scaleY(${(MIN_SCALE + next * (1 - MIN_SCALE)).toFixed(3)})`;
      }
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [readBands]);

  return (
    <span className={presentationClasses("composer-voice-wave")} aria-hidden="true" data-voice-wave="">
      {Array.from({ length: BAR_COUNT }, (_, index) => (
        <span
          key={index}
          className={presentationClasses("composer-voice-wave-bar")}
          style={{ transform: `scaleY(${REST_SCALE})` }}
          ref={(element) => { bars.current[index] = element; }}
        />
      ))}
    </span>
  );
};
