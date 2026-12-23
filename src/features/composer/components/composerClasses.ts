import { bindCssModuleClasses } from "@/shared/utils/cssModuleClasses";
import timelinePresentation from "@/features/timeline/components/TimelinePresentation.module.css";
import composerPresentation from "@/features/composer/components/ComposerPresentation.module.css";

const presentationClasses = bindCssModuleClasses({ ...timelinePresentation, ...composerPresentation });

export const COMPOSER_AREA_CLASS = "composer-area tw:relative tw:h-full";
export const COMPOSER_AREA_FRONTEND_CLASS = "is-frontend-active";
export const COMPOSER_LAYOUT_CLASS =
  "composer-layout tw:flex tw:items-stretch tw:gap-3.5 tw:h-full";
export const COMPOSER_STACK_CLASS =
  "composer-stack tw:flex tw:min-w-0 tw:flex-1 tw:flex-col";
export const COMPOSER_PILL_CLASS =
  presentationClasses("composer-pill tw:bg-[var(--control-input-bg)] tw:rounded-[var(--control-radius-lg)] tw:[--composer-main-min-height:84px] tw:relative tw:flex tw:gap-[2px] tw:min-w-0 tw:flex-1 tw:flex-col tw:items-start tw:border tw:border-border tw:p-1.5 tw:backdrop-blur-[10px] tw:duration-[220ms] tw:ease-in-out tw:[&_textarea]:flex-1 tw:[&_textarea]:resize-none tw:[&_textarea]:rounded-none tw:[&_textarea]:border-0 tw:[&_textarea]:bg-transparent tw:[&_textarea]:p-1.5 tw:[&_textarea]:leading-[1.45] tw:[&_textarea]:outline-none tw:mb-[10px]");
export const SEND_BUTTON_CLASS = presentationClasses(
  "send-btn tw:!grid tw:!h-8 tw:!min-h-8 tw:!w-8 tw:!min-w-8 tw:!flex-none tw:!place-items-center tw:self-center tw:!rounded-lg tw:!border-0 tw:!bg-accent-electric tw:!p-0 tw:!text-base tw:!font-bold tw:!text-[var(--accent-on)] tw:!shadow-[0_6px_16px_color-mix(in_srgb,var(--accent)_22%,transparent)] tw:!transition-[transform,box-shadow] tw:duration-[180ms] tw:ease-in-out tw:hover:!scale-[1.03] tw:hover:!bg-[var(--control-primary-hover)] tw:hover:!shadow-[0_6px_12px_color-mix(in_srgb,var(--accent)_28%,transparent)] tw:active:!scale-[0.97] tw:[&_.material-icon]:text-[17px]",
);
