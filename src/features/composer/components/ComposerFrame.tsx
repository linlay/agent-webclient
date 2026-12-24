import type { HTMLAttributes, ReactElement, ReactNode, Ref } from "react";
import {
  COMPOSER_AREA_CLASS, COMPOSER_AREA_FRONTEND_CLASS, COMPOSER_LAYOUT_CLASS,
  COMPOSER_STACK_CLASS, COMPOSER_PILL_CLASS,
} from "./composerClasses";

const COMPOSER_PILL_FRONTEND_CLASS = "tw:hidden";
const COMPOSER_PILL_VOICE_CLASS =
  "tw:!border-[color-mix(in_srgb,var(--accent-electric)_16%,var(--line-soft))] tw:!bg-[radial-gradient(circle_at_0%_0%,rgba(94,165,255,0.1),transparent_32%),radial-gradient(circle_at_100%_100%,rgba(13,191,143,0.08),transparent_36%),color-mix(in_srgb,var(--bg-elev-2)_97%,transparent)] tw:!py-1.5 tw:!pr-1.5 tw:!pl-3";

interface ComposerFrameProps {
  areaRef?: Ref<HTMLDivElement>;
  stackRef?: Ref<HTMLDivElement>;
  pillRef?: Ref<HTMLDivElement>;
  isFrontendActive?: boolean;
  isVoiceMode?: boolean;
  fileDropActive?: boolean;
  pillHandlers?: HTMLAttributes<HTMLDivElement>;
  beforeLayout?: ReactNode;
  beforePill?: ReactNode;
  afterPill?: ReactNode;
  wrapStack?: (stack: ReactElement) => ReactNode;
  children: ReactNode;
}

export function ComposerFrame(props: ComposerFrameProps) {
  const frontend = props.isFrontendActive ? COMPOSER_AREA_FRONTEND_CLASS : "";
  const stack = (
    <div ref={props.stackRef} className={COMPOSER_STACK_CLASS}>
      {props.beforePill}
      <div
        ref={props.pillRef}
        className={`${COMPOSER_PILL_CLASS} ${frontend ? COMPOSER_PILL_FRONTEND_CLASS : ""} ${props.isVoiceMode ? COMPOSER_PILL_VOICE_CLASS : ""}`}
        data-file-drag-active={props.fileDropActive ? "true" : undefined}
        {...props.pillHandlers}
      >
        {props.children}
      </div>
      {props.afterPill}
    </div>
  );
  return (
    <div ref={props.areaRef} className={`${COMPOSER_AREA_CLASS} ${frontend}`}>
      {props.beforeLayout}
      <div className={`${COMPOSER_LAYOUT_CLASS} ${frontend}`}>
        {props.wrapStack ? props.wrapStack(stack) : stack}
      </div>
    </div>
  );
}
