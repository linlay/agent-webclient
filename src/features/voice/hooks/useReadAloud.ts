import { useEffect, useRef, useState } from "react";
import type { VoiceCapabilities } from "@/shared/data/api/dto/voice";
import { readAloud, READ_ALOUD_PATH } from "../lib/readAloud";

type Active = { runId: string; loading: boolean };

export function useReadAloud(chatId: string, capability: VoiceCapabilities["readAloud"], onError: () => void, identity: string) {
  const [active, setActive] = useState<Active | null>(null);
  const [dictating, setDictating] = useState(false);
  const current = useRef<{ runId: string; stop: () => void } | null>(null);
  const cache = useRef<{ runId: string; contentId: string; frames: ArrayBuffer[] } | null>(null);
  const enabled = Boolean(chatId && !dictating && capability?.enabled && capability.version === 1 &&
    capability.websocketPath === READ_ALOUD_PATH && capability.timeoutMs > 0 && capability.sampleRate > 0 &&
    capability.cacheBytes >= 0 && typeof AudioContext === "function");

  useEffect(() => {
    const stop = () => current.current?.stop();
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") stop(); };
    const dictation = (e: Event) => {
      const listening = (e as CustomEvent<boolean>).detail;
      if (listening) stop();
      setDictating(listening);
    };
    window.addEventListener("pagehide", stop);
    window.addEventListener("keydown", escape);
    window.addEventListener("agent:voice-start", stop);
    window.addEventListener("agent:dictation-active", dictation);
    return () => {
      window.removeEventListener("pagehide", stop);
      window.removeEventListener("keydown", escape);
      window.removeEventListener("agent:voice-start", stop);
      window.removeEventListener("agent:dictation-active", dictation);
      stop();
      cache.current = null;
    };
  }, [chatId, identity, capability?.sampleRate, capability?.cacheBytes]);

  useEffect(() => {
    if (!enabled) current.current?.stop();
  }, [enabled]);

  function toggle(runId: string, contentId: string) {
    const previous = current.current;
    previous?.stop();
    if (!enabled || !capability || previous?.runId === runId) return;
    const hit = cache.current;
    const cached = hit?.runId === runId && hit.contentId === contentId ? hit.frames : undefined;
    setActive({ runId, loading: true });
    const stop = readAloud({ chatId, runId, contentId }, capability, cached, {
      playing: () => setActive({ runId, loading: false }),
      cache: frames => { cache.current = { runId, contentId, frames }; },
      done: failed => {
        current.current = null;
        setActive(null);
        if (failed) onError();
      },
    });
    current.current = { runId, stop };
  }

  return { enabled, active, toggle, stop: () => current.current?.stop() };
}
