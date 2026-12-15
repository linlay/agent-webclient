import { useEffect, useReducer, useRef } from "react";
import { App as AntdApp } from "antd";
import { useAppContext } from "@/app/state/AppContext";
import { isAgentExecutionBlocked } from "@/features/agents/lib/agentAvailability";
import { confirmedIdleRunId, normalizeLoadedChatEvents } from "@/features/conversation/lib/conversationPayload";
import { getChat } from "@/shared/data";
import { getDataSessionRevision } from "@/shared/data/auth/dataSession";
import { normalizeTimelineAttachments } from "@/features/events/lib/timelineAttachments";
import { resolveMainChatRuntime, resolveSidebarChatRuntime } from "@/features/runs/lib/runRuntimeState";
import { readChatRunOwner } from "@/features/runs/lib/runOwner";
import { useOptionalRealtimeTransport } from "@/features/transport/components/RealtimeTransportProvider";
import { hasUrlReference } from "@/shared/contracts/references";
import { DESKTOP_LIVE_SURFACE_ACTIVE_EVENT, type DesktopLiveSurfaceActiveEventDetail } from "@/shared/data/desktop/desktopSurfaceLifecycle";
import { useI18n } from "@/shared/i18n";
import { applyPendingSteerContinuation } from "../lib/pendingSteerContinuation";

/** One consumer for live query, attach, push and recovered terminal events. */
export function usePendingSteerContinuation() {
  const { stateRef, dispatch, activeQuerySessionRequestIdRef, querySessionsRef } = useAppContext();
  const transport = useOptionalRealtimeTransport();
  const { message } = AntdApp.useApp();
  const { t } = useI18n();
  const state = stateRef.current;
  const { chatId, runId, running } = resolveMainChatRuntime(state, activeQuerySessionRequestIdRef, querySessionsRef);
  const previous = useRef({ chatId, runId, running });
  const idleEdge = useRef<{ chatId: string; runId: string } | null>(null);
  const [activation, wake] = useReducer((value: number) => value + 1, 0);

  useEffect(() => {
    let generation = 0;
    const onSurfaceChange = (event: Event) => {
      const epoch = ++generation;
      wake();
      if (!(event as CustomEvent<DesktopLiveSurfaceActiveEventDetail>).detail?.active) return;
      // The visible chat is already reloaded by useDesktopLiveSurfaceRecovery.
      // Check only background chats that lost observation with work queued.
      const session = getDataSessionRevision();
      const current = stateRef.current;
      for (const [target, queue] of Object.entries(current.pendingSteers)) {
        if (!target || target === current.chatId || !current.chats.some(chat => chat.chatId === target) ||
          !queue.some(item => item.status === "queued" && !item.continuation)) continue;
        void getChat(target, false).then(({ data }) => {
          if (epoch !== generation || session !== getDataSessionRevision()) return;
          const finished = confirmedIdleRunId(target, data, normalizeLoadedChatEvents(data.events));
          if (finished) dispatch({ type: "MARK_STEER_RUN_FINISHED", chatId: target, runId: finished });
        }).catch(() => {
          // An unconfirmed end must leave the queue intact for the next push or replay.
        });
      }
    };
    window.addEventListener(DESKTOP_LIVE_SURFACE_ACTIVE_EVENT, onSurfaceChange);
    return () => {
      generation++;
      window.removeEventListener(DESKTOP_LIVE_SURFACE_ACTIVE_EVENT, onSurfaceChange);
    };
  }, [dispatch, stateRef]);

  useEffect(() => {
    const current = stateRef.current;
    const runtime = resolveMainChatRuntime(current, activeQuerySessionRequestIdRef, querySessionsRef);
    const prev = previous.current;
    previous.current = { chatId: runtime.chatId, runId: runtime.runId, running: runtime.running };
    // Preserve the visible composer's idle fallback. Only a confirmed terminal
    // event can follow the queue across chats; navigation alone never sends.
    if (runtime.running || prev.chatId !== runtime.chatId || (runtime.runId && prev.runId !== runtime.runId)) {
      idleEdge.current = null;
    } else if (prev.running) {
      idleEdge.current = { chatId: prev.chatId, runId: prev.runId };
    }
    if (transport?.isSurfaceActive?.() === false) {
      idleEdge.current = null;
      return;
    }
    if (current.chatSurfaceBlocked || (current.chatTransition && current.chatTransition.phase !== "ready")) return;

    for (const target of Object.keys(current.pendingSteers)) {
      const latest = stateRef.current;
      const queue = latest.pendingSteers[target];
      const visible = target === latest.chatId;
      const edge = visible && idleEdge.current?.chatId === target ? idleEdge.current : null;
      const ready = queue?.find(item => item.status === "queued" && item.continuation === "ready");
      const ended = ready?.runId || edge?.runId;
      if (!target || !ended || (visible && runtime.running)) continue;
      const sidebar = resolveSidebarChatRuntime(target, latest.chats, querySessionsRef);
      if (sidebar.running && sidebar.runId !== ended) continue;
      const owner = readChatRunOwner(sidebar.chat);
      if (!visible && (!sidebar.chat || !owner)) continue;
      const agentKey = owner?.agentKey;
      if (isAgentExecutionBlocked(latest, agentKey)) continue;
      if (latest.currentAgent?.key === agentKey && latest.currentAgent?.engine === "acp") continue;
      if (queue.some(item => item.status === "queued" && item.runId === ended && hasUrlReference(item.references || []))) continue;
      if (edge) idleEdge.current = null;
      const { started, restored } = applyPendingSteerContinuation({
        state: latest, chatId: target, runId: ended, dispatch,
      });
      if (restored && visible) void message.warning(t("composer.steer.addText"));
      if (!started) continue;
      // Validation or query acceptance can still fail after the claim. Keep
      // the original references recoverable without touching the visible draft.
      dispatch({ type: "BEGIN_COMPOSER_SUBMISSION", draft: {
        requestId: started.requestId, chatId: target, agentKey: agentKey || "",
        message: started.message, references: started.references || [], schemaVersion: 2, fromSteerQueue: true,
      } });
      window.dispatchEvent(new CustomEvent("agent:send-message", {
        detail: {
          message: started.message, chatId: target, submissionRequestId: started.requestId,
          ...(!visible ? { background: true, agentKey } : {}),
          ...(started.references?.length ? {
            references: started.references, attachments: normalizeTimelineAttachments(started.references),
          } : {}),
        },
      }));
    }
  }, [activation, activeQuerySessionRequestIdRef, chatId, dispatch, message, querySessionsRef, runId, running,
    state.pendingSteers, state.chats, state.chatTransition, state.chatSurfaceBlocked, state.agentAvailability,
    stateRef, t, transport]);
}
