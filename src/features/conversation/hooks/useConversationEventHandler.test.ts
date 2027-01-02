import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createInitialState } from '@/app/state/AppContext';
import { appReducer } from '@/app/state/reducer';
import { readComposerAccessLevel, readComposerAccessOverride, readComposerQueryAccessLevel, resolveComposerAccessScope } from '@/features/composer/lib/composerAccessLevel';
import type { AgentEvent } from "@/shared/contracts/agentEvents";
import type { TimelineNode } from "@/features/timeline/lib/timelineState";
import type { EventCommand } from '@/features/events/lib/eventProcessorTypes';
import {
  reduceActiveAwaiting,
  reduceAwaitingRuntime,
} from '@/features/tools/lib/awaitingRuntime';
import { processStreamEvent } from '@/features/events/lib/eventProcessor';
import {
  buildAwaitingPlanningModeAction,
  createLiveProcessorState,
  createLocalCacheFromState,
  resolveAwaitingSubmitRuntimeContext,
  shouldSyncLiveCache,
  useConversationEventHandler,
} from '@/features/conversation/hooks/useConversationEventHandler';
import {
  clearAllAwaitingSubmitIdsForTest,
  rememberAwaitingSubmitId,
} from '@/features/tools/lib/awaitingSubmitTracker';

jest.mock('@/app/state/AppContext', () => {
  const actual = jest.requireActual('@/app/state/AppContext');
  return {
    ...actual,
    useAppContext: jest.fn(),
  };
});

const { useAppContext } = jest.requireMock('@/app/state/AppContext') as {
  useAppContext: jest.Mock;
};

function applyCommands(
  state: ReturnType<typeof createInitialState>,
  commands: EventCommand[],
): void {
  for (const command of commands) {
    switch (command.cmd) {
      case 'SET_CONTENT_NODE_ID':
        state.contentNodeById.set(command.contentId, command.nodeId);
        state.timelineCounter += 1;
        break;
      case 'SET_REASONING_NODE_ID':
        state.reasoningNodeById.set(command.reasoningId, command.nodeId);
        state.timelineCounter += 1;
        break;
      case 'SET_TOOL_NODE_ID':
        state.toolNodeById.set(command.toolId, command.nodeId);
        state.timelineCounter += 1;
        break;
      case 'SET_TIMELINE_NODE':
        state.timelineNodes.set(command.id, command.node);
        break;
      case 'APPEND_TIMELINE_ORDER':
        state.timelineOrder.push(command.nodeId);
        break;
      case 'SET_TOOL_STATE':
        state.toolStates.set(command.toolId, command.state);
        break;
      case 'SET_ACTIVE_REASONING_KEY':
        state.activeReasoningKey = command.key;
        break;
      case 'SET_CHAT_ID':
        state.chatId = command.chatId;
        break;
      case 'SET_RUN_ID':
        state.runId = command.runId;
        break;
      default:
        break;
    }
  }
}

function installSessionStorage(): () => void {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const store: Record<string, string> = {};
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      location: {
        pathname: '/',
        search: '',
      },
      sessionStorage: {
        getItem: (key: string) =>
          Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null,
        removeItem: (key: string) => {
          delete store[key];
        },
        setItem: (key: string, value: string) => {
          store[key] = value;
        },
      },
    },
  });
  return () => {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
      return;
    }
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: originalWindow,
    });
  };
}

