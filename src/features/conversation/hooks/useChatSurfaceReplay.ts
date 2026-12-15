import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createAttachCursorRecovery, isAttachCursorExpired } from "@/features/conversation/lib/attachCursorRecovery";
import type { ChatDetailResponse } from "@/shared/data";
import { getChat } from "@/shared/data";
import type { RunOwner } from "@/shared/data/runOwner";
import {
  buildChatReplayProjection,
} from "@/features/conversation/lib/chatReplayProjection";
import {
  replayEvent,
  type ReplayState,
} from "@/features/conversation/lib/conversationReplay";
import { hasValidDesktopPushTimeContract } from "@/shared/utils/platformTime";
import { usePushTransport, useRunTransport } from "@/features/transport/hooks/useRealtimeTransport";
import type { RunExecution } from "@/features/transport/contracts/realtimeTransport";
import { RealtimeTransportError } from "@/features/transport/contracts/realtimeTransportErrors";
import {
  DESKTOP_LIVE_SURFACE_ACTIVE_EVENT,
  type DesktopLiveSurfaceActiveEventDetail,
} from "@/shared/data/desktop/desktopSurfaceLifecycle";
import { t } from "@/shared/i18n/runtime";
import { isDesktopAppMode } from "@/shared/utils/routing";

export type ChatSurfaceReplayStatus = "loading" | "ready" | "recovering" | "error";

export interface ChatSurfaceReplaySnapshot {
  chat: ChatDetailResponse;
  projection: ReplayState;
  owner: RunOwner | null;
  activeRun: Record<string, unknown> | null;
}

import {
  classifyChatSurfaceEvent, cloneReplayState,
  decideChatSurfaceReplayRecovery, chatSurfaceResumePoint,
  resolveChatSurfaceOwner, shouldReloadChatSurfaceOnLifecycle,
} from "@/features/conversation/lib/chatSurfaceReplay";
export {
  chatSurfaceReplayErrorCode, classifyChatSurfaceEvent,
  decideChatSurfaceReplayRecovery, resolveChatSurfaceOwner,
  shouldReloadChatSurfaceOnLifecycle,
} from "@/features/conversation/lib/chatSurfaceReplay";

function objectRecord(value: unknown): Record<string, unknown> | null {
  return value != null && typeof value === "object" ? value as Record<string, unknown> : null;
}

