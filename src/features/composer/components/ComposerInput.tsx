import { SkinVisual } from "@/shared/ui/SkinVisual";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Input, Tooltip } from "antd";
import type { TextAreaRef } from "antd/es/input/TextArea";
import type { VoiceChatStatus } from "@/features/voice/lib/voiceState";
import { useI18n } from "@/shared/i18n";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { UiButton } from "@/shared/ui/UiButton";
import { useComposerPastedText } from "../hooks/useComposerPastedText";
import { ComposerPastedTexts } from "./ComposerPastedTexts";
import voiceStyles from "@/features/voice/components/VoiceEffects.module.css";
import { VoiceControls } from "@/features/voice/components/VoiceControls";

interface ComposerInputProps {
  isVoiceMode: boolean;
  isFrontendActive: boolean;
  disabled?: boolean;
  isTimelineEmpty: boolean;
  inputValue: string;
  draftScopeKey?: string;
  plainTextPaste?: boolean;
  renderAttachments?: (pastedTexts: React.ReactNode, pastedTextCount: number) => React.ReactNode;
  placeholder?: string;
  currentWorkerName: string;
  voiceStatus: VoiceChatStatus;
  voiceError: string;
  partialUserText: string;
  partialAssistantText: string;
  emptyInputMinRows?: number;
  inputMaxRows?: number;
  onInputChange: (value: string) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste: (event: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  onCompositionStart: () => void;
  onCompositionEnd: () => void;
  textareaRef: React.RefObject<TextAreaRef>;
  /** 鼠标在输入框区域长按即开始语音输入，松开结束。 */
  holdToSpeak?: boolean;
  onHoldSpeakStart?: () => void;
  onHoldSpeakEnd?: () => void;
}

const COMPOSER_MODE_SHELL_CLASS = "composer-mode-shell tw:w-full";
const COMPOSER_MODE_MAIN_CLASS =
  "composer-mode-main tw:flex tw:min-w-0 tw:items-stretch";
const COMPOSER_INPUT_WRAPPER_CLASS =
  "composer-input-wrapper tw:relative tw:w-full";
const COMPOSER_INPUT_TEXTAREA_CLASS =
  "tw:!p-1.5 tw:!leading-[1.45] tw:text-[15px]";
const COMPOSER_INPUT_EXPAND_BUTTON_CLASS =
  "composer-input-expand-btn tw:group tw:!absolute tw:!-right-1 tw:!-top-1 tw:z-10 tw:!h-5 tw:!min-h-5 tw:!w-5 tw:!min-w-5";
const COMPOSER_INPUT_EXPAND_ARROW_CLASS =
  "composer-input-expand-arrow tw:[transform:rotate(45deg)_translate(0px,-4px)] tw:group-hover:hidden tw:group-data-[expanded=true]:hidden";
const COMPOSER_INPUT_EXPAND_ICON_CLASS =
  "tw:hidden tw:group-hover:inline-flex tw:group-data-[expanded=true]:inline-flex";
// 长按判定：按住超过该时长且期间没有明显拖动，才算“按住说话”而不是点击或选字。
const HOLD_TO_SPEAK_DELAY_MS = 320;
const HOLD_TO_SPEAK_MOVE_TOLERANCE_PX = 8;
// 长按说话只认鼠标主键；没有精细指针（纯触屏）时不要在占位文案里承诺“按住说话”。
function hasFinePointer(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return true;
  }
  return window.matchMedia("(any-pointer: fine)").matches;
}
export const ComposerInput: React.FC<ComposerInputProps> = ({
  isVoiceMode,
  isFrontendActive,
  disabled = false,
  isTimelineEmpty,
  inputValue,
  draftScopeKey = "",
  plainTextPaste = false,
  renderAttachments,
  placeholder,
  currentWorkerName,
  voiceStatus,
  voiceError,
  partialUserText,
  partialAssistantText,
  emptyInputMinRows = 5,
  inputMaxRows = 10,
  onInputChange,
  onKeyDown,
  onPaste,
  onCompositionStart,
  onCompositionEnd,
  textareaRef,
  holdToSpeak = false,
  onHoldSpeakStart,
  onHoldSpeakEnd,
}) => {
  const { t } = useI18n();
  const pastedText = useComposerPastedText({ value: inputValue, scopeKey: draftScopeKey, plainTextPaste, onChange: onInputChange, onFilePaste: onPaste, textareaRef });
  const voiceUserPreview = partialUserText.trim();
  const voiceAssistantPreview = partialAssistantText.trim();
  const voiceStatusText = t(`composer.voice.status.${voiceStatus === "idle" ? "ready" : voiceStatus}`);
  const [inputExpanded, setInputExpanded] = useState(false);
  const pastedTextCards = (
    <ComposerPastedTexts pastes={pastedText.pastes} disabled={disabled || isFrontendActive}
      inline={Boolean(renderAttachments)} onRemove={pastedText.removePaste}
      onSave={pastedText.updatePaste} onExpand={pastedText.expandPaste} />
  );

  // 长按说话：只在鼠标主键、未拖动时生效；一旦触发就忽略后续移动，
  // 直到松开或窗口失焦才结束，避免与点击聚焦、拖拽选字冲突。
  const [holdSpeaking, setHoldSpeaking] = useState(false);
  // 占位文案只在本次确实能长按听写时才追加语音提示，避免在纯触屏或未开启听写时误导。
  const holdSpeakHint = holdToSpeak && hasFinePointer();
  const holdTimerRef = useRef<number | null>(null);
  const holdActiveRef = useRef(false);
  const holdOriginRef = useRef<{ x: number; y: number } | null>(null);
  const holdListenersRef = useRef<(() => void) | null>(null);
  const holdCallbacksRef = useRef({
    start: onHoldSpeakStart,
    end: onHoldSpeakEnd,
  });
  holdCallbacksRef.current = { start: onHoldSpeakStart, end: onHoldSpeakEnd };

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  const stopHoldTracking = useCallback(() => {
    holdListenersRef.current?.();
    holdListenersRef.current = null;
  }, []);

  const endHoldSpeak = useCallback(() => {
    clearHoldTimer();
    stopHoldTracking();
    holdOriginRef.current = null;
    if (!holdActiveRef.current) return;
    holdActiveRef.current = false;
    setHoldSpeaking(false);
    holdCallbacksRef.current.end?.();
  }, [clearHoldTimer, stopHoldTracking]);

  useEffect(() => endHoldSpeak, [endHoldSpeak]);
  useEffect(() => {
    if (disabled) endHoldSpeak();
  }, [disabled, endHoldSpeak]);

  const handleHoldPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!holdToSpeak || disabled || event.pointerType !== "mouse" || event.button !== 0) {
      return;
    }
    const target = event.target as HTMLElement | null;
    if (target?.closest?.("button")) return;
    clearHoldTimer();
    stopHoldTracking();
    holdOriginRef.current = { x: event.clientX, y: event.clientY };
    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null;
      holdActiveRef.current = true;
      setHoldSpeaking(true);
      holdCallbacksRef.current.start?.();
    }, HOLD_TO_SPEAK_DELAY_MS);
    const handleMove = (moveEvent: PointerEvent) => {
      if (holdActiveRef.current) return;
      const origin = holdOriginRef.current;
      if (!origin) return;
      const moved =
        Math.abs(moveEvent.clientX - origin.x) >
          HOLD_TO_SPEAK_MOVE_TOLERANCE_PX ||
        Math.abs(moveEvent.clientY - origin.y) >
          HOLD_TO_SPEAK_MOVE_TOLERANCE_PX;
      if (moved) {
        clearHoldTimer();
        holdOriginRef.current = null;
      }
    };
    const handleEnd = () => endHoldSpeak();
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleEnd);
    window.addEventListener("pointercancel", handleEnd);
    window.addEventListener("blur", handleEnd);
    holdListenersRef.current = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleEnd);
      window.removeEventListener("pointercancel", handleEnd);
      window.removeEventListener("blur", handleEnd);
    };
  };

  return (
    <div className={COMPOSER_MODE_SHELL_CLASS}>
      {renderAttachments ? renderAttachments(pastedTextCards, pastedText.pastes.length) : pastedTextCards}
      <div className={COMPOSER_MODE_MAIN_CLASS}>
        {isVoiceMode ? (
          <div className={`voice-chat-panel ${voiceStyles.panel}`} data-status={voiceStatus}>
            <div className={voiceStyles.header}>
              <div className={voiceStyles.identity}>
                <strong>{t("composer.voice.title")}</strong>
                {currentWorkerName && <span title={currentWorkerName}>{currentWorkerName}</span>}
              </div>
              <span className={`voice-chat-status ${voiceStyles.status}`} role="status">
                {voiceStatusText}
              </span>
            </div>
            {(voiceUserPreview || voiceAssistantPreview) && (
              <dl className={`voice-chat-summary-grid ${voiceStyles.transcript}`}>
                {voiceUserPreview && (
                  <div>
                    <dt>{t("composer.voice.userLabel")}</dt>
                    <dd title={voiceUserPreview}>{voiceUserPreview}</dd>
                  </div>
                )}
                {voiceAssistantPreview && (
                  <div>
                    <dt>{t("composer.voice.assistantLabel")}</dt>
                    <dd title={voiceAssistantPreview}>{voiceAssistantPreview}</dd>
                  </div>
                )}
              </dl>
            )}
            {voiceError && <div className={voiceStyles.error} role="alert">{voiceError}</div>}
            <VoiceControls />
          </div>
        ) : (
          <div
            className={COMPOSER_INPUT_WRAPPER_CLASS}
            data-hold-speaking={holdSpeaking ? "true" : undefined}
            onPointerDown={handleHoldPointerDown}
          >
            <Tooltip
              title={
                inputExpanded
                  ? t("composer.input.tooltip.collapse")
                  : t("composer.input.tooltip.expand")
              }
            >
              <UiButton
                variant="ghost"
                iconOnly
                size="sm"
                className={COMPOSER_INPUT_EXPAND_BUTTON_CLASS}
                data-expanded={inputExpanded}
                onClick={() => setInputExpanded(!inputExpanded)}
              >
                <MaterialIcon
                  name="keyboard_arrow_up"
                  className={COMPOSER_INPUT_EXPAND_ARROW_CLASS}
                />
                <SkinVisual slot={inputExpanded ? "chat.collapse" : "chat.expand"} className={COMPOSER_INPUT_EXPAND_ICON_CLASS}>
                  <MaterialIcon
                  name={inputExpanded ? "collapse_content" : "expand_content"}
                  className={COMPOSER_INPUT_EXPAND_ICON_CLASS}
                />
                </SkinVisual>
              </UiButton>
            </Tooltip>
            <Input.TextArea
              ref={textareaRef}
              id="message-input"
              className={COMPOSER_INPUT_TEXTAREA_CLASS}
              variant="borderless"
              placeholder={
                holdSpeaking
                  ? t("composer.speech.holding")
                  : isFrontendActive
                    ? t("composer.input.placeholder.frontendActive")
                    : inputExpanded
                      ? t("composer.input.placeholder.expanded")
                      : placeholder ||
                        t(
                          holdSpeakHint
                            ? "composer.input.placeholder.holdToSpeak"
                            : "composer.input.placeholder.default",
                        )
              }
              autoSize={{
                minRows:
                  (isTimelineEmpty ? emptyInputMinRows : 1) +
                  (inputExpanded ? 1 : 0),
                maxRows: inputMaxRows,
              }}
              disabled={isFrontendActive || disabled}
              value={pastedText.inputValue}
              onChange={(event) => pastedText.handleInputChange(event.target.value, event.target.selectionStart)}
              onSelect={pastedText.captureSelection}
              onBeforeInput={pastedText.captureSelection}
              onCut={pastedText.captureSelection}
              onKeyDown={(e) => {
                pastedText.captureSelection(e);
                if (inputExpanded && e.key === "Enter" && !(e.metaKey && !e.shiftKey && !e.altKey)) return;
                if (inputExpanded && e.key === "Escape") {
                  setInputExpanded(false);
                  return;
                }
                onKeyDown(e);
              }}
              onPaste={disabled ? undefined : plainTextPaste ? onPaste : pastedText.handlePaste}
              onCompositionStart={onCompositionStart}
              onCompositionEnd={onCompositionEnd}
            />
          </div>
        )}
      </div>
    </div>
  );
};