describe('shouldSyncLiveCache', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: () => '',
      },
    });
  });

  it('requests cache rebuild when restored state text is ahead of cached node text', () => {
    const baseState = createInitialState();
    const contentNode: TimelineNode = {
      id: 'content_0',
      kind: 'content',
      contentId: 'content_1',
      text: 'Hello world',
      segments: [],
      ts: 100,
    };
    const state = {
      ...baseState,
      chatId: 'chat_1',
      runId: 'run_1',
      timelineCounter: 1,
      timelineNodes: new Map([['content_0', contentNode]]),
      timelineOrder: ['content_0'],
      contentNodeById: new Map([['content_1', 'content_0']]),
    };

    const cache = createLocalCacheFromState(state);
    cache.nodeText.set('content_0', 'Hello');
    cache.nodeById.set('content_0', { ...contentNode, text: 'Hello' });

    expect(shouldSyncLiveCache(cache, state)).toBe(true);
  });

  it('does not rebuild when live cache text is ahead of state during streaming', () => {
    const baseState = createInitialState();
    const contentNode: TimelineNode = {
      id: 'content_0',
      kind: 'content',
      contentId: 'content_1',
      text: 'Hello',
      segments: [],
      ts: 100,
    };
    const state = {
      ...baseState,
      chatId: 'chat_1',
      runId: 'run_1',
      streaming: true,
      timelineCounter: 1,
      timelineNodes: new Map([['content_0', contentNode]]),
      timelineOrder: ['content_0'],
      contentNodeById: new Map([['content_1', 'content_0']]),
    };

    const cache = createLocalCacheFromState(state);
    cache.nodeText.set('content_0', 'Hello world');
    cache.nodeById.set('content_0', { ...contentNode, text: 'Hello world' });

    expect(shouldSyncLiveCache(cache, state, true)).toBe(false);
  });

  it('keeps live-only nodes authoritative until React batched state catches up', () => {
    const baseState = createInitialState();
    const state = {
      ...baseState,
      chatId: 'chat_1',
      runId: 'run_1',
      streaming: true,
      timelineCounter: 1,
      timelineNodes: new Map<string, TimelineNode>(),
      timelineOrder: ['content_0'],
      contentNodeById: new Map<string, string>(),
    };
    const contentNode: TimelineNode = {
      id: 'content_0',
      kind: 'content',
      contentId: 'content_1',
      text: 'Hello from the live stream',
      segments: [],
      ts: 100,
    };

    const cache = createLocalCacheFromState(state);
    cache.contentNodeById.set('content_1', 'content_0');
    cache.nodeById.set('content_0', contentNode);
    cache.nodeText.set('content_0', contentNode.text);

    expect(shouldSyncLiveCache(cache, state, true)).toBe(false);
    expect(createLiveProcessorState(cache, state).getNodeText('content_0')).toBe(
      'Hello from the live stream',
    );
  });

  it('keeps live awaiting state authoritative until React state catches up', () => {
    const baseState = createInitialState();
    const state = {
      ...baseState,
      chatId: 'chat_1',
      runId: 'run_1',
      streaming: true,
      timelineOrder: ['message_1'],
      activeAwaiting: null,
    };

    const cache = createLocalCacheFromState(state);
    cache.activeAwaiting = reduceActiveAwaiting(cache.activeAwaiting, {
      type: 'awaiting.ask',
      runId: 'run_1',
      awaitingId: 'await_1',
      mode: 'question',
    });

    expect(cache.activeAwaiting).toMatchObject({
      awaitingId: 'await_1',
      questions: [],
    });
    expect(shouldSyncLiveCache(cache, state, true)).toBe(false);

    expect(cache.activeAwaiting?.questions).toHaveLength(0);
  });

  it('keeps queued live awaitings authoritative until React state catches up', () => {
    const baseState = createInitialState();
    const state = {
      ...baseState,
      chatId: 'chat_1',
      runId: 'run_1',
      streaming: true,
      timelineOrder: ['message_1'],
      activeAwaiting: null,
      pendingAwaitings: [],
    };

    const cache = createLocalCacheFromState(state);
    let runtime = reduceAwaitingRuntime(
      {
        activeAwaiting: cache.activeAwaiting,
        pendingAwaitings: cache.pendingAwaitings,
      },
      {
        type: 'awaiting.ask',
        runId: 'run_1',
        awaitingId: 'await_1',
        mode: 'question',
        questions: [
          {
            id: 'q1',
            type: 'text',
            question: '第一个问题',
          },
        ],
      },
    );
    cache.activeAwaiting = runtime.activeAwaiting;
    cache.pendingAwaitings = runtime.pendingAwaitings;
    runtime = reduceAwaitingRuntime(
      {
        activeAwaiting: cache.activeAwaiting,
        pendingAwaitings: cache.pendingAwaitings,
      },
      {
        type: 'awaiting.ask',
        runId: 'run_1',
        awaitingId: 'await_2',
        mode: 'question',
        questions: [
          {
            id: 'q2',
            type: 'text',
            question: '第二个问题',
          },
        ],
      },
    );
    cache.activeAwaiting = runtime.activeAwaiting;
    cache.pendingAwaitings = runtime.pendingAwaitings;

    expect(cache.activeAwaiting).toMatchObject({
      awaitingId: 'await_1',
    });
    expect(cache.pendingAwaitings).toHaveLength(1);
    expect(cache.pendingAwaitings[0]).toMatchObject({
      awaitingId: 'await_2',
    });
    expect(shouldSyncLiveCache(cache, state, true)).toBe(false);
  });

  it('ignores awaiting.ask sessions when mode is omitted', () => {
    const baseState = createInitialState();
    const state = {
      ...baseState,
      chatId: 'chat_1',
      runId: 'run_1',
      streaming: true,
      timelineOrder: ['message_1'],
      activeAwaiting: null,
    };

    const cache = createLocalCacheFromState(state);
    cache.activeAwaiting = reduceActiveAwaiting(cache.activeAwaiting, {
      type: 'awaiting.ask',
      runId: 'run_1',
      awaitingId: 'await_1',
      questions: [
        {
          type: 'select',
          question: '您希望我演示哪种提问式确认场景？',
          options: [
            {
              label: '通用确认',
              description: '日常事务确认',
            },
          ],
        },
      ],
    });

    expect(cache.activeAwaiting).toBeNull();
    expect(shouldSyncLiveCache(cache, state, true)).toBe(false);
  });

  it('rebuilds when React state has hydrated questions for the same awaiting session', () => {
    const baseState = createInitialState();
    const state = {
      ...baseState,
      chatId: 'chat_1',
      runId: 'run_1',
      streaming: true,
      timelineOrder: ['message_1'],
      activeAwaiting: {
        key: 'run_1#await_1',
        awaitingId: 'await_1',
        runId: 'run_1',
        timeout: 60,
        mode: 'question' as const,
        questions: [
          {
            id: 'continue',
            type: 'select' as const,
            question: '继续执行吗？',
            options: [
              {
                label: '继续',
                description: '允许继续执行',
              },
            ],
          },
        ],
      },
    };

    const cache = createLocalCacheFromState({
      ...state,
      activeAwaiting: {
        ...state.activeAwaiting,
        questions: [],
      },
    });

    expect(shouldSyncLiveCache(cache, state)).toBe(true);
  });

  it('marks awaiting as remote answered when awaiting.answer matches the active dialog', () => {
    const current = {
      key: 'run_1#await_1',
      awaitingId: 'await_1',
      runId: 'run_1',
      timeout: 60,
      mode: 'question' as const,
      questions: [
        {
          id: 'continue',
          type: 'select' as const,
          question: '继续执行吗？',
          options: [
            {
              label: '继续',
              description: '允许继续执行',
            },
          ],
        },
      ],
    };

    const next = reduceActiveAwaiting(current, {
      type: 'awaiting.answer',
      awaitingId: 'await_1',
      runId: 'run_1',
      status: 'answered',
    });

    expect(next).toMatchObject({
      awaitingId: 'await_1',
      resolutionReason: 'remote_answered',
    });
    expect(next?.questions).toHaveLength(1);
  });

  it('rebuilds cache when html awaiting runtime state is patched in React state', () => {
    const baseState = createInitialState();
    const state = {
      ...baseState,
      chatId: 'chat_1',
      runId: 'run_1',
      streaming: true,
      timelineOrder: ['message_1'],
      activeAwaiting: {
        key: 'run_1#await_1',
        awaitingId: 'await_1',
        runId: 'run_1',
        timeout: 60,
        mode: 'form' as const,
        viewKey: 'leave_form',
        viewRenderer: 'html' as const,
        forms: [
          {
            id: 'leave_form',
            action: '提交请假申请',
            form: null,
          },
        ],
        loading: false,
        loadError: '',
        viewHtml: '<html><body>form</body></html>',
      },
    };

    const cache = createLocalCacheFromState({
      ...state,
      activeAwaiting: {
        ...state.activeAwaiting,
        viewHtml: '',
      },
    });

    expect(shouldSyncLiveCache(cache, state)).toBe(true);
  });

  it('rebuilds cache when awaiting pendingSubmitId is patched in React state', () => {
    const baseState = createInitialState();
    const state = {
      ...baseState,
      chatId: 'chat_1',
      runId: 'run_1',
      streaming: true,
      timelineOrder: ['message_1'],
      activeAwaiting: {
        key: 'run_1#await_1',
        awaitingId: 'await_1',
        runId: 'run_1',
        timeout: 60,
        mode: 'question' as const,
        questions: [
          {
            id: 'q1',
            type: 'text' as const,
            question: '目标是什么？',
          },
        ],
        pendingSubmitId: 'submit_1',
      },
    };

    const cache = createLocalCacheFromState({
      ...state,
      activeAwaiting: {
        ...state.activeAwaiting,
        pendingSubmitId: undefined,
      },
    });

    expect(shouldSyncLiveCache(cache, state)).toBe(true);
  });

  it('resolves submitId from tracker for live awaiting.answer events', () => {
    const restoreWindow = installSessionStorage();
    try {
      clearAllAwaitingSubmitIdsForTest();
      rememberAwaitingSubmitId('run_1', 'await_1', 'submit_1');
      const state = {
        ...createInitialState(),
        chatId: 'chat_1',
        runId: 'run_1',
        activeAwaiting: {
          key: 'run_1#await_1',
          awaitingId: 'await_1',
          runId: 'run_1',
          timeout: 60,
          mode: 'question' as const,
          questions: [
            {
              id: 'q1',
              type: 'text' as const,
              question: '目标是什么？',
            },
          ],
        },
      };
      const cache = createLocalCacheFromState(state);

      expect(
        resolveAwaitingSubmitRuntimeContext({
          event: {
            type: 'awaiting.answer',
            runId: 'run_1',
            awaitingId: 'await_1',
            submitId: 'submit_1',
          },
          cache,
          state,
        }),
      ).toEqual({
        awaitingRunId: 'run_1',
        awaitingId: 'await_1',
        pendingSubmitId: 'submit_1',
      });
    } finally {
      clearAllAwaitingSubmitIdsForTest();
      restoreWindow();
    }
  });

  it('resolves awaiting answer runtime context from queued awaitings', () => {
    const state = {
      ...createInitialState(),
      chatId: 'chat_1',
      runId: 'run_1',
      activeAwaiting: {
        key: 'run_1#await_active',
        awaitingId: 'await_active',
        runId: 'run_1',
        agentKey: 'demo-agent',
        timeout: 60,
        mode: 'question' as const,
        questions: [
          {
            id: 'active',
            type: 'text' as const,
            question: '当前问题',
          },
        ],
      },
      pendingAwaitings: [
        {
          key: 'run_2#await_queued',
          awaitingId: 'await_queued',
          runId: 'run_2',
          agentKey: 'demo-agent',
          timeout: 60,
          mode: 'question' as const,
          questions: [
            {
              id: 'queued',
              type: 'text' as const,
              question: '队列问题',
            },
          ],
        },
      ],
    };
    const cache = createLocalCacheFromState(state);

    expect(
      resolveAwaitingSubmitRuntimeContext({
        event: {
          type: 'awaiting.answer',
          awaitingId: 'await_queued',
        },
        cache,
        state,
      }),
    ).toEqual({
      awaitingRunId: 'run_2',
      awaitingId: 'await_queued',
      pendingSubmitId: '',
    });
  });

  it('rebuilds cache when html awaiting mode or form data changes in React state', () => {
    const baseState = createInitialState();
    const state = {
      ...baseState,
      chatId: 'chat_1',
      runId: 'run_1',
      streaming: true,
      timelineOrder: ['message_1'],
      activeAwaiting: {
        key: 'run_1#await_1',
        awaitingId: 'await_1',
        runId: 'run_1',
        timeout: 60,
        mode: 'form' as const,
        viewKey: 'leave_form',
        viewRenderer: 'html' as const,
        forms: [
          {
            id: 'leave_form',
            action: '提交请假申请',
            form: {
              employee_id: 'E1001',
            },
          },
        ],
        loading: false,
        loadError: '',
        viewHtml: '<html><body>form</body></html>',
      },
    };

    const cache = createLocalCacheFromState({
      ...state,
      activeAwaiting: {
        ...state.activeAwaiting,
        forms: [
          {
            id: 'leave_form',
            action: '提交请假申请',
            form: null,
          },
        ],
      },
    });

    expect(shouldSyncLiveCache(cache, state)).toBe(true);
  });
});

