import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AuthStatus,
  EngineErrorData,
  PreparedSession,
} from "@/shared/data/api/dto/agentEngine";
import { ApiError } from "@/shared/data/api/http";
import * as api from "@/shared/data/api/requests/agentEngine";
import { needsModelChoice, sessionOptions, type SessionSelect } from "../lib/engineSession";
import type { ComposerInteractionAction } from "../lib/composerState";

type Input = {
  dispatch?: React.Dispatch<ComposerInteractionAction>;
  enabled: boolean;
  active: boolean;
  engineId: string;
  agentKey: string;
  chatId: string;
  draftChatId?: string;
  running: boolean;
  authFailureId?: string;
};
type State = {
  scope: string;
  preview?: boolean;
  previewLoading?: boolean;
  refreshFailed?: boolean;
  prepared: PreparedSession | null;
  auth: AuthStatus | null;
  busy: boolean;
  error: string;
  terminal: boolean;
};
function matchesSession(data: PreparedSession, chatId: string, engineId: string): boolean {
  return data.chatId === chatId && data.engineId === engineId && !!data.preparationId &&
    Number.isSafeInteger(data.configRevision) && data.configRevision > 0;
}

function acceptsChoice(option: SessionSelect, value: string, confirmed: boolean) {
  return option.choices.some(choice => choice.value === value && Boolean(choice.requiresConfirmation) === confirmed);
}

// Model and effort changes may update dependent settings, but cannot add,
// remove or replace another mode or confirmation-protected selection.
function changedPermissions(before: PreparedSession, after: PreparedSession, edits: { configId: string }[]) {
  const guarded = (item: SessionSelect) => !edits.some(edit => edit.configId === item.id) &&
    (item.category === "mode" || acceptsChoice(item, item.currentValue, true));
  const previous = sessionOptions(before).filter(guarded);
  const current = sessionOptions(after).filter(guarded);
  return current.length !== previous.length || previous.some(old =>
    !current.some(item => old.id === item.id && old.category === item.category && old.currentValue === item.currentValue &&
      acceptsChoice(item, item.currentValue, true) === acceptsChoice(old, old.currentValue, true)));
}

async function confirmSelection(
  session: PreparedSession, option: SessionSelect, value: string, signal: AbortSignal, confirmed: boolean,
) {
  const { chatId, preparationId, configRevision } = session;
  const selections = [{ configId: option.id, value }];
  const { data } = await api.configureEngineSession({
    chatId, preparationId, configRevision, selections, ...(confirmed && { confirmed }),
  }, signal);
  const updated = sessionOptions(data).find(item => item.id === option.id);
  if (!matchesSession(data, chatId, session.engineId) || data.preparationId !== preparationId ||
      data.configRevision <= configRevision || !updated || updated.category !== option.category ||
      updated.currentValue !== value || !acceptsChoice(updated, value, confirmed) || changedPermissions(session, data, selections)) {
    throw new ApiError("session_configuration_stale", { data: { errorCode: "session_configuration_stale" } });
  }
  return data;
}

