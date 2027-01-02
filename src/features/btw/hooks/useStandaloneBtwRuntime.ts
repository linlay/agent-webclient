import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { appReducer } from "@/app/state/reducer";
import { createInitialState } from "@/app/state/state";
import type { AgentEvent } from "@/shared/contracts/agentEvents";
import type { TimelineNode } from "@/features/timeline/lib/timelineState";
import type { BTWSessionState } from "@/features/btw/lib/btwTypes";
import type { BtwLaunch } from "@/features/btw/lib/btwLaunchTransfer";
import { resolveBTWSendMessage } from "@/features/btw/lib/btwSend";
import {
  createLocalCacheFromState,
  createLiveProcessorState,
  type LocalCache,
} from "@/features/conversation/lib/liveEventCache";
import { applyLiveEventCommand } from "@/features/conversation/lib/liveEventDispatch";
import { processStreamEvent } from "@/features/events/lib/eventProcessor";
import { useRealtimeTransport } from "@/features/transport/hooks/useRealtimeTransport";
import { requestPlatformData } from "@/features/transport/lib/platformDataRequestTransport";
import { dataEndpoints } from "@/shared/data/api/endpoints";
import { DESKTOP_LIVE_SURFACE_ACTIVE_EVENT, type DesktopLiveSurfaceActiveEventDetail } from "@/shared/data/desktop/desktopSurfaceLifecycle";
import { buildChatReplayProjection } from "@/features/conversation/lib/chatReplayProjection";
import { chatSurfaceReplayErrorCode, chatSurfaceResumePoint } from "@/features/conversation/lib/chatSurfaceReplay";
import { createAttachCursorRecovery, isAttachCursorExpired } from "@/features/conversation/lib/attachCursorRecovery";
import type { RunExecution } from "@/features/transport/contracts/realtimeTransport";
import {
  createRequestId,
  type ApiResponse,
  type BTWInterruptResponse,
  type BTWStreamParams,
} from "@/shared/data";
import { formatPlatformErrorForDisplay } from "@/shared/data/errors/platformError";
import { sameRunOwner, type RunOwner } from "@/shared/data/runOwner";
import { toText } from "@/shared/utils/eventUtils";
import {
  addSelectedTextFragment,
  renumberSelectedTextFragments,
  updateSelectedTextAnnotation,
  selectedTextReferenceToAttachment,
  type SelectedTextFragment,
} from "@/features/selection/lib/selectedTextReference";

// The root question is hidden in the parent Chat, but visible in its branch.
function sideEvent(event: AgentEvent): AgentEvent {
  return event.type === "request.query" && event.lane === "btw" && !event.taskId
    ? { ...event, hidden: false } : event;
}

export function createStandaloneBtwSession(
  parentChatId: string,
  btwId: string,
  owner: RunOwner | null,
): BTWSessionState {
  return {
    parentChatId,
    btwId,
    runId: "",
    requestId: "",
    agentKey: owner?.kind === "agent" ? owner.agentKey : "",
    owner: owner || undefined,
    status: "idle",
    interruptReady: false,
    interruptPending: false,
    draft: "",
    draftSelections: [],
    nextAnnotationIndex: 1,
    error: "",
    focusToken: 1,
    lastSeq: 0,
    updatedAt: Date.now(),
    usage: null,
    config: {},
    projection: {
      ...createInitialState(),
      chatId: parentChatId,
    },
  };
}

function appendSystemError(session: BTWSessionState, message: string): void {
  const nodeId = `btw_surface_error_${Date.now()}`;
  const node: TimelineNode = {
    id: nodeId,
    kind: "message",
    role: "system",
    text: message,
    ts: Date.now(),
  };
  session.projection = appReducer(session.projection, {
    type: "SET_TIMELINE_NODE",
    id: nodeId,
    node,
  });
  session.projection = appReducer(session.projection, {
    type: "APPEND_TIMELINE_ORDER",
    id: nodeId,
  });
}