describe('useConversationEventHandler live chat binding', () => {
  it('uses delivery metadata for the active Chat without changing its owner', () => {
    const restoreWindow = installSessionStorage();
    try {
      const stateRef = {current:createInitialState()};
      stateRef.current.chatId = 'chat_1';
      stateRef.current.chats = [{chatId:'chat_1',agentKey:'example-agent'}];
      const dispatch = jest.fn(action => {stateRef.current = appReducer(stateRef.current,action);});
      useAppContext.mockReturnValue({dispatch,stateRef});
      let handler: ReturnType<typeof useConversationEventHandler> | null = null;
      const Harness = () => {handler = useConversationEventHandler();return null;};
      renderToStaticMarkup(React.createElement(Harness));
      handler!.handleEvent({type:'run.start',chatId:'chat_1',runId:'run_1',agentKey:'example-agent',timestamp:100,display:{defaultDetail:'simple',effectiveDetail:'detailed'}});
      expect(stateRef.current.chats[0]).toMatchObject({agentKey:'example-agent',display:{defaultDetail:'simple',effectiveDetail:'detailed'}});
      handler!.handleEvent({type:'run.start',chatId:'chat_1',runId:'run_summary',agentKey:'example-agent',timestamp:101,display:{defaultDetail:'summary',effectiveDetail:'summary'}});
      expect(stateRef.current.chats[0]).toMatchObject({display:{defaultDetail:'summary',effectiveDetail:'summary'}});
      handler!.handleEvent({type:'run.start',chatId:'other',runId:'run_2',timestamp:101,display:{defaultDetail:'detailed',effectiveDetail:'detailed'}});
      expect(stateRef.current.chats).toHaveLength(1);
    } finally {restoreWindow();}
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('syncs inherited and changed permissions while ignoring stale and unrelated events', () => {
    const restoreWindow = installSessionStorage();
    try {
      const stateRef = { current: createInitialState() };
      stateRef.current.chatId = 'chat_1';
      stateRef.current.streaming = true;
      const dispatch = jest.fn(action => { stateRef.current = appReducer(stateRef.current, action); });
      useAppContext.mockReturnValue({ dispatch, stateRef });
      let handler: ReturnType<typeof useConversationEventHandler> | null = null;
      const Harness = () => { handler = useConversationEventHandler(); return null; };
      renderToStaticMarkup(React.createElement(Harness));
      const target = { scope: resolveComposerAccessScope(stateRef.current.accessToken), chatId: 'chat_1', agentKey: '' };
      handler!.handleEvent({ type: 'request.query', chatId: 'chat_1', runId: 'run_1', agentKey: 'example-agent', accessLevel: 'auto_approve', timestamp: 100 });
      handler!.handleEvent({ type: 'run.start', chatId: 'chat_1', runId: 'run_1', agentKey: 'example-agent', timestamp: 101 });
      expect(stateRef.current.runtimeAccessLevelByRun?.[JSON.stringify([target.scope, target.chatId, 'run_1'])]?.accessLevel).toBe('auto_approve');
      expect(readComposerAccessLevel(stateRef.current, target)).toBe('ask_for_approval');
      expect(readComposerAccessOverride(stateRef.current, target)).toBeUndefined();
      handler!.handleEvent({ type: 'run.access_level.changed', chatId: 'chat_1', runId: 'run_1', accessLevel: 'full_access', chatAccessUpdated: true, version: 3, timestamp: 102 });
      expect(stateRef.current.runtimeAccessLevelByRun?.[JSON.stringify([target.scope, target.chatId, 'run_1'])]?.accessLevel).toBe('full_access');
      expect(readComposerAccessLevel(stateRef.current, target)).toBe('full_access');
      expect(readComposerAccessOverride(stateRef.current, target)).toBe('full_access');
      handler!.handleEvent({ type: 'run.access_level.changed', chatId: 'chat_1', runId: 'run_1', accessLevel: 'ask_for_approval', version: 2, timestamp: 103 });
      handler!.handleEvent({ type: 'run.access_level.changed', chatId: 'chat_1', runId: 'other-run', accessLevel: 'ask_for_approval', version: 4, timestamp: 104 });
      handler!.handleEvent({ type: 'request.query', chatId: 'chat_1', runId: 'child', taskId: 'task', accessLevel: 'ask_for_approval', timestamp: 105 });
      expect(stateRef.current.runtimeAccessLevelByRun?.[JSON.stringify([target.scope, target.chatId, 'run_1'])]?.accessLevel).toBe('full_access');
      expect(stateRef.current.currentChatActiveRun).toMatchObject({ accessLevel: 'full_access', accessLevelVersion: 3 });
      handler!.handleEvent({ type: 'run.access_level.changed', chatId: 'chat_1', runId: 'run_1', accessLevel: 'auto_approve', chatAccessUpdated: false, version: 4, timestamp: 106 });
      expect(stateRef.current.currentChatActiveRun).toMatchObject({ accessLevel: 'auto_approve', accessLevelVersion: 4 });
      handler!.handleEvent({ type: 'run.complete', chatId: 'chat_1', runId: 'run_1', timestamp: 107 });
      expect(stateRef.current.currentChatActiveRun).toBeNull();
      expect(readComposerAccessLevel(stateRef.current, target)).toBe('full_access');
      expect(readComposerQueryAccessLevel(stateRef.current, target)).toBeUndefined();
    } finally {
      restoreWindow();
    }
  });

  it.each(['run.complete', 'run.error', 'run.cancel'])('preserves successful tool results after %s', (type) => {
    const state = createInitialState();
    state.chatId = 'chat_1';
    state.runId = 'run_1';
    state.streaming = true;
    const dispatch = jest.fn();
    useAppContext.mockReturnValue({ dispatch, stateRef: { current: state } });
    let handler: ReturnType<typeof useConversationEventHandler> | null = null;
    const Harness = () => { handler = useConversationEventHandler(); return null; };
    renderToStaticMarkup(React.createElement(Harness));
    handler!.handleEvent({ type: 'tool.result', toolId: 'tool_1', result: 'done', timestamp: 100 });
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: 'SET_TIMELINE_NODE', node: expect.objectContaining({ status: 'success' }),
    }));
    dispatch.mockClear();
    handler!.handleEvent({ type, chatId: 'chat_1', runId: 'run_1', timestamp: 200 });
    expect(dispatch.mock.calls.filter(([action]) => action.type === 'SET_TIMELINE_NODE' && action.node.kind === 'tool')).toEqual([]);
  });

  it('binds the visible chat when run.start is the first event carrying chatId', () => {
    const state = createInitialState();
    state.streaming = true;
    state.workerSelectionKey = 'agent:demo-agent';
    const dispatch = jest.fn((action) => {
      if (action.type === 'SET_CHAT_ID') {
        state.chatId = action.chatId;
      }
      if (action.type === 'SET_RUN_ID') {
        state.runId = action.runId;
      }
    });
    useAppContext.mockReturnValue({
      dispatch,
      stateRef: { current: state },
    });

    let eventHandler: ReturnType<typeof useConversationEventHandler> | null = null;
    const Harness = () => {
      eventHandler = useConversationEventHandler();
      return null;
    };
    renderToStaticMarkup(React.createElement(Harness));

    eventHandler?.handleEvent({
      type: 'run.start',
      chatId: 'chat-from-run-start',
      runId: 'run_1',
      agentKey: 'demo-agent',
      timestamp: 100,
    });

    expect(dispatch).toHaveBeenCalledWith({
      type: 'SET_CHAT_ID',
      chatId: 'chat-from-run-start',
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: 'SET_CHAT_AGENT_BY_ID',
      chatId: 'chat-from-run-start',
      agentKey: 'demo-agent',
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: 'SET_CURRENT_CHAT_ACTIVE_RUN',
      activeRun: {
        chatId: 'chat-from-run-start',
        runId: 'run_1',
        agentKey: 'demo-agent',
        owner: { kind: 'agent', agentKey: 'demo-agent' },
      },
    });
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({
      type: 'SET_EDITING_MODE',
    }));
  });

  it('keeps request.query editing metadata from changing activeRun or the composer switch', () => {
    const state = createInitialState();
    state.streaming = true;
    state.editingMode = false;
    state.workerSelectionKey = 'agent:demo-agent';
    const dispatch = jest.fn();
    useAppContext.mockReturnValue({
      dispatch,
      stateRef: { current: state },
    });

    let eventHandler: ReturnType<typeof useConversationEventHandler> | null = null;
    const Harness = () => {
      eventHandler = useConversationEventHandler();
      return null;
    };
    renderToStaticMarkup(React.createElement(Harness));

    eventHandler?.handleEvent({
      type: 'request.query',
      chatId: 'chat_1',
      runId: 'run_1',
      agentKey: 'demo-agent',
      message: 'edit',
      editingMode: true,
      timestamp: 90,
    });
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({
      type: 'SET_CURRENT_CHAT_ACTIVE_RUN',
      activeRun: expect.objectContaining({ editingMode: true }),
    }));
    eventHandler?.handleEvent({
      type: 'run.start',
      chatId: 'chat_1',
      runId: 'run_1',
      agentKey: 'demo-agent',
      timestamp: 100,
    });

    expect(dispatch).toHaveBeenCalledWith({
      type: 'SET_CURRENT_CHAT_ACTIVE_RUN',
      activeRun: expect.objectContaining({
        chatId: 'chat_1',
        runId: 'run_1',
      }),
    });
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({
      type: 'SET_EDITING_MODE',
    }));
  });
});

