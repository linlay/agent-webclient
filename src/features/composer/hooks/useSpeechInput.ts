import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/shared/i18n";
import { watchDictationAvailability } from "../lib/dictationAvailability";
import { DictationSession } from "../lib/dictationSession";

const SILENT_BANDS: readonly number[] = [0, 0, 0, 0];

export type SpeechInputState =
  | "ready"
  | "starting"
  | "listening"
  | "finishing"
  | "fallback"
  | "error";

export function useSpeechInput(input: {
  enabled: boolean;
  blocked: boolean;
  scope: string;
  inputValue: string;
  setInputValue: (value: string) => void;
  setSlashDismissed: (dismissed: boolean) => void;
  updateMentionSuggestions: (value: string) => void;
}) {
  const { t } = useI18n();
  const { enabled, blocked, scope } = input;
  const microphoneSupported = typeof AudioContext === "function" &&
    typeof navigator.mediaDevices?.getUserMedia === "function";
  const [available, setAvailable] = useState(false);
  const [status, setStatus] = useState<SpeechInputState>("ready");
  const [errorCode, setErrorCode] = useState("");
  const active = useRef<DictationSession | null>(null);
  const speechListening = status !== "ready" && status !== "error";
  useEffect(() => {
    if (!speechListening) return;
    window.dispatchEvent(new CustomEvent("agent:dictation-active", { detail: true }));
    return () => { window.dispatchEvent(new CustomEvent("agent:dictation-active", { detail: false })); };
  }, [speechListening]);
  const latest = useRef(input);
  latest.current = input;
  const draft = useRef(input.inputValue);
  draft.current = input.inputValue;

  useEffect(() => {
    setAvailable(false);
    if (!enabled || !microphoneSupported) return;
    return watchDictationAvailability(setAvailable);
  }, [enabled, microphoneSupported]);

  const cancelSpeechInput = useCallback(() => {
    const session = active.current;
    active.current = null;
    session?.cancel();
    setStatus("ready");
  }, []);

  useEffect(() => {
    cancelSpeechInput();
    return () => {
      const session = active.current;
      active.current = null;
      session?.cancel();
    };
  }, [scope, enabled, blocked, cancelSpeechInput]);

  const speechSupported = enabled && microphoneSupported && available;
  const startSpeechInput = useCallback(() => {
    if (!speechSupported || blocked || active.current) return;
    setStatus("starting");
    let baseText = draft.current;
    let lastWritten: string | undefined;
    let draftEdited = false;
    const session = new DictationSession(
      (next, detail) => {
        if (active.current !== session || latest.current.scope !== scope) return;
        if (next === "error" || next === "complete") active.current = null;
        setErrorCode(detail || "");
        setStatus(next === "complete" ? "ready" : next);
      },
      text => {
        const current = latest.current;
        if (active.current !== session || current.scope !== scope || current.blocked || draftEdited) return;
        if (lastWritten === undefined) baseText = draft.current;
        else if (draft.current !== lastWritten) {
          draftEdited = true;
          return;
        }
        const next = baseText + text;
        draft.current = lastWritten = next;
        current.setInputValue(next);
        current.setSlashDismissed(false);
        current.updateMentionSuggestions(next);
      },
    );
    active.current = session;
    void session.start();
  }, [blocked, scope, speechSupported]);

  const stopSpeechInput = useCallback(() => active.current?.stop(), []);
  const toggleSpeechInput = useCallback(() => {
    if (active.current) stopSpeechInput();
    else startSpeechInput();
  }, [startSpeechInput, stopSpeechInput]);

  let speechStatus = t("composer.speech.ready");
  if (!microphoneSupported) speechStatus = t("composer.speech.unsupported");
  else if (!speechSupported) speechStatus = t("composer.actions.voiceUnavailable");
  else if (status === "starting") speechStatus = t("composer.speech.starting");
  else if (status === "listening") speechStatus = t("composer.speech.listening");
  else if (status === "finishing") speechStatus = t("composer.speech.finishing");
  else if (status === "fallback") speechStatus = t("composer.speech.fallback");
  else if (status === "error") speechStatus = errorCode
    ? t("composer.speech.error", { detail: errorCode }) : t("composer.speech.retry");

  // 显式标注：对象字面量里的 "unsupported" 会被推断成 string，下游拿不到细分状态。
  const speechState: SpeechInputState | "unsupported" = speechSupported ? status : "unsupported";

  // 引用稳定：声纹在 rAF 里按帧读取，电平变化不能触发整条链路重渲染。
  const readSpeechBands = useCallback(
    () => active.current?.readBands() ?? SILENT_BANDS,
    [],
  );

  return {
    speechSupported,
    speechListening,
    speechState,
    readSpeechBands,
    speechStatus,
    startSpeechInput,
    toggleSpeechInput,
    stopSpeechInput,
    cancelSpeechInput,
  };
}