export function useStandaloneBtwRuntime(input: {
  chatId: string;
  initialBtwId?: string;
  owner: RunOwner | null;
  onBtwId?: (btwId: string) => void;
}): {
  session: BTWSessionState;
  send: (selectionOnlyPrompt?: string) => void;
  acceptLaunch: (options: BtwLaunch) => boolean;
  setDraft: (draft: string) => void;
  addDraftSelection: (fragment: SelectedTextFragment) => boolean;
  updateDraftAnnotation: (referenceId: string, annotation: string) => void;
  removeDraftSelection: (referenceId: string) => void;
  interrupt: () => void;
  newBranch: () => boolean;
  patchTimelineNode: (node: TimelineNode) => void;
} {
  const chatId = String(input.chatId || "").trim();
  const initialBtwId = String(input.initialBtwId || "").trim();
  const transport = useRealtimeTransport();
  const runs = transport.runs;
  const desktop = transport.kind === "desktop";
  const [revision, reload] = useReducer((n: number) => n + 1, 0);
  const activeRef = useRef(transport.isSurfaceActive?.() !== false);
  const resumePending = useRef(false);
  const [session, setSession] = useState(() =>
    createStandaloneBtwSession(chatId, initialBtwId, input.owner),
  );
  const sessionRef = useRef(session);
  const cacheRef = useRef<LocalCache>(createLocalCacheFromState(session.projection));
  const executionRef = useRef<RunExecution | null>(null);
  const generationRef = useRef(0);
  const recovery = useMemo(() => createAttachCursorRecovery({
    reload: () => reload(),
    isCurrentChat: id => id === chatId && activeRef.current,
  }), [chatId]);
  useEffect(() => () => recovery.cancel(), [recovery]);
  const onBtwIdRef = useRef(input.onBtwId);
  onBtwIdRef.current = input.onBtwId;
  sessionRef.current = session;

  const publish = useCallback((next: BTWSessionState) => {
    next.updatedAt = Date.now();
    next.projection = { ...next.projection };
    sessionRef.current = next;
    setSession({ ...next });
  }, []);

  useEffect(() => {
    generationRef.current += 1;
    void executionRef.current?.detach();
    executionRef.current = null;
    const next = createStandaloneBtwSession(chatId, initialBtwId, input.owner);
    cacheRef.current = createLocalCacheFromState(next.projection);
    publish(next);
  }, [chatId, publish]);

  useEffect(() => {
    if (!input.owner) return;
    const current = sessionRef.current;
    if (sameRunOwner(current.owner, input.owner)) return;
    current.owner = input.owner;
    current.agentKey = input.owner.kind === "agent" ? input.owner.agentKey : "";
    publish(current);
  }, [input.owner, publish]);

  useEffect(() => () => {
    generationRef.current += 1;
    void executionRef.current?.detach();
    executionRef.current = null;
  }, []);

  const handleEvent = useCallback((
    generation: number,
    event: AgentEvent,
  ) => {
    if (generationRef.current !== generation) return;
    const current = sessionRef.current;
    event = sideEvent(event);
    const type = toText(event.type);
    const eventBtwId = event.type === "request.query" ? toText(event.sideId) : "";
    if (eventBtwId && eventBtwId !== current.btwId) {
      current.btwId = eventBtwId;
      onBtwIdRef.current?.(eventBtwId);
    }
    if (event.runId) current.runId = toText(event.runId);
    if (event.requestId) current.requestId = toText(event.requestId);
    const seq = Number((event as Record<string, unknown>).seq);
    if (Number.isFinite(seq) && seq > current.lastSeq) current.lastSeq = seq;
    if (current.status === "running" && current.runId && current.owner) {
      current.interruptReady = true;
    }

    current.projection = appReducer(current.projection, {
      type: "PUSH_EVENT",
      event,
    });
    const commands = processStreamEvent(
      event,
      createLiveProcessorState(cacheRef.current, current.projection),
      { mode: "live", reasoningExpandedDefault: false },
    );
    for (const command of commands) {
      applyLiveEventCommand({
        command,
        cache: cacheRef.current,
        state: current.projection,
        dispatch: (action) => {
          current.projection = appReducer(current.projection, action);
        },
      });
    }

    if (["run.complete", "run.cancel", "run.error"].includes(type) &&
      current.annotationCompletedRunId !== String(event.runId || current.runId)) {
      current.annotationCompletedRunId = String(event.runId || current.runId);
      current.draftSelections = renumberSelectedTextFragments(current.draftSelections);
      current.nextAnnotationIndex = current.draftSelections.length + 1;
    }
    if (type === "usage.snapshot") {
      current.usage = event as BTWSessionState["usage"];
    } else if (type === "run.complete" || type === "run.cancel") {
      current.status = "idle";
      current.error = "";
      current.interruptReady = false;
      current.interruptPending = false;
    } else if (type === "run.error") {
      current.status = "error";
      current.error = formatPlatformErrorForDisplay(event).message;
      current.interruptReady = false;
      current.interruptPending = false;
    }
    publish(current);
  }, [publish]);

  const observe = useCallback((execution: RunExecution, generation: number, acceptedReferenceIds = new Set<string>()) => {
    executionRef.current = execution;

    void execution.identity
      .then((identity) => {
        if (generationRef.current !== generation) return;
        const active = sessionRef.current;
        if (identity.sideId && active.btwId !== identity.sideId) {
          active.btwId = identity.sideId;
          onBtwIdRef.current?.(identity.sideId);
        }
        active.requestId = identity.requestId;
        active.runId = identity.runId;
        active.owner = identity.owner;
        active.agentKey = identity.owner.kind === "agent" ? identity.owner.agentKey : "";
        active.draftSelections = active.draftSelections.filter(
          (fragment) => !acceptedReferenceIds.has(fragment.reference.id),
        );
        active.interruptReady = active.status === "running" && activeRef.current;
        publish(active);
      })
      .catch(() => { /* completion carries the same error, including attach failures */ });
    void execution.completion.then((completion) => {
      if (generationRef.current !== generation) return;
      executionRef.current = null;
      const active = sessionRef.current;
      if (completion.reason === "detached") {
        // Observation ended. Only a terminal Run event or history ends the Run.
        if (resumePending.current && activeRef.current) reload();
      } else if (completion.error && desktop && active.btwId && isAttachCursorExpired(completion.error)) {
        recovery.expired(chatId, active.runId);
      } else if (completion.error && desktop && active.btwId && chatSurfaceReplayErrorCode(completion.error) === "run_not_found") {
        // A Run can finish and leave the in-memory replay window during attach.
        reload();
      } else if (completion.error) {
        const display = formatPlatformErrorForDisplay(completion.error);
        active.status = "error";
        if (active.error !== display.message) {
          appendSystemError(active, display.message);
        }
        active.error = display.message;
      } else if (active.status === "running") {
        active.status = "idle";
        active.error = "";
      }
      active.interruptReady = false;
      active.interruptPending = false;
      publish(active);
    });
  }, [chatId, desktop, publish, recovery]);

  useEffect(() => {
    if (!desktop) return;
    const onActive = (event: Event) => {
      const active = (event as CustomEvent<DesktopLiveSurfaceActiveEventDetail>).detail.active;
      activeRef.current = active;
      if (active) {
        if (executionRef.current) resumePending.current = true;
        else reload();
      } else {
        recovery.cancel();
        // The transport detaches the observer. Keep an in-flight send alive
        // until its receipt supplies the server-generated sideId.
        if (!executionRef.current) generationRef.current += 1;
      }
    };
    window.addEventListener(DESKTOP_LIVE_SURFACE_ACTIVE_EVENT, onActive);
    return () => window.removeEventListener(DESKTOP_LIVE_SURFACE_ACTIVE_EVENT, onActive);
  }, [desktop, recovery]);

  useEffect(() => {
    const current = sessionRef.current;
    const sideId = current.btwId;
    if (!desktop || !activeRef.current || !sideId || executionRef.current) return;
    resumePending.current = false;
    const generation = ++generationRef.current;
    void requestPlatformData<{
      chatId: string; sideId: string; agentKey: string; events: AgentEvent[];
      activeRun?: { runId: string; agentKey: string; lastSeq: number };
    }>(dataEndpoints.btwHistory.path, { chatId, sideId }).then(({ data }) => {
      if (generation !== generationRef.current || !activeRef.current) return;
      if (data?.chatId !== chatId || data.sideId !== sideId || !data.agentKey || !Array.isArray(data.events)) {
        throw new Error("Invalid BTW history");
      }
      const { state, events } = buildChatReplayProjection(chatId, { ...data, events: data.events.map(sideEvent) });
      const session = sessionRef.current;
      session.projection = { ...createInitialState(), ...state };
      cacheRef.current = createLocalCacheFromState(session.projection);
      const active = data.activeRun;
      const owner = { kind: "agent" as const, agentKey: active?.agentKey || data.agentKey };
      session.owner = owner;
      session.agentKey = owner.agentKey;
      session.runId = active?.runId || state.runId;
      session.lastSeq = chatSurfaceResumePoint(active).lastSeq;
      const terminal = events.at(-1);
      session.error = terminal?.type === "run.error" ? formatPlatformErrorForDisplay(terminal).message : "";
      session.status = active ? "running" : session.error ? "error" : "idle";
      session.interruptReady = Boolean(active);
      session.interruptPending = false;
      publish(session);
      if (!active) {
        recovery.cancel();
        return;
      }
      observe(runs.subscribe({
        role: "btw", chatId, runId: active.runId, lastSeq: session.lastSeq, owner,
        onEvent: event => handleEvent(generation, event),
      }), generation);
    }).catch((cause: unknown) => {
      if (generation !== generationRef.current || !activeRef.current) return;
      const session = sessionRef.current;
      session.status = "error";
      session.interruptReady = false;
      session.error = formatPlatformErrorForDisplay(cause).message;
      appendSystemError(session, session.error);
      publish(session);
    });
  }, [chatId, desktop, handleEvent, observe, publish, recovery, revision, runs]);

  const send = useCallback((selectionOnlyPrompt = "", launch?: BtwLaunch): boolean => {
    const current = sessionRef.current;
    const selectedFragments = current.draftSelections;
    const message = resolveBTWSendMessage(
      launch?.message ?? current.draft,
      selectedFragments.length,
      selectionOnlyPrompt,
    );
    const owner = current.owner || input.owner;
    if (!chatId || !message || !owner || current.status === "running") return false;
    const references = [
      ...(launch?.references || []),
      ...selectedFragments.map((fragment) => fragment.reference),
    ];
    const attachments = [
      ...(launch?.attachments || []),
      ...selectedFragments.map(selectedTextReferenceToAttachment),
    ];
    const acceptedReferenceIds = new Set(
      selectedFragments.map((fragment) => fragment.reference.id),
    );

    recovery.cancel();
    resumePending.current = false;
    current.owner = owner;
    current.agentKey = owner.kind === "agent" ? owner.agentKey : "";
    current.status = "running";
    current.error = "";
    current.interruptReady = false;
    current.interruptPending = false;
    current.draft = "";
    current.requestId = createRequestId("req");
    current.runId = "";
    current.lastSeq = 0;
    current.focusToken += 1;
    generationRef.current += 1;
    const generation = generationRef.current;

    const nodeId = `user_${current.requestId}`;
    const node: TimelineNode = {
      id: nodeId,
      kind: "message",
      role: "user",
      text: message,
      attachments,
      ts: Date.now(),
    };
    current.projection = appReducer(current.projection, {
      type: "SET_TIMELINE_NODE",
      id: nodeId,
      node,
    });
    current.projection = appReducer(current.projection, {
      type: "APPEND_TIMELINE_ORDER",
      id: nodeId,
    });
    cacheRef.current = createLocalCacheFromState(current.projection);
    publish(current);

    const params: BTWStreamParams = {
      requestId: current.requestId,
      chatId,
      btwId: current.btwId || undefined,
      message,
      references: references.length > 0 ? references : undefined,
      ...current.config,
      stream: true,
    };
    const execution = runs.startBtw({
      ...params,
      ...(desktop ? { detached: true } : {}),
      owner,
      onEvent: (event) => handleEvent(generation, event),
    });
    observe(execution, generation, acceptedReferenceIds);
    return true;
  }, [chatId, desktop, handleEvent, input.owner, observe, publish, recovery, runs]);

  const acceptLaunch = useCallback((options: BtwLaunch) => {
    const current = sessionRef.current;
    if (current.parentChatId !== chatId || !current.owner) return false;
    if (options.message && (current.btwId || current.status === "running")) return false;
    const { accessLevel, model, params } = options;
    current.config = { accessLevel, model, params };
    if (options.message) return send("", options);
    current.focusToken += 1;
    publish(current);
    return true;
  }, [chatId, publish, send]);

  const setDraft = useCallback((draft: string) => {
    const current = sessionRef.current;
    current.draft = draft;
    publish(current);
  }, [publish]);

  const addDraftSelection = useCallback((fragment: SelectedTextFragment) => {
    const current = sessionRef.current;
    current.draftSelections = addSelectedTextFragment(
      current.draftSelections,
      fragment,
      current.nextAnnotationIndex || 1,
    );
    current.nextAnnotationIndex = Math.max(current.nextAnnotationIndex || 1, ...current.draftSelections.map(item => (item.reference.annotationIndex || 0) + 1));
    current.focusToken += 1;
    publish(current);
    return true;
  }, [publish]);

  const updateDraftAnnotation = useCallback((referenceId: string, annotation: string) => {
    const current = sessionRef.current;
    current.draftSelections = updateSelectedTextAnnotation(current.draftSelections, referenceId, annotation);
    publish(current);
  }, [publish]);

  const removeDraftSelection = useCallback((referenceId: string) => {
    const normalizedReferenceId = String(referenceId || "").trim();
    if (!normalizedReferenceId) return;
    const current = sessionRef.current;
    const retained = current.draftSelections.filter(
      (fragment) => fragment.reference.id !== normalizedReferenceId,
    );
    if (retained.length === current.draftSelections.length) return;
    // 删除后编号要连续，新增引用再接着末尾排。
    current.draftSelections = renumberSelectedTextFragments(retained);
    current.nextAnnotationIndex = current.draftSelections.length + 1;
    publish(current);
  }, [publish]);

  const patchTimelineNode = useCallback((node: TimelineNode) => {
    const current = sessionRef.current;
    current.projection = appReducer(current.projection, {
      type: "SET_TIMELINE_NODE",
      id: node.id,
      node,
    });
    cacheRef.current = createLocalCacheFromState(current.projection);
    publish(current);
  }, [publish]);

  const newBranch = useCallback((): boolean => {
    const current = sessionRef.current;
    if (current.status === "running") return false;
    generationRef.current += 1;
    void executionRef.current?.detach();
    executionRef.current = null;
    const next = createStandaloneBtwSession(chatId, "", current.owner || input.owner);
    cacheRef.current = createLocalCacheFromState(next.projection);
    publish(next);
    return true;
  }, [chatId, input.owner, publish]);

  const interrupt = useCallback(() => {
    const current = sessionRef.current;
    const owner = current.owner || input.owner;
    if (
      !owner ||
      current.status !== "running" ||
      !current.runId ||
      !current.interruptReady ||
      current.interruptPending
    ) return;
    const runId = current.runId;
    const generation = generationRef.current;
    current.interruptPending = true;
    current.error = "";
    publish(current);
    void (runs.interrupt({
      requestId: createRequestId("req"),
      chatId,
      runId,
      owner,
      message: "",
      planningMode: false,
    }) as Promise<ApiResponse<BTWInterruptResponse>>)
      .then((response) => {
        if (generationRef.current !== generation) return;
        const active = sessionRef.current;
        if (response.data?.accepted === true && response.data.runId === runId) {
          generationRef.current += 1;
          void executionRef.current?.detach();
          executionRef.current = null;
          active.status = "idle";
          active.error = "";
          active.interruptReady = false;
        } else {
          active.error = String(response.data?.detail || response.msg || "interrupt rejected");
          appendSystemError(active, active.error);
        }
        active.interruptPending = false;
        publish(active);
      })
      .catch((cause: unknown) => {
        if (generationRef.current !== generation) return;
        const active = sessionRef.current;
        const display = formatPlatformErrorForDisplay(cause);
        active.error = display.message;
        active.interruptPending = false;
        appendSystemError(active, display.message);
        publish(active);
      });
  }, [chatId, input.owner, publish, runs]);

  return {
    session,
    send,
    acceptLaunch,
    setDraft,
    addDraftSelection,
    removeDraftSelection,
    updateDraftAnnotation,
    interrupt,
    newBranch,
    patchTimelineNode,
  };
}