describe('buildAwaitingPlanningModeAction', () => {
  it('does not close planning mode when a plan awaiting is shown', () => {
    expect(
      buildAwaitingPlanningModeAction({
        event: {
          type: 'awaiting.ask',
          chatId: 'chat_1',
          runId: 'run_1',
          awaitingId: 'await_1',
          mode: 'planning',
        },
        chatId: 'chat_1',
        planningMode: true,
      }),
    ).toBeNull();
  });

  it('closes planning mode for non-plan awaiting asks', () => {
    expect(
      buildAwaitingPlanningModeAction({
        event: {
          type: 'awaiting.ask',
          chatId: 'chat_1',
          runId: 'run_1',
          awaitingId: 'await_1',
          mode: 'question',
        },
        chatId: 'chat_1',
        planningMode: true,
      }),
    ).toEqual({
      type: 'SET_PLANNING_MODE',
      chatId: 'chat_1',
      enabled: false,
      persist: true,
    });
  });

  it('syncs planning mode from plan answer decisions', () => {
    expect(
      buildAwaitingPlanningModeAction({
        event: {
          type: 'awaiting.answer',
          chatId: 'chat_1',
          runId: 'run_1',
          awaitingId: 'await_1',
          status: 'answered',
          planning: { id: 'confirm', decision: 'approve' },
        },
        chatId: 'chat_1',
        planningMode: true,
      }),
    ).toEqual({
      type: 'SET_PLANNING_MODE',
      chatId: 'chat_1',
      enabled: false,
      persist: true,
    });

    expect(
      buildAwaitingPlanningModeAction({
        event: {
          type: 'awaiting.answer',
          chatId: 'chat_1',
          runId: 'run_1',
          awaitingId: 'await_1',
          status: 'answered',
          planning: { id: 'confirm', decision: 'reject' },
        },
        chatId: 'chat_1',
        planningMode: false,
      }),
    ).toEqual({
      type: 'SET_PLANNING_MODE',
      chatId: 'chat_1',
      enabled: true,
      persist: true,
    });
  });

  it('ignores awaiting answers without plan decisions', () => {
    expect(
      buildAwaitingPlanningModeAction({
        event: {
          type: 'awaiting.answer',
          chatId: 'chat_1',
          runId: 'run_1',
          awaitingId: 'await_1',
          status: 'answered',
          approvals: [{ id: 'approve_1', decision: 'reject' }],
        },
        chatId: 'chat_1',
        planningMode: true,
      }),
    ).toBeNull();
  });
});

