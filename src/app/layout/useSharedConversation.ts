import { useEffect, useRef, useState } from "react";
import { sharedConversationReference } from "@/features/selection/lib/sharedConversationReference";
import { DESKTOP_LIVE_SURFACE_ACTIVE_EVENT } from "@/shared/data/desktop/desktopSurfaceLifecycle";
import { sharedConversationBridge } from "@/shared/data/desktop/sharedConversation";
import { useI18n, type I18nContextValue } from "@/shared/i18n";

type Mode = "continue" | "reference";
type Inline = ReturnType<typeof sharedConversationReference>;
type Result = Exclude<Inline, string> | { type: "chat"; id: string; name: string } | null;
type State = { key: string; result?: Result; loading?: Mode; error?: string };

async function loadChoice(mode: Mode, t: I18nContextValue["t"]): Promise<Result | string> {
  const bridge = sharedConversationBridge();
  if (mode === "reference") {
    const data = await bridge.importSharedConversation();
    if ("error" in data) return data.error;
    // A failed import must never fall back to sending the transcript.
    if (!data.chatId?.trim() || !data.chatName?.trim()) return "failed";
    return { type: "chat", id: data.chatId, name: data.chatName };
  }
  const data = await bridge.readSharedConversationContext();
  return "error" in data ? data.error : sharedConversationReference(data, t);
}

export function useSharedConversation(key: string) {
  const { t } = useI18n();
  const [state, setState] = useState<State>();
  // The host owns the request. Invalidate late replies when this page loses ownership.
  const pending = useRef<symbol | null>(null);
  useEffect(() => {
    if (state && state.key !== key) setState(undefined);
  }, [key, state]);
  useEffect(() => {
    if (!key) return;
    const onActive = (event: Event) => {
      if ((event as CustomEvent).detail?.active !== false || !pending.current) return;
      pending.current = null;
      setState({ key, error: "interrupted" });
    };
    window.addEventListener(DESKTOP_LIVE_SURFACE_ACTIVE_EVENT, onActive);
    return () => {
      pending.current = null;
      window.removeEventListener(DESKTOP_LIVE_SURFACE_ACTIVE_EVENT, onActive);
    };
  }, [key]);

  const choose = async (mode: Mode) => {
    if (!key || pending.current) return;
    const request = Symbol(mode);
    pending.current = request;
    setState({ key, loading: mode });
    const result = await loadChoice(mode, t).catch(() => "failed");
    if (pending.current !== request) return;
    pending.current = null;
    setState(typeof result === "string" ? { key, error: result } : { key, result });
  };
  const skip = () => {
    pending.current = null;
    setState({ key, result: null });
  };
  return { ...(state?.key === key ? state : {}), choose, skip };
}