function errorCode(error: unknown): string {
  if (error instanceof ApiError) {
    const data = error.data as Partial<EngineErrorData> | undefined;
    if (error.status === 503 && data?.errorCode === "engine_unavailable" && data.reason === "account_read_timeout")
      return data.reason;
    if (typeof data?.errorCode === "string" && data.errorCode) return data.errorCode;
    return error.platformError?.code || "engine_unavailable";
  }
  return "engine_unavailable";
}
export function useEngineSession(input: Input) {
  const { enabled, active, engineId, agentKey, chatId, draftChatId = "", running } = input;
  const draftScope = `${agentKey}\0${engineId}`;
  const drafts = useRef(new Map<string, string>());
  const draftSelections = useRef(new Map<string, { configId: string; category?: string; value: string; confirmed: boolean }[]>());
  const [previewRevision, setPreviewRevision] = useState(0);
  // Upload, prepare and first Query share one identity, including restored drafts.
  // Clearing upload state on submission must not reserve a different Chat.
  if (enabled && !chatId) {
    if (draftChatId) drafts.current.set(draftScope, draftChatId);
    else if (!drafts.current.has(draftScope))
      drafts.current.set(
        draftScope,
        `chat_${crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("")}`,
      );
  }
  const effectiveChatId = chatId || drafts.current.get(draftScope) || "";
  const scope = `${draftScope}\0${effectiveChatId}`;
  const current = useRef({
    scope,
    controller: new AbortController(),
    busy: false,
    chatId: effectiveChatId,
    operation: "",
  });
  const [state, setState] = useState<State>({
    scope,
    prepared: null,
    auth: null,
    busy: false,
    error: "",
    terminal: false,
  });
  const visible =
    state.scope === scope ? state : { scope, prepared: null, auth: null, busy: false, error: "", terminal: false };
  // Share only confirmed, local Run IDs. A directory capability or a draft
  // preview cannot establish a valid fork point in another conversation.
  const { dispatch } = input;
  const idle = enabled && active && chatId && !running && !visible.preview && !visible.busy && !visible.error
    ? visible.prepared : null;
  useEffect(() => {
    if (!dispatch || !idle || !matchesSession(idle, chatId, engineId) ||
        !Array.isArray(idle.forkRunIds) || !idle.forkRunIds.length) return;
    const atMessage = idle.capabilities?.fork_at_message === true;
    if (!atMessage && idle.capabilities?.fork_latest !== true) return;
    dispatch({ type: "SET_ENGINE_FORK", fork: {
      chatId, agentKey, engineId, runIds: new Set(idle.forkRunIds), latestOnly: !atMessage,
    } });
    return () => dispatch({ type: "SET_ENGINE_FORK", fork: null });
  }, [dispatch, idle, agentKey, chatId, engineId]);
  const stateRef = useRef(visible);
  stateRef.current = visible;
  const runningRef = useRef(running);
  runningRef.current = running;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const update = useCallback((target: typeof current.current, patch: Partial<State>) => {
    if (current.current === target && scopeRef.current === target.scope && !target.controller.signal.aborted) {
      setState((previous) => ({ ...previous, ...patch, scope: target.scope }));
    }
  }, []);
  const showLogin = useCallback(async (target: typeof current.current) => {
    if (target.controller.signal.aborted || current.current !== target) return;
    const alreadyBusy = target.busy;
    target.busy = true;
    update(target, { prepared: null, error: "auth_required", busy: true });
    try {
      const { data } = await api.getEngineAuthStatus(engineId, target.controller.signal);
      update(target, { auth: data });
    } catch (authError) {
      update(target, { error: errorCode(authError) });
    } finally {
      target.busy = alreadyBusy;
      update(target, { busy: alreadyBusy });
    }
  }, [engineId, update]);
  const prepare = useCallback(async () => {
    const target = current.current;
    if (!enabled || !engineId || running || target.busy || target.scope !== scope) return null;
    target.busy = true;
    update(target, { busy: true, error: "" });
    try {
      const signal = target.controller.signal;
      for (let attempt = 0; ; attempt++) {
        if (signal.aborted || runningRef.current || current.current !== target) return null;
        try {
          const { data } = await api.prepareEngineSession(
            { chatId: target.chatId, ...(!chatId ? { agentKey } : {}) },
            signal,
          );
          if (!matchesSession(data, target.chatId, engineId)) {
            update(target, { prepared: null, error: "session_configuration_stale" });
            return null;
          }
          update(target, { prepared: data, preview: false, auth: null });
          return !signal.aborted && target.scope === scopeRef.current ? data : null;
        } catch (error) {
          // Prepare is repeatable for the same Chat. Only retry explicit lock
          // contention, never login, configuration writes or model requests.
          if (errorCode(error) !== "engine_busy" || attempt >= 4 || runningRef.current) throw error;
          if (signal.aborted) return null;
          await new Promise<void>((resolve) => {
            const finish = () => {
              clearTimeout(timer);
              signal.removeEventListener("abort", finish);
              resolve();
            };
            const timer = setTimeout(finish, 250 * 2 ** attempt);
            signal.addEventListener("abort", finish, { once: true });
          });
        }
      }
    } catch (error) {
      const code = errorCode(error);
      // Run hydration can arrive after this request was sent. The occupied
      // session is expected while running; refresh when the Run finishes.
      if (code === "engine_busy" && runningRef.current) return null;
      if (code === "auth_required") await showLogin(target);
      else update(target, { prepared: null, error: code });
      return null;
    } finally {
      target.busy = false;
      update(target, { busy: false });
    }
  }, [enabled, engineId, agentKey, chatId, running, scope, draftScope, update, showLogin]);
  useEffect(() => {
    const target = { scope, controller: new AbortController(), busy: false, chatId: effectiveChatId, operation: "" };
    current.current = target;
    setState((previous) => ({
      scope,
      prepared: previous.scope === scope ? previous.prepared : null,
      preview: previous.scope === scope ? previous.preview : false,
      auth: null,
      busy: false,
      error: "",
      terminal: false,
    }));

    return () => {
      target.controller.abort();
      // The host also expires abandoned operations after five minutes.
      if (target.operation) void api.cancelEngineAuth(target.operation).catch(() => {});
    };
  }, [scope, enabled, running]);
  useEffect(() => {
    // First send consumes the draft without resetting the same prepared Chat.
    if (chatId && drafts.current.get(draftScope) === chatId) drafts.current.delete(draftScope);
  }, [chatId, draftScope]);
  const wasRunning = useRef({ scope, running, authFailureId: input.authFailureId });
  useEffect(() => {
    const finished = wasRunning.current.scope === scope && wasRunning.current.running && !running;
    const newFailure = wasRunning.current.scope === scope && input.authFailureId &&
      wasRunning.current.authFailureId !== input.authFailureId;
    wasRunning.current = { scope, running, authFailureId: input.authFailureId };
    if (running && stateRef.current.error === "engine_busy") update(current.current, { error: "" });
    if (!enabled || !active || running) return;
    // Some plugins first check credentials on prompt. Preparing immediately
    // after that failure can clear the host's "required" observation.
    if (input.authFailureId && (finished || newFailure)) {
      void showLogin(current.current);
      return;
    }
    // Both navigation and Run completion need the current options and fork
    // points. Only a missing snapshot requires a fresh preparation slot.
    if (!chatId || (!finished && (stateRef.current.prepared || stateRef.current.error))) return;
    const target = current.current;
    target.busy = true;
    update(target, { busy: true });
    void (async () => {
      let missing = false;
      try {
        const { data } = await api.getEngineSessionConfig(chatId, target.controller.signal);
        if (matchesSession(data, chatId, engineId)) update(target, { prepared: data });
        else update(target, { prepared: null, error: "session_configuration_stale" });
      } catch (error) {
        const code = errorCode(error);
        missing = code === "session_configuration_stale";
        if (code === "auth_required") await showLogin(target);
        else if (!missing) update(target, { error: code });
      } finally {
        target.busy = false;
        update(target, { busy: false });
      }
      if (missing && current.current === target && !target.controller.signal.aborted && !runningRef.current)
        await prepare();
    })();
  }, [scope, running, enabled, active, prepare, input.authFailureId, showLogin, update]);
  useEffect(() => {
    if (!enabled || chatId || running || !engineId || !agentKey || input.authFailureId) return;
    const target = current.current;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    update(target, { previewLoading: true });
    const apply = (data: Awaited<ReturnType<typeof api.previewEngineConfig>>["data"], refreshed: boolean) => {
      // Discovery never overwrites a send-time preparation or the user's edits.
      if (
        disposed ||
        target.busy ||
        current.current !== target ||
        target.controller.signal.aborted ||
        (stateRef.current.prepared && !stateRef.current.preview)
      )
        return;
      if (!refreshed && !data.configOptions.length) return;
      const selections = draftSelections.current.get(scope) || [];
      const supported = sessionOptions(data);
      if (data.engineId !== engineId || selections.some(({ configId, category, value, confirmed }) =>
        !supported.some((item) => item.id === configId && item.category === category &&
          acceptsChoice(item, value, confirmed)))) {
        update(target, { prepared: null, error: "session_configuration_stale" });
        return;
      }
      const options = supported.map((option) => {
        const selection = selections.find((item) => item.configId === option.id);
        return selection ? { ...option, currentValue: selection.value } : option;
      });
      update(target, {
        preview: true,
        error: "",
        prepared: {
          chatId: target.chatId,
          engineId: data.engineId,
          capabilities: data.capabilities,
          preparationId: "",
          configRevision: 0,
          configOptions: options,
        },
      });
    };
    let retries = 0;
    const refresh = async () => {
      let retryScheduled = false;
      try {
        apply((await api.previewEngineConfig(agentKey, true, target.controller.signal)).data, true);
      } catch (error) {
        if (
          disposed ||
          target.controller.signal.aborted ||
          target.busy ||
          current.current !== target ||
          (stateRef.current.prepared && !stateRef.current.preview)
        )
          return;
        const code = errorCode(error);
        if (code === "engine_busy") {
          // Keep cached controls usable; an uncached preview must not spin forever.
          if (retries++ < 2) {
            retryScheduled = true;
            timer = setTimeout(refresh, 5000);
          } else if (!stateRef.current.prepared) {
            update(target, { error: code });
          }
        } else if (code === "auth_required") {
          update(target, { error: code });
          try {
            const { data } = await api.getEngineAuthStatus(engineId, target.controller.signal);
            if (!disposed) update(target, { auth: data });
          } catch {
            /* Sending or explicit retry reports the failure. */
          }
        } else if (!stateRef.current.prepared || (error instanceof ApiError && error.status === 503 &&
          (code === "engine_unavailable" || code === "dependency_missing"))) {
          // Cached choices cannot keep a disabled or missing installation available.
          update(target, { error: code });
        }
      } finally {
        if (!disposed && !retryScheduled) update(target, { previewLoading: false });
      }
    };
    void (async () => {
      try {
        apply((await api.previewEngineConfig(agentKey, false, target.controller.signal)).data, false);
      } catch {
        /* Cache misses do not block discovery. */
      }
      if (!disposed) await refresh();
    })();
    return () => {
      disposed = true;
      clearTimeout(timer);
      update(target, { previewLoading: false });
    };
  }, [scope, enabled, chatId, running, engineId, agentKey, update, input.authFailureId, previewRevision]);
  useEffect(() => {
    if (!enabled || !running || !chatId) return;
    const target = current.current;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    // A running Chat may be reopened with no local prepare response. Read the
    // existing host snapshot; never prepare (or acquire a Run slot) for display.
    const read = async () => {
      try {
        const { data } = await api.getEngineSessionConfig(chatId, controller.signal);
        if (!controller.signal.aborted && matchesSession(data, chatId, engineId))
          update(target, { prepared: data, preview: false });
      } catch (error) {
        // Query can still be starting its session. Wait for its snapshot without
        // showing an error or replacing a confirmed menu with a loading notice.
        if (!controller.signal.aborted && errorCode(error) === "session_configuration_stale")
          timer = setTimeout(read, 1000);
      }
    };
    void read();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [scope, enabled, running, chatId, engineId, update]);
  const configure = useCallback(
    async (id: string, value: string, confirmed = false) => {
      const target = current.current;
      const prepared = stateRef.current.prepared;
      if (!enabled || !prepared || target.scope !== scope || target.busy || runningRef.current || stateRef.current.error) return;
      const option = sessionOptions(prepared).find((item) => item.id === id);
      if (!option || !acceptsChoice(option, value, confirmed)) return;
      if (stateRef.current.preview) {
        const selections = (draftSelections.current.get(scope) || []).filter((item) => item.configId !== id);
        draftSelections.current.set(scope, [...selections, { configId: id, category: option.category, value, confirmed }]);
        update(target, {
          error: "",
          prepared: {
            ...prepared,
            configOptions: prepared.configOptions.map((item) =>
              item === option ? { ...option, currentValue: value } : item,
            ),
          },
        });
        return;
      }
      target.busy = true;
      update(target, { busy: true, error: "" });
      try {
        const data = await confirmSelection(prepared, option, value, target.controller.signal, confirmed);
        update(target, { prepared: data });
      } catch (error) {
        const code = errorCode(error);
        if (code === "auth_required") await showLogin(target);
        else update(target, { prepared: null, error: code });
      } finally {
        target.busy = false;
        update(target, { busy: false });
      }
    },
    [enabled, scope, update, showLogin],
  );
  // Both a verified login and an explicit refresh retire the old connection.
  // Drafts only need discovery. Keep their ID and choices until first send.
  const reloadAfterAuth = useCallback(async (target: typeof current.current) => {
    if (current.current !== target || target.controller.signal.aborted || runningRef.current) return;
    update(target, { auth: null, error: "", refreshFailed: false, prepared: null, preview: false, terminal: false });
    if (chatId) await prepare();
    else setPreviewRevision((revision) => revision + 1);
  }, [chatId, prepare, update]);
  const refreshAuth = useCallback(async () => {
    const target = current.current;
    if (!enabled || !engineId || runningRef.current || target.scope !== scope || target.busy ||
        target.operation || stateRef.current.auth?.state === "authenticating") return;
    target.busy = true;
    update(target, { busy: true });
    try {
      const { data } = await api.refreshEngineAuth(engineId, target.controller.signal);
      if (data.engineId !== engineId) {
        update(target, { error: "session_configuration_stale", refreshFailed: true });
        return;
      }
    } catch (error) {
      update(target, { error: errorCode(error), refreshFailed: true });
      return;
    } finally {
      target.busy = false;
      update(target, { busy: false });
    }
    await reloadAfterAuth(target);
  }, [enabled, engineId, scope, reloadAfterAuth, update]);
  const startAuth = useCallback(
    async (methodId: string) => {
      const target = current.current;
      if (target.busy || target.operation) return;
      target.busy = true;
      update(target, { busy: true, error: "" });
      try {
        const { data } = await api.startEngineAuth(engineId, methodId);
        if (target.controller.signal.aborted || target.scope !== scopeRef.current) {
          if (data.authOperationId) await api.cancelEngineAuth(data.authOperationId);
          return;
        }
        target.operation = data.authOperationId || "";
        update(target, {
          auth: data,
          terminal: data.methods.some((method) => method.id === methodId && method.type === "terminal"),
        });
      } catch (error) {
        update(target, { error: errorCode(error) });
      } finally {
        target.busy = false;
        update(target, { busy: false });
      }
    },
    [engineId, update],
  );
  const cancelAuth = useCallback(async () => {
    const target = current.current;
    if (!target.operation || target.busy) return;
    target.busy = true;
    update(target, { busy: true });
    try {
      await api.cancelEngineAuth(target.operation);
      target.operation = "";
      const auth = stateRef.current.auth;
      update(target, {
        auth: auth ? { engineId: auth.engineId, methods: auth.methods, state: "required" } : null,
        terminal: false,
        error: "auth_required",
      });
    } catch (error) {
      update(target, { error: errorCode(error) });
    } finally {
      target.busy = false;
      update(target, { busy: false });
    }
  }, [update]);
  useEffect(() => {
    if (visible.auth?.state !== "authenticating") return;
    const target = current.current;
    let timer: ReturnType<typeof setTimeout>;
    let disposed = false;
    const poll = async () => {
      try {
        const { data } = await api.getEngineAuthStatus(engineId, target.controller.signal);
        if (disposed || target.controller.signal.aborted || target.scope !== scopeRef.current) return;
        update(target, { auth: data });
        if (data.state !== "authenticating") {
          target.operation = "";
          if (data.state === "authenticated") await reloadAfterAuth(target);
          else update(target, { terminal: false, error: "auth_required" });
          return;
        }
      } catch (error) {
        if (disposed || target.controller.signal.aborted) return;
        update(target, { error: errorCode(error) });
      }
      if (!disposed && !target.controller.signal.aborted) timer = setTimeout(poll, 1000);
    };
    timer = setTimeout(poll, 500);
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [visible.auth?.state, engineId, reloadAfterAuth, update]);
  const verifyBeforeSend = useCallback(async () => {
    const previous = stateRef.current.prepared;
    const preview = stateRef.current.preview;
    const target = current.current;
    if (!enabled) return true;
    if (stateRef.current.error || current.current.busy || stateRef.current.auth?.state === "authenticating" ||
        previous?.configOptions.some(needsModelChoice))
      return false;
    let data = await prepare();
    if (!data || runningRef.current || current.current !== target) return false;
    // Refresh can return no preview (or the user may send before it arrives).
    // Never let that silently discard an explicit draft choice.
    const selections = draftSelections.current.get(target.scope) || [];
    if (!selections.length && data.configOptions.some(needsModelChoice)) return false;
    if ((!previous && selections.length) || (preview && previous && changedPermissions(previous, data, selections))) {
      update(target, { error: "session_configuration_stale" });
      return false;
    }
    if (preview && previous) {
      target.busy = true;
      update(target, { busy: true });
      try {
        let modelChanged = false;
        for (const desired of sessionOptions(previous)) {
          if (current.current !== target || target.controller.signal.aborted || runningRef.current) return false;
          const option = sessionOptions(data).find((item) => item.id === desired.id);
          const selection = selections.find(item => item.configId === desired.id && item.value === desired.currentValue);
          // A confirmed model switch owns its new effort default, unless the user chose one.
          if (modelChanged && desired.category === "thought_level" && !selection && (!option || option.category === desired.category))
            continue;
          if (!option || option.category !== desired.category ||
              (selection && !acceptsChoice(option, selection.value, selection.confirmed))) {
            update(target, { prepared: data, error: "session_configuration_stale" });
            return false;
          }
          if (option.currentValue !== desired.currentValue) {
            if (!selection) {
              update(target, { prepared: data, error: "session_configuration_stale" });
              return false;
            }
            data = await confirmSelection(
              data, option, desired.currentValue, target.controller.signal, selection.confirmed,
            );
            if (desired.category === "model") modelChanged = true;
          }
        }
        // A mode change can reset the model selected in an earlier response.
        const confirmed = sessionOptions(data);
        if (selections.some(({ configId, category, value }) =>
          !confirmed.some((item) => item.id === configId && item.category === category && item.currentValue === value))) {
          update(target, { prepared: data, error: "session_configuration_stale" });
          return false;
        }
        update(target, { prepared: data, preview: false });
        draftSelections.current.delete(target.scope);
        return !confirmed.some(needsModelChoice) && !target.controller.signal.aborted && current.current === target && !runningRef.current;
      } catch (error) {
        const code = errorCode(error);
        if (code === "auth_required") await showLogin(target);
        else update(target, { prepared: data, error: code });
        return false;
      } finally {
        target.busy = false;
        update(target, { busy: false });
      }
    }
    // Rehydrating an idle session changes its handle, not the user's choices.
    if (previous && ((data.preparationId === previous.preparationId && data.configRevision !== previous.configRevision) ||
        JSON.stringify(sessionOptions(data)) !== JSON.stringify(sessionOptions(previous)))) {
      update(current.current, { error: "session_configuration_stale" });
      return false;
    }
    return true;
  }, [enabled, prepare, update, showLogin]);
  return {
    ...visible,
    prepare,
    configure,
    refreshAuth,
    startAuth,
    cancelAuth,
    verifyBeforeSend,
    canSend:
      !enabled || (!visible.busy && !visible.error && !running && visible.auth?.state !== "authenticating" &&
        !visible.prepared?.configOptions.some(needsModelChoice)),
    pendingChatId: current.current.scope === scope ? current.current.chatId : effectiveChatId,
  };
}