export function useChatSurfaceReplay(input: {
  chatId: string;
  liveRole?: "overview" | "debug";
}): {
  status: ChatSurfaceReplayStatus;
  error: string;
  snapshot: ChatSurfaceReplaySnapshot | null;
  reload: () => void;
} {
  const chatId = String(input.chatId || "").trim();
  const runs = useRunTransport();
  const push = usePushTransport();
  const [status, setStatus] = useState<ChatSurfaceReplayStatus>("loading");
  const [error, setError] = useState("");
  const [snapshot, setSnapshot] = useState<ChatSurfaceReplaySnapshot | null>(null);
  const [reloadRevision, setReloadRevision] = useState(0);
  const loadEpochRef = useRef(0);
  const bindingEpochRef = useRef(0);
  const [active, setActive] = useState(true);
  const attemptedRecoveryBindingRef = useRef("");
  const desktopSurfaceActiveRef = useRef<boolean | null>(null);
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;

  const reloadSnapshot = useCallback(() => {
    setReloadRevision((revision) => revision + 1);
  }, []);

  const recovery = useMemo(() => createAttachCursorRecovery({
    reload: reloadSnapshot,
    isCurrentChat: id => id === chatId && desktopSurfaceActiveRef.current !== false,
  }), [chatId, reloadSnapshot]);

  useEffect(() => {
    attemptedRecoveryBindingRef.current = "";
    return () => recovery.cancel();
  }, [recovery, input.liveRole]);

  const reload = useCallback(() => {
    recovery.cancel();
    // A click replaces the scheduled retry. It must not grant another
    // immediate second attempt against the same stalled snapshot.
    reloadSnapshot();
  }, [recovery, reloadSnapshot]);

  useEffect(() => {
    if (!active) return;
    const epoch = ++loadEpochRef.current;
    if (!chatId) {
      setSnapshot(null);
      setStatus("error");
      setError("invalid_request");
      return;
    }
    setStatus(current => current === "recovering" ? current : "loading");
    if (snapshotRef.current?.chat.chatId !== chatId) setError("");
    void getChat(chatId, false)
      .then((response) => {
        if (loadEpochRef.current !== epoch) return;
        const chat = response.data as ChatDetailResponse & Record<string, unknown>;
        if (chat.chatId !== chatId) throw new Error(t("chatPreview.identityMismatch"));
        const replay = buildChatReplayProjection(chatId, chat);
        const activeRun = objectRecord(chat.activeRun);
        setSnapshot({
          chat,
          projection: replay.state,
          owner: resolveChatSurfaceOwner(chat, activeRun),
          activeRun,
        });
        setError("");
        setStatus("ready");
      })
      .catch((cause: unknown) => {
        if (loadEpochRef.current !== epoch) return;
        setSnapshot(null);
        setError(cause instanceof Error ? cause.message : String(cause));
        setStatus("error");
      });
    return () => {
      loadEpochRef.current += 1;
    };
  }, [chatId, reloadRevision, active]);

  useEffect(() => {
    if (!input.liveRole || !isDesktopAppMode()) return;
    desktopSurfaceActiveRef.current =
      typeof document !== "undefined" && document.visibilityState === "hidden"
        ? false
        : null;
    const handleSurfaceActive = (event: Event) => {
      const detail = (event as CustomEvent<DesktopLiveSurfaceActiveEventDetail>).detail;
      const active = detail?.active === true;
      if (!active) {
        recovery.cancel();
        setActive(false);
      } else if (shouldReloadChatSurfaceOnLifecycle(desktopSurfaceActiveRef.current, active)) {
        attemptedRecoveryBindingRef.current = "";
        setStatus("loading");
        setActive(true);
        reload();
      }
      desktopSurfaceActiveRef.current = active;
    };
    window.addEventListener(DESKTOP_LIVE_SURFACE_ACTIVE_EVENT, handleSurfaceActive);
    return () => {
      desktopSurfaceActiveRef.current = null;
      window.removeEventListener(DESKTOP_LIVE_SURFACE_ACTIVE_EVENT, handleSurfaceActive);
    };
  }, [input.liveRole, recovery, reload]);

  useEffect(() => {
    if (!input.liveRole || !active || !chatId) return;
    return push.subscribe({ types: ["run.started", "run.finished", "awaiting.asking"], chatId }, frame => {
      const event: Record<string, unknown> = { ...objectRecord(frame.payload ?? frame.data), ...frame };
      if (!hasValidDesktopPushTimeContract({ type: event.type, event, frame }) || event.chatId !== chatId) return;
      const runId = String(event.runId || "").trim();
      if (!runId) return;
      const current = snapshotRef.current;
      if (event.type === "run.started") {
        if (current?.activeRun?.runId === runId || current?.projection.events.some(e => e.runId === runId)) return;
        reload();
      } else if (current?.activeRun?.runId === runId) {
        // Wake a delayed retry only. Never cut off a healthy replay on a push.
        recovery.nudge(chatId);
      }
    });
  }, [active, chatId, input.liveRole, push, recovery, reload]);

  useEffect(() => {
    if (
      !input.liveRole || !active ||
      snapshot?.chat.chatId !== chatId ||
      status !== "ready" ||
      !snapshot?.activeRun ||
      !snapshot.owner
    ) {
      return;
    }
    const runId = String(snapshot.activeRun.runId || "").trim();
    if (!runId) return;

    const epoch = ++bindingEpochRef.current;
    const recoveryBindingKey = JSON.stringify([chatId, runId]);
    const resume = chatSurfaceResumePoint(snapshot.activeRun, snapshot.chat.display?.effectiveDetail ?? "simple");
    let lastSeq = resume.lastSeq;
    let finished = false;
    const stale = () => finished || bindingEpochRef.current !== epoch;
    const fail = (cause: unknown) => {
      if (stale()) return;
      // identity and completion may both report the same rejection.
      finished = true;
      if (!isAttachCursorExpired(cause)) {
        setError(cause instanceof Error ? cause.message : String(cause));
        setStatus("error");
        return;
      }
      const decision = decideChatSurfaceReplayRecovery({
        cause,
        bindingKey: recoveryBindingKey,
        attemptedBindingKey: attemptedRecoveryBindingRef.current,
      });
      attemptedRecoveryBindingRef.current = decision.attemptedBindingKey;
      setStatus("recovering");
      setError(t("surface.replayRecovering"));
      if (decision.recover) reloadSnapshot();
      else recovery.expired(chatId, runId);
    };
    const needsSnapshot = () => fail(new RealtimeTransportError(
      "replay_required", "Run history needs reconciliation", { retryable: true },
    ));
    let execution: RunExecution;
    try {
      execution = runs.subscribe({
        chatId, runId, owner: snapshot.owner, lastSeq, role: input.liveRole,
        onEvent: (event) => {
          if (stale()) return;
          const decision = classifyChatSurfaceEvent({ event, chatId, runId, lastSeq, detailLevel: resume.detailLevel });
          if (decision.action === "ignore") return;
          if (decision.action === "reload") return needsSnapshot();
          lastSeq = decision.nextSeq;
          const terminal = ["run.complete", "run.error", "run.cancel"].includes(event.type);
          if (terminal) finished = true;
          setSnapshot((current) => {
            if (!current || current.chat.chatId !== chatId || current.activeRun?.runId !== runId) return current;
            const projection = cloneReplayState(current.projection);
            replayEvent(projection, event);
            if (!terminal) return { ...current, projection };
            const chat = { ...current.chat, activeRun: null, hasActiveRun: false, awaiting: null };
            return { ...current, chat, activeRun: null, projection };
          });
        },
      });
    } catch (cause) {
      fail(cause);
      return;
    }
    void execution.identity.catch(fail);
    void execution.completion.then((completion) => {
      if (stale() || desktopSurfaceActiveRef.current === false) return;
      if (completion.error) fail(completion.error);
      // The host may finish or release a visible clone before a terminal event arrives.
      else needsSnapshot();
    }, fail);
    return () => {
      bindingEpochRef.current += 1;
      void execution.detach().catch(() => undefined);
    };
  }, [
    chatId,
    active,
    recovery,
    input.liveRole,
    reloadSnapshot,
    runs,
    snapshot?.activeRun,
    snapshot?.owner,
    status,
  ]);

  return { status, error, snapshot: snapshot?.chat.chatId === chatId ? snapshot : null, reload };
}
