import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/shared/i18n";
import { getDictationAvailability } from "@/shared/data/api/requests/dictation";
import { DictationSession } from "../lib/dictationSession";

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
  const [status, setStatus] = useState<"ready" | "starting" | "listening" | "finishing" | "fallback" | "error">("ready");
  const [errorCode, setErrorCode] = useState("");
  const active = useRef<DictationSession | null>(null);
  const latest = useRef(input);
  latest.current = input;
  const draft = useRef(input.inputValue);
  draft.current = input.inputValue;

  useEffect(() => {
    if (!enabled || !microphoneSupported) return;
    const controller = new AbortController();
    const load = () => {
      void getDictationAvailability(controller.signal)
        .then(value => { if (!controller.signal.aborted) setAvailable(value); })
        .catch(() => { if (!controller.signal.aborted) setAvailable(false); });
    };
    load();
    window.addEventListener("online", load);
    return () => {
      controller.abort();
      window.removeEventListener("online", load);
    };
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

  return {
    speechSupported,
    speechListening: status !== "ready" && status !== "error",
    speechState: speechSupported ? status : "unsupported",
    speechStatus,
    startSpeechInput,
    toggleSpeechInput,
    stopSpeechInput,
    cancelSpeechInput,
  };
}
