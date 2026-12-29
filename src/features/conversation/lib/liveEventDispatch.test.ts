/** @jest-environment jsdom */
import { appReducer, createInitialState } from '@/app/state/AppContext';
import type { AppAction, AppState } from '@/app/state/AppContext';
import { processStreamEvent } from '@/features/events/lib/eventProcessor';
import type { AgentEvent } from '@/shared/contracts/agentEvents';
import { buildChatReplayProjection } from './chatReplayProjection';
import { applyLiveEventCommand } from './liveEventDispatch';
import { createLiveProcessorState, createLocalCacheFromState } from './liveEventCache';

it('shows the published edit once and does not reopen its floating card on reattach', () => {
  const owner = { chatId: 'chat-1', runId: 'run-1', toolId: 'edit-1', timestamp: 1_710_000_000_000 };
  const file = { type: 'file', artifactId: 'md', name: 'draft.md', url: '@chat/artifacts/run-1/draft.md', mimeType: 'text/markdown' };
  const published = { ...owner, type: 'artifact.publish', artifacts: [file] };
  let state: AppState = { ...createInitialState(), chatId: owner.chatId, runId: owner.runId };
  const cache = createLocalCacheFromState(state);
  function receive(event: AgentEvent) {
    const commands = processStreamEvent(event, createLiveProcessorState(cache, state), { mode: 'live', reasoningExpandedDefault: false });
    for (const command of commands) {
      applyLiveEventCommand({ command, cache, state, dispatch: action => { state = appReducer(state, action); } });
    }
  }
  receive({ ...owner, type: 'tool.result', toolName: 'edit', result: JSON.stringify({ filePath: 'draft.md' }) } as AgentEvent);
  expect(state.artifacts).toHaveLength(0);
  receive(published as AgentEvent);
  receive(published as AgentEvent);
  expect(state.artifacts).toMatchObject([{ artifactId: 'md', artifact: { url: file.url } }]);

  const replay = buildChatReplayProjection(owner.chatId, {
    events: [published], artifact: { items: [{ ...file, publishedAt: owner.timestamp }] },
  });
  state = { ...state, artifacts: replay.state.artifacts };
  receive(published as AgentEvent);
  expect(state.artifacts).toMatchObject([{ artifactId: 'md', source: 'chat', artifact: { url: file.url } }]);
});

it.each([false, true])('applies a live plan with resetRuntime=%s without touching task or display state', (resetRuntime) => {
  const initial: AppState = { ...createInitialState(),
    planRuntimeByTaskId: new Map([['task', { status: 'running', updatedAt: 1, error: '' }]]),
    planCurrentRunningTaskId: 'task', planLastTouchedTaskId: 'task',
    planExpanded: true,
  };
  let state = initial;
  const actions: AppAction[] = [];
  const plan = { planId: 'next', plan: [] };
  applyLiveEventCommand({ command: { cmd: 'SET_PLAN', plan, resetRuntime },
    cache: createLocalCacheFromState(state), state,
    dispatch: action => { actions.push(action); state = appReducer(state, action); },
  });
  expect(actions.map(action => action.type)).toEqual(resetRuntime ? ['RESET_PLAN_RUNTIME', 'SET_PLAN'] : ['SET_PLAN']);
  expect(state.plan).toBe(plan);
  expect(state.planRuntimeByTaskId.size).toBe(resetRuntime ? 0 : 1);
  expect(state.planCurrentRunningTaskId).toBe(resetRuntime ? '' : 'task');
  expect(state.planLastTouchedTaskId).toBe(resetRuntime ? '' : 'task');
  expect(initial.planRuntimeByTaskId.size).toBe(1);
  expect(state.taskItemsById).toBe(initial.taskItemsById);
  expect(state.activeTaskIds).toBe(initial.activeTaskIds);
  expect(state.planExpanded).toBe(true);
});