describe('usage snapshot events', () => {
  it('do not generate timeline commands', () => {
    const state = createInitialState();
    const commands = processStreamEvent(
      {
        type: 'usage.snapshot',
        chatId: 'chat_1',
        runId: 'run_1',
        model: { key: 'deepseek-chat' },
        usage: {
          current: {
            promptTokens: 10,
            completionTokens: 5,
            totalTokens: 15,
          },
        },
      } as AgentEvent,
      createLiveProcessorState(createLocalCacheFromState(state), state),
      {
        mode: 'live',
        reasoningExpandedDefault: true,
      },
    );

    expect(commands).toEqual([]);
  });
});

describe('createLiveProcessorState', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: () => '',
      },
    });
  });

  it('appends content deltas from cache text when cache is ahead of React state', () => {
    const state = createInitialState();
    const contentNode: TimelineNode = {
      id: 'content_0',
      kind: 'content',
      contentId: 'content_1',
      text: 'ab',
      segments: [],
      ts: 100,
    };
    state.chatId = 'chat_1';
    state.runId = 'run_1';
    state.streaming = true;
    state.timelineCounter = 1;
    state.timelineNodes.set(contentNode.id, contentNode);
    state.timelineOrder.push(contentNode.id);
    state.contentNodeById.set('content_1', contentNode.id);

    const cache = createLocalCacheFromState(state);
    cache.nodeText.set(contentNode.id, 'abc');
    cache.nodeById.set(contentNode.id, { ...contentNode, text: 'abc' });

    const commands = processStreamEvent(
      { type: 'content.delta', contentId: 'content_1', delta: 'd' },
      createLiveProcessorState(cache, state),
      { mode: 'live', reasoningExpandedDefault: true },
    );

    expect(commands).toContainEqual({
      cmd: 'SET_TIMELINE_NODE',
      id: 'content_0',
      node: expect.objectContaining({
        kind: 'content',
        contentId: 'content_1',
        text: 'abcd',
      }),
    });
  });

  it('appends reasoning deltas from cache text when cache is ahead of React state', () => {
    const state = createInitialState();
    const thinkingNode: TimelineNode = {
      id: 'thinking_0',
      kind: 'thinking',
      text: 'ab',
      status: 'running',
      expanded: true,
      ts: 100,
    };
    state.chatId = 'chat_1';
    state.runId = 'run_1';
    state.streaming = true;
    state.timelineCounter = 1;
    state.timelineNodes.set(thinkingNode.id, thinkingNode);
    state.timelineOrder.push(thinkingNode.id);
    state.reasoningNodeById.set('reasoning_1', thinkingNode.id);
    state.activeReasoningKey = 'reasoning_1';

    const cache = createLocalCacheFromState(state);
    cache.nodeText.set(thinkingNode.id, 'abc');
    cache.nodeById.set(thinkingNode.id, { ...thinkingNode, text: 'abc' });

    const commands = processStreamEvent(
      { type: 'reasoning.delta', reasoningId: 'reasoning_1', delta: 'd' },
      createLiveProcessorState(cache, state),
      { mode: 'live', reasoningExpandedDefault: true },
    );

    expect(commands).toContainEqual({
      cmd: 'SET_TIMELINE_NODE',
      id: 'thinking_0',
      node: expect.objectContaining({
        kind: 'thinking',
        text: 'abcd',
        status: 'running',
      }),
    });
  });

  it.each([true, false])('keeps manual reasoning expansion %s while streaming cache is ahead of React state', (expanded) => {
    const state = createInitialState();
    const thinkingNode: TimelineNode = {
      id: 'thinking_0',
      kind: 'thinking',
      text: 'ab',
      status: 'running',
      expanded: !expanded,
      ts: 100,
      startedAt: 100,
    };
    state.chatId = 'chat_1';
    state.runId = 'run_1';
    state.streaming = true;
    state.timelineCounter = 1;
    state.timelineNodes.set(thinkingNode.id, thinkingNode);
    state.timelineOrder.push(thinkingNode.id);
    state.reasoningNodeById.set('reasoning_1', thinkingNode.id);
    state.activeReasoningKey = 'reasoning_1';

    const cache = createLocalCacheFromState(state);
    cache.nodeText.set(thinkingNode.id, 'abc');
    cache.nodeById.set(thinkingNode.id, {
      ...thinkingNode,
      text: 'abc',
      reasoningLabel: '最新思考标题',
      ts: 200,
    });
    // A click updates React state while newer stream text remains in the cache.
    state.timelineNodes.set(thinkingNode.id, { ...thinkingNode, expanded });
    expect(shouldSyncLiveCache(cache, state, true)).toBe(false);

    let expectedText = 'abc';
    for (const delta of ['d', 'e']) {
      const commands = processStreamEvent(
        { type: 'reasoning.delta', reasoningId: 'reasoning_1', delta },
        createLiveProcessorState(cache, state),
        { mode: 'live', reasoningExpandedDefault: !expanded },
      );
      expectedText += delta;
      expect(commands).toContainEqual({
        cmd: 'SET_TIMELINE_NODE',
        id: thinkingNode.id,
        node: expect.objectContaining({
          text: expectedText,
          expanded,
          status: 'running',
          reasoningLabel: '最新思考标题',
          startedAt: 100,
        }),
      });
      // Keep React state behind, as with consecutive batched stream events.
      for (const command of commands) {
        if (command.cmd === 'SET_TIMELINE_NODE') {
          cache.nodeById.set(command.id, command.node);
          cache.nodeText.set(command.id, command.node.text || '');
        }
      }
    }
  });

  it('allocates a new content node when cache already marks the current node completed', () => {
    const state = createInitialState();
    const contentNode: TimelineNode = {
      id: 'content_0',
      kind: 'content',
      contentId: 'content_1',
      text: 'abc',
      segments: [],
      ts: 100,
    };
    state.chatId = 'chat_1';
    state.runId = 'run_1';
    state.streaming = true;
    state.timelineCounter = 1;
    state.timelineNodes.set(contentNode.id, contentNode);
    state.timelineOrder.push(contentNode.id);
    state.contentNodeById.set('content_1', contentNode.id);

    const cache = createLocalCacheFromState(state);
    cache.nodeById.set(contentNode.id, { ...contentNode, status: 'completed' });

    const commands = processStreamEvent(
      { type: 'content.delta', contentId: 'content_1', delta: 'd' },
      createLiveProcessorState(cache, state),
      { mode: 'live', reasoningExpandedDefault: true },
    );

    expect(commands).toContainEqual({
      cmd: 'SET_CONTENT_NODE_ID',
      contentId: 'content_1',
      nodeId: 'content_1',
    });
    expect(commands).toContainEqual({
      cmd: 'APPEND_TIMELINE_ORDER',
      nodeId: 'content_1',
    });
    expect(commands).toContainEqual({
      cmd: 'SET_TIMELINE_NODE',
      id: 'content_1',
      node: expect.objectContaining({
        kind: 'content',
        contentId: 'content_1',
        text: 'd',
      }),
    });
  });

  it('keeps appending correctly across consecutive live content deltas while state lags behind', () => {
    const state = createInitialState();
    const contentNode: TimelineNode = {
      id: 'content_0',
      kind: 'content',
      contentId: 'content_1',
      text: 'ab',
      segments: [],
      ts: 100,
    };
    state.chatId = 'chat_1';
    state.runId = 'run_1';
    state.streaming = true;
    state.timelineCounter = 1;
    state.timelineNodes.set(contentNode.id, contentNode);
    state.timelineOrder.push(contentNode.id);
    state.contentNodeById.set('content_1', contentNode.id);

    const cache = createLocalCacheFromState(state);
    cache.nodeText.set(contentNode.id, 'abc');
    cache.nodeById.set(contentNode.id, { ...contentNode, text: 'abc' });

    const firstCommands = processStreamEvent(
      { type: 'content.delta', contentId: 'content_1', delta: 'd' },
      createLiveProcessorState(cache, state),
      { mode: 'live', reasoningExpandedDefault: true },
    );
    applyCommands(state, firstCommands);

    const latestNode = firstCommands.find((command) => command.cmd === 'SET_TIMELINE_NODE');
    if (latestNode?.cmd === 'SET_TIMELINE_NODE') {
      cache.nodeById.set(latestNode.id, latestNode.node);
      cache.nodeText.set(latestNode.id, latestNode.node.text || '');
    }

    const secondCommands = processStreamEvent(
      { type: 'content.delta', contentId: 'content_1', delta: 'e' },
      createLiveProcessorState(cache, state),
      { mode: 'live', reasoningExpandedDefault: true },
    );

    expect(secondCommands).toContainEqual({
      cmd: 'SET_TIMELINE_NODE',
      id: 'content_0',
      node: expect.objectContaining({
        kind: 'content',
        contentId: 'content_1',
        text: 'abcde',
      }),
    });
  });
});

describe('request.query input source', () => {
  it('projects live input by origin without waiting for Chat identity', async () => {
    const requests = await import('@/shared/data/api/requests/chats');
    const getChat = jest.spyOn(requests, 'getChat');
    const restoreWindow = installSessionStorage();
    try {
      const stateRef = { current: createInitialState() };
      stateRef.current.chatId = 'main';
      stateRef.current.streaming = true;
      const dispatch = jest.fn(action => { stateRef.current = appReducer(stateRef.current, action); });
      useAppContext.mockReturnValue({ dispatch, stateRef });
      let handler!: ReturnType<typeof useConversationEventHandler>;
      const Harness = () => { handler = useConversationEventHandler(); return null; };
      renderToStaticMarkup(React.createElement(Harness));
      const base = { type: 'request.query', chatId: 'main', agentKey: 'bot', timestamp: 100 };
      handler.handleEvent({ ...base, runId: 'r1', requestId: 'own', message: 'user text', origin: { type: 'user' } } as AgentEvent);
      handler.handleEvent({ ...base, runId: 'r2', requestId: 'child', message: 'child body', origin: { type: 'agent', agentKey: 'bot', chatId: 'worker' }, mailId: 'm1', mailKind: 'reply', mailOrigin: 'agent' } as AgentEvent);
      handler.handleEvent({ ...base, runId: 'r3', requestId: 'other', message: 'letter body', origin: { type: 'agent', agentKey: 'peer', chatId: 'peer-main' }, mailId: 'm2', mailKind: 'letter', mailOrigin: 'agent' } as AgentEvent);
      expect(getChat).not.toHaveBeenCalled();
      expect(stateRef.current.timelineOrder).toEqual(['user_own', 'user_child', 'user_other']);
      expect(stateRef.current.timelineNodes.get('user_own')).toMatchObject({ text: 'user text' });
      expect(stateRef.current.timelineNodes.get('user_own')?.inbound).toBeUndefined();
      expect(stateRef.current.timelineNodes.get('user_child')).toMatchObject({ text: '', inbound: { kind: 'reply', child: true } });
      expect(stateRef.current.timelineNodes.get('user_other')).toMatchObject({ text: 'letter body', inbound: { kind: 'letter', fromAgentKey: 'peer', child: false } });
    } finally { getChat.mockRestore(); restoreWindow(); }
  });
});

it.each(['run.complete', 'run.error', 'run.cancel'] as const)('does not request Chat history on %s', async type => {
  const getChat = jest.spyOn(await import('@/shared/data/api/routedClient'), 'getChat');
  try {
    const stateRef = { current: { ...createInitialState(), chatId: 'chat_1',
      currentAgent: { key: 'agent-a', name: 'Agent A', mode: 'GENERAL' as const } } };
    useAppContext.mockReturnValue({ dispatch: jest.fn(), stateRef });
    let handler!: ReturnType<typeof useConversationEventHandler>;
    const Harness = () => { handler = useConversationEventHandler(); return null; };
    renderToStaticMarkup(React.createElement(Harness));
    handler.handleEvent({ type, chatId: 'chat_1', runId: 'run_1', timestamp: 100 });
    expect(getChat).not.toHaveBeenCalled();
  } finally { getChat.mockRestore(); }
});
