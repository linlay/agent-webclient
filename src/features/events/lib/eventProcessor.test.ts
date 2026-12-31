import { setModelRetryTimeline, setRunActivityTimeline } from "@/features/timeline/lib/timelineState";
import type { AgentEvent } from "@/shared/contracts/agentEvents";
import { upsertFileChange, type FileChangeSummary } from "@/features/overview/lib/overviewState";
import type { Plan, PlanRuntime } from "@/features/plan/lib/planState";
import type { TaskItemMeta } from "@/features/tasks/lib/tasksState";
import type { TimelineNode } from "@/features/timeline/lib/timelineState";
import type { ToolState } from "@/features/tools/lib/toolsState";
import type { EventCommand, EventProcessorState } from '@/features/events/lib/eventProcessorTypes';
import { processStreamEvent } from '@/features/events/lib/eventProcessor';
import {
  clearAllAwaitingQuestionMeta,
  registerAwaitingApprovalMeta,
  registerAwaitingFormMeta,
  registerAwaitingQuestionMeta,
} from '@/features/events/lib/awaitingQuestionMeta';

type TestState = {
  timelineNodes: Map<string, TimelineNode>;
  timelineOrder: string[];
  contentNodeById: Map<string, string>;
  reasoningNodeById: Map<string, string>;
  toolNodeById: Map<string, string>;
  toolStates: Map<string, ToolState>;
  timelineCounter: number;
  activeReasoningKey: string;
  chatId: string;
  runId: string;
  artifacts: Array<{
    artifactId: string;
    artifact: {
      mimeType: string;
      name: string;
      sha256: string;
      sizeBytes: number;
      type: 'file';
      url: string;
    };
    timestamp: number;
  }>;
  fileChanges: FileChangeSummary[];
  plan: Plan | null;
  planRuntimeByTaskId: Map<string, PlanRuntime>;
  taskItemsById: Map<string, TaskItemMeta>;
  planCurrentRunningTaskId: string;
  planLastTouchedTaskId: string;
};

function createState(): TestState {
  return {
    timelineNodes: new Map(),
    timelineOrder: [],
    contentNodeById: new Map(),
    reasoningNodeById: new Map(),
    toolNodeById: new Map(),
    toolStates: new Map(),
    timelineCounter: 0,
    activeReasoningKey: '',
    chatId: '',
    runId: '',
    artifacts: [],
    fileChanges: [],
    plan: null,
    planRuntimeByTaskId: new Map(),
    taskItemsById: new Map(),
    planCurrentRunningTaskId: '',
    planLastTouchedTaskId: '',
  };
}

function buildProcessorState(state: TestState): EventProcessorState {
  return {
    getContentNodeId: (contentId) => state.contentNodeById.get(contentId),
    getReasoningNodeId: (reasoningId) => state.reasoningNodeById.get(reasoningId),
    getToolNodeId: (toolId) => state.toolNodeById.get(toolId),
    getToolState: (toolId) => state.toolStates.get(toolId),
    getTimelineNode: (nodeId) => state.timelineNodes.get(nodeId),
    getNodeText: (nodeId) => state.timelineNodes.get(nodeId)?.text || '',
    nextCounter: () => state.timelineCounter++,
    peekCounter: () => state.timelineCounter,
    activeReasoningKey: state.activeReasoningKey,
    chatId: state.chatId,
    runId: state.runId,
    currentRunningPlanTaskId: state.planCurrentRunningTaskId,
    getTaskItem: (taskId) => state.taskItemsById.get(taskId),
    getActiveTaskIds: () =>
      Array.from(state.taskItemsById.values())
        .filter((task) => task.status === 'running')
        .map((task) => task.taskId),
    getPlanTaskDescription: (taskId) =>
      state.plan?.plan.find((item) => item.taskId === taskId)?.description,
    getPlanId: () => state.plan?.planId,
  };
}

function applyCommands(state: TestState, commands: EventCommand[]): void {
  for (const command of commands) {
    switch (command.cmd) {
      case 'SET_CHAT_ID':
        state.chatId = command.chatId;
        break;
      case 'SET_RUN_ID':
        state.runId = command.runId;
        break;
      case 'SET_CHAT_AGENT':
        break;
      case 'SET_CONTENT_NODE_ID':
        state.contentNodeById.set(command.contentId, command.nodeId);
        break;
      case 'SET_REASONING_NODE_ID':
        state.reasoningNodeById.set(command.reasoningId, command.nodeId);
        break;
      case 'SET_TOOL_NODE_ID':
        state.toolNodeById.set(command.toolId, command.nodeId);
        break;
      case 'APPEND_TIMELINE_ORDER':
        state.timelineOrder.push(command.nodeId);
        break;
      case 'SET_TIMELINE_NODE':
        state.timelineNodes.set(command.id, command.node);
        break;
      case 'SET_TOOL_STATE':
        state.toolStates.set(command.toolId, command.state);
        break;
      case 'SET_ACTIVE_REASONING_KEY':
        state.activeReasoningKey = command.key;
        break;
      case 'UPSERT_ARTIFACT': {
        const index = state.artifacts.findIndex((item) => item.artifactId === command.artifact.artifactId);
        if (index < 0) {
          state.artifacts.push(command.artifact);
        } else {
          state.artifacts[index] = command.artifact;
        }
        break;
      }
      case 'UPSERT_FILE_CHANGE': {
        state.fileChanges = upsertFileChange(state.fileChanges, command.fileChange);
        break;
      }
      case 'SET_PLAN':
        state.plan = command.plan;
        if (command.resetRuntime) {
          state.planRuntimeByTaskId = new Map();
          state.planCurrentRunningTaskId = '';
          state.planLastTouchedTaskId = '';
        }
        break;
      case 'SET_PLAN_RUNTIME':
        state.planRuntimeByTaskId.set(command.taskId, command.runtime);
        break;
      case 'SET_TASK_ITEM_META':
        state.taskItemsById.set(command.taskId, command.task);
        break;
      case 'SET_PLAN_CURRENT_RUNNING_TASK_ID':
        state.planCurrentRunningTaskId = command.taskId;
        break;
      case 'SET_PLAN_LAST_TOUCHED_TASK_ID':
        state.planLastTouchedTaskId = command.taskId;
        break;
      case 'USER_MESSAGE':
        state.timelineNodes.set(command.nodeId, {
          id: command.nodeId,
          kind: 'message',
          role: 'user',
          messageVariant: command.variant,
          mail: command.mail,
          inbound: command.inbound,
          steerId: command.steerId,
          text: command.text,
          attachments: command.attachments,
          references: command.references,
          taskId: command.taskId,
          taskName: command.taskName,
          taskGroupId: command.taskGroupId,
          subAgentKey: command.subAgentKey,
          ts: command.ts,
        });
        state.timelineOrder.push(command.nodeId);
        break;
      case 'SYSTEM_ERROR':
        state.timelineNodes.set(command.nodeId, {
          id: command.nodeId,
          kind: 'message',
          role: 'system',
          text: command.text,
          ...(command.errorDetail ? { errorDetail: command.errorDetail } : {}),
          ts: command.ts,
        });
        state.timelineOrder.push(command.nodeId);
        break;
      case 'SET_MODEL_RETRY':
        Object.assign(state, setModelRetryTimeline(state, command.node));
        break;
      case 'SET_RUN_ACTIVITY':
        Object.assign(state, setRunActivityTimeline(state, command.node));
        break;
      case 'SYSTEM_MESSAGE':
        state.timelineNodes.set(command.nodeId, {
          id: command.nodeId,
          kind: 'message',
          role: 'system',
          text: command.text,
          tooltip: command.tooltip,
          ts: command.ts,
        });
        state.timelineOrder.push(command.nodeId);
        break;
    }
  }
}

function processAndApply(state: TestState, event: AgentEvent, mode: 'live' | 'replay', reasoningExpandedDefault: boolean): EventCommand[] {
  const commands = processStreamEvent(event, buildProcessorState(state), { mode, reasoningExpandedDefault });
  applyCommands(state, commands);
  return commands;
}

describe('processStreamEvent', () => {
  beforeEach(() => {
    clearAllAwaitingQuestionMeta();
  });

  it('shows a single context reset marker on replay, without a model summary', () => {
    const state = createState();
    processAndApply(state, {
      type: 'compact.complete', chatId: 'chat-1', compactId: 'reset1', level: 'reset', scope: 'history', timestamp: 123,
    }, 'replay', false);
    expect(state.timelineNodes.get('compact_reset1')).toMatchObject({ text: '已重置上下文', ts: 123 });
  });

  it('replays the current compact completion event as one stable timeline node', () => {
    const state = createState();

    processAndApply(state, {
      type: 'compact.complete',
      chatId: 'chat-1',
      compactId: 'compact-1',
      level: 'summary',
      summarySource: 'model',
      estimatedTokens: 9000,
      currentTokens: 4000,
      toolsCleared: 0,
      toolsKept: 0,
      timestamp: 123,
    }, 'replay', false);

    expect(state.timelineOrder).toEqual(['compact_compact-1']);
    expect(state.timelineNodes.get('compact_compact-1')).toMatchObject({
      id: 'compact_compact-1',
      kind: 'message',
      role: 'system',
      text: expect.stringContaining('本次压缩 55.56%（5,000 tokens） · 当前上下文约 4,000 tokens'),
      tooltip: expect.stringContaining('本次压缩前'),
      ts: 123,
    });

    const duplicateCommands = processAndApply(state, {
      type: 'compact.complete',
      chatId: 'chat-1',
      compactId: 'compact-1',
      level: 'summary',
      timestamp: 124,
    }, 'live', false);

    expect(duplicateCommands).toEqual([]);
    expect(state.timelineOrder).toEqual(['compact_compact-1']);
  });

  it('shows the incident reduction and current tokens without treating retained context as free capacity', () => {
    const state = createState();
    processAndApply(state, {
      type: 'compact.complete', compactId: 'incident', level: 'l1_tools', scope: 'run',
      estimatedTokens: 552203, currentTokens: 546551,
    }, 'live', false);
    expect(state.timelineNodes.get('compact_incident')?.text).toBe(
      '已压缩工具上下文 · 本次压缩 1.02%（5,652 tokens） · 当前上下文约 546,551 tokens',
    );
    processAndApply(state, {
      type: 'compact.failed', compactId: 'incident-summary', level: 'summary',
      detail: 'summary_input_too_large',
    }, 'live', false);
    expect(state.timelineNodes.get('compact_failed_incident-summary')?.text).toBe(
      '上下文压缩失败：待摘要的上下文超过单次摘要输入上限（summary_input_too_large）',
    );
  });

  it.each(['live', 'replay'] as const)('shows the original compact failure cause in %s', (mode) => {
    const state = createState();
    processAndApply(state, {
      type: 'compact.failed', compactId: 'persist-failure', level: 'summary',
      detail: 'compact_persist_failed',
      error: { code: 'compact_persist_failed', message: 'compact history changed' },
    }, mode, false);
    expect(state.timelineNodes.get('compact_failed_persist-failure')).toMatchObject({
      text: '上下文压缩失败：compact history changed',
      errorDetail: { code: 'compact_persist_failed', message: 'compact history changed' },
    });
  });

  it("keeps library references in replay/attach user messages", () => {
    const state = createState();
    processAndApply(state, {type: "request.query", requestId: "multi", message: "query", references: [{type:"kbase",id:"lib-a"},{type:"kbase",id:"lib-b"}], timestamp: 100}, "replay");
    expect(state.timelineNodes.get("user_multi")?.references).toEqual([{type:"kbase",id:"lib-a"},{type:"kbase",id:"lib-b"}]);
  });

  it.each(['live', 'replay'] as const)('renders a repeated mailbox query only once in %s', (mode) => {
    const state = createState();
    const event = {
      type: 'request.query',
      origin: { type: 'user' },
      requestId: 'req_mail', mailId: 'mail_1',
      mailOrigin: 'user', message: '现在几点了', timestamp: 100,
    } as AgentEvent;
    processAndApply(state, event, mode);
    for (let index = 0; index < 6; index += 1) processAndApply(state, event, mode);
    expect(state.timelineOrder).toEqual(['user_req_mail']);
    // Identical text with a different request identity is a separate message.
    processAndApply(state, { ...event, requestId: 'req_other', mailId: 'mail_2' }, mode);
    expect(state.timelineOrder).toEqual(['user_req_mail', 'user_req_other']);
  });

  it('projects user request.query in replay and live without Chat identity', () => {
    const replayState = createState();
    const liveState = createState();

    const replayCommands = processStreamEvent({
      type: 'request.query',
      origin: { type: 'user' },
      requestId: 'req_1',
      message: 'hello',
      references: [
        {
          id: 'i1',
          name: 'demo.png',
          sizeBytes: 2048,
        },
      ],
    }, buildProcessorState(replayState), {
      mode: 'replay',
      reasoningExpandedDefault: false,
    });
    const liveCommands = processStreamEvent({ type: 'request.query', requestId: 'req_1', message: 'hello' }, buildProcessorState(liveState), {
      mode: 'live',
      reasoningExpandedDefault: true,
    });

    expect(replayCommands).toEqual([
      {
        cmd: 'USER_MESSAGE',
        nodeId: 'user_req_1',
        references:[{id:'i1',name:'demo.png',sizeBytes:2048}],
        text: 'hello',
        ts: expect.any(Number),
        variant: 'default',
        attachments: [
          {
            id: 'i1',
            name: 'demo.png',
            size: 2048,
          },
        ],
      },
    ]);
    expect(liveCommands).toEqual([expect.objectContaining({ cmd: 'USER_MESSAGE', nodeId: 'user_req_1', text: 'hello' })]);
  });

  it.each(["request.query", "request.steer"] as const)("renders an automation %s as a named letter in live and replay", type => {
    for (const mode of ["live", "replay"] as const) {
      for (const hidden of [true, false, undefined]) {
        const commands = processStreamEvent({
          type, hidden, message: "scheduled task", origin: { type: "automation", automationId: "daily", automationName: "指数行情" },
        } as AgentEvent, buildProcessorState(createState()), { mode, reasoningExpandedDefault: false });
        expect(commands).toContainEqual(expect.objectContaining({
          cmd: "USER_MESSAGE", text: "scheduled task", inbound: { kind: "letter", child: false, automation: { name: "指数行情" } },
        }));
      }
    }
  });

  it("keeps an explicit user origin and hidden side lanes when replaying automation-era records", () => {
    const process = (event: Partial<AgentEvent>) => processStreamEvent({
      type: "request.query", message: "body", ...event,
    } as AgentEvent, buildProcessorState(createState()), { mode: "replay", reasoningExpandedDefault: false });
    const user = process({ role: "automation", origin: { type: "user" } });
    expect(user).toContainEqual(expect.objectContaining({ cmd: "USER_MESSAGE", text: "body" }));
    expect(user[0]).not.toHaveProperty("inbound", expect.anything());
    expect(process({ origin: { type: "automation" }, lane: "btw", hidden: true })).toEqual([]);
  });

  it.each(['live', 'replay'] as const)('shows the upstream model failure in %s while preserving platform details', mode => {
    const state = createState();
    const upstreamMessage = 'Your current subscription does not have access to this model.';
    const error = {
      category: 'model', code: 'provider_permission_denied', scope: 'model',
      status: 403, retryable: false, message: 'Model permission denied',
      diagnostics: { upstreamMessage },
    };
    processAndApply(state, { type: 'run.error', error, timestamp: 123 }, mode, false);

    expect(state.timelineNodes.get(state.timelineOrder[0])).toMatchObject({
      role: 'system', text: upstreamMessage, errorDetail: error,
    });
  });

  it.each(['live', 'replay'] as const)('shows the safe approval failure reason in %s without losing its code', mode => {
    const state = createState();
    const upstreamMessage = 'Approval request has no single-use option.';
    const error = {
      category: 'runtime', code: 'capability_unsupported', scope: 'run',
      message: 'capability_unsupported', diagnostics: { upstreamMessage },
    };
    processAndApply(state, { type: 'run.error', error, timestamp: 123 }, mode, false);

    expect(state.timelineNodes.get(state.timelineOrder[0])).toMatchObject({
      role: 'system', text: upstreamMessage, errorDetail: error,
    });
  });

  it('renders run.error with platform i18n text and technical details', () => {
    const state = createState();

    processAndApply(state, {
      type: 'run.error',
      runId: 'run_1',
      error: {
        category: 'model',
        code: 'provider_quota_exhausted',
        scope: 'model',
        status: 429,
        retryable: false,
        message: 'model request failed with status 429: quota exhausted',
        diagnostics: { upstreamStatus: 429 },
      },
      timestamp: 123,
    }, 'replay', false);

    expect(state.timelineNodes.get('sys_0')).toMatchObject({
      id: 'sys_0',
      kind: 'message',
      role: 'system',
      text: '模型服务额度已用尽，请更换模型或联系管理员检查 API Key / 额度。',
      errorDetail: expect.objectContaining({
        code: 'provider_quota_exhausted',
        category: 'model',
        scope: 'model',
        status: 429,
        message: 'model request failed with status 429: quota exhausted',
        diagnostics: { upstreamStatus: 429 },
      }),
      ts: 123,
    });
  });

  it('creates replay user nodes for attachment-only request.query events', () => {
    const replayCommands = processStreamEvent({
      type: 'request.query',
      origin: { type: 'user' },
      requestId: 'req_attachments_only',
      message: '',
      references: [
        {
          id: 'f1',
          name: 'report.pdf',
          sizeBytes: 4096,
        },
      ],
    }, buildProcessorState(createState()), {
      mode: 'replay',
      reasoningExpandedDefault: false,
    });

    expect(replayCommands).toEqual([
      {
        cmd: 'USER_MESSAGE',
        nodeId: 'user_req_attachments_only',
        references:[{id:'f1',name:'report.pdf',sizeBytes:4096}],
        text: '',
        ts: expect.any(Number),
        variant: 'default',
        attachments: [
          {
            id: 'f1',
            name: 'report.pdf',
            size: 4096,
          },
        ],
      },
    ]);
  });

  it('does not read request.query text from a query field', () => {
    const replayCommands = processStreamEvent({
      type: 'request.query',
      origin: { type: 'user' },
      requestId: 'req_query_field',
      query: 'hello from query',
    }, buildProcessorState(createState()), {
      mode: 'replay',
      reasoningExpandedDefault: false,
    });

    expect(replayCommands).toEqual([]);
  });

  it('attaches task metadata to replay request.query nodes when taskId is present', () => {
    const state = createState();
    state.taskItemsById.set('task_1', {
      taskId: 'task_1',
      taskName: 'Replay task',
      taskGroupId: 'task_group_task_1',
      subAgentKey: '',
      runId: 'run_1',
      status: 'running',
      startedAt: 90,
      updatedAt: 90,
      error: '',
    });

    processAndApply(state, {
      type: 'request.query',
      origin: { type: 'user' },
      requestId: 'req_task',
      taskId: 'task_1',
      message: 'hello task',
      timestamp: 100,
    }, 'replay', false);

    expect(state.timelineNodes.get('user_req_task')).toMatchObject({
      taskId: 'task_1',
      taskName: 'Replay task',
      taskGroupId: 'task_group_task_1',
      subAgentKey: undefined,
    });
  });

  it('collects published artifacts for dock rendering', () => {
    const state = createState();

    processAndApply(state, {
      type: 'artifact.publish',
      runId: 'run_1',
      chatId: 'chat_1',
      timestamp: 200,
      artifactCount: 2,
      artifacts: [
        {
          artifactId: 'artifact_1',
          type: 'file',
          name: 'report.pdf',
          mimeType: 'application/pdf',
          sha256: 'abc123',
          sizeBytes: 2048,
          url: 'artifacts/run_1/report.pdf',
        },
        {
          artifactId: 'artifact_2',
          type: 'file',
          name: 'summary.txt',
          mimeType: 'text/plain',
          sha256: 'def456',
          sizeBytes: 128,
          url: 'artifacts/run_1/summary.txt',
        },
      ],
    }, 'live', true);

    expect(state.artifacts).toEqual([
      {
        artifactId: 'artifact_1',
        timestamp: 200,
        artifact: {
          type: 'file',
          name: 'report.pdf',
          mimeType: 'application/pdf',
          sha256: 'abc123',
          sizeBytes: 2048,
          url: 'artifacts/run_1/report.pdf',
        },
      },
      {
        artifactId: 'artifact_2',
        timestamp: 200,
        artifact: {
          type: 'file',
          name: 'summary.txt',
          mimeType: 'text/plain',
          sha256: 'def456',
          sizeBytes: 128,
          url: 'artifacts/run_1/summary.txt',
        },
      },
    ]);
  });

  it('ignores invalid artifact.publish payloads and invalid items', () => {
    const state = createState();

    processAndApply(state, {
      type: 'artifact.publish',
      runId: 'run_1',
      timestamp: 200,
      artifacts: [
        {
          artifactId: 'artifact_1',
          type: 'file',
          name: 'valid.txt',
          mimeType: 'text/plain',
          sizeBytes: 12,
          url: 'artifacts/run_1/valid.txt',
        },
        {
          artifactId: 'artifact_2',
          type: 'file',
          name: 'missing-url.txt',
        },
      ],
    }, 'live', true);

    processAndApply(state, {
      type: 'artifact.publish',
      runId: 'run_1',
      artifactCount: 1,
    }, 'live', true);

    expect(state.artifacts).toEqual([
      {
        artifactId: 'artifact_1',
        timestamp: expect.any(Number),
        artifact: {
          type: 'file',
          name: 'valid.txt',
          mimeType: 'text/plain',
          sha256: '',
          sizeBytes: 12,
          url: 'artifacts/run_1/valid.txt',
        },
      },
    ]);
  });

  it('reuses content nodes until terminal state then creates a new one', () => {
    const state = createState();

    processAndApply(state, { type: 'content.delta', contentId: 'c1', delta: 'hello' }, 'replay', false);
    const firstNodeId = state.contentNodeById.get('c1');
    processAndApply(state, { type: 'content.end', contentId: 'c1', text: 'hello' }, 'replay', false);
    processAndApply(state, { type: 'content.delta', contentId: 'c1', delta: 'again' }, 'replay', false);

    expect(firstNodeId).toBe('content_0');
    expect(state.contentNodeById.get('c1')).toBe('content_1');
    expect(state.timelineNodes.get('content_1')?.text).toBe('again');
  });

  it('creates implicit reasoning nodes and respects expanded default', () => {
    const state = createState();

    processAndApply(state, {
      type: 'reasoning.start',
      text: 'thinking',
      reasoningLabel: '分析问题',
    }, 'replay', false);

    const node = state.timelineNodes.get('thinking_0');
    expect(state.reasoningNodeById.get('implicit_reasoning_0')).toBe('thinking_0');
    expect(node?.expanded).toBe(false);
    expect(node?.status).toBe('running');
    expect(node?.reasoningLabel).toBe('分析问题');
  });

  it.each([true, false])('preserves manual reasoning expansion %s across deltas', (expanded) => {
    const state = createState();
    const defaultExpanded = !expanded;

    processAndApply(state, {
      type: 'reasoning.start',
      reasoningId: 'reasoning_1',
      text: 'thinking',
    }, 'live', defaultExpanded);
    const node = state.timelineNodes.get('thinking_0')!;
    expect(node.expanded).toBe(defaultExpanded);
    state.timelineNodes.set(node.id, { ...node, expanded });

    for (const delta of [' more', ' details']) {
      processAndApply(state, {
        type: 'reasoning.delta',
        reasoningId: 'reasoning_1',
        delta,
      }, 'live', defaultExpanded);
      expect(state.timelineNodes.get(node.id)?.expanded).toBe(expanded);
    }
    expect(state.timelineNodes.get(node.id)?.text).toBe('thinking more details');
  });

  it.each(['reasoning.end', 'reasoning.snapshot'])('still collapses reasoning on %s', (type) => {
    const state = createState();
    processAndApply(state, {
      type: 'reasoning.start',
      reasoningId: 'reasoning_1',
      text: 'thinking',
    }, 'live', false);
    const node = state.timelineNodes.get('thinking_0')!;
    state.timelineNodes.set(node.id, { ...node, expanded: true });

    processAndApply(state, { type, reasoningId: 'reasoning_1' } as AgentEvent, 'live', false);

    expect(state.timelineNodes.get(node.id)).toMatchObject({
      text: 'thinking',
      status: 'completed',
      expanded: false,
    });
  });

  it('uses the reasoning.start event timestamp as the node start time', () => {
    const state = createState();
    const startedAt = 1_787_538_153_749;
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(startedAt + 60_000);

    try {
      processAndApply(state, {
        type: 'reasoning.start',
        reasoningId: 'reasoning_timestamp',
        timestamp: startedAt,
      }, 'live', false);

      expect(state.timelineNodes.get('thinking_0')?.startedAt).toBe(startedAt);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('falls back to the current time when reasoning.start has no timestamp', () => {
    const state = createState();
    const receivedAt = 1_787_538_213_749;
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(receivedAt);

    try {
      processAndApply(state, {
        type: 'reasoning.start',
        reasoningId: 'reasoning_without_timestamp',
      }, 'live', false);

      expect(state.timelineNodes.get('thinking_0')?.startedAt).toBe(receivedAt);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('creates timeline nodes for streamed planning events', () => {
    const state = createState();

    processAndApply(state, {
      type: 'planning.start',
      planningId: 'planning_1',
      planningLabel: '制定计划',
      text: '先确认',
      timestamp: 100,
    }, 'replay', false);
    processAndApply(state, {
      type: 'planning.delta',
      planningId: 'planning_1',
      delta: '需求',
      timestamp: 110,
    }, 'replay', false);
    processAndApply(state, {
      type: 'planning.end',
      planningId: 'planning_1',
      timestamp: 120,
    }, 'replay', false);

    expect(state.timelineOrder).toEqual(['planning_0']);
    expect(state.reasoningNodeById.get('planning:planning_1')).toBe('planning_0');
    expect(state.timelineNodes.get('planning_0')).toMatchObject({
      kind: 'planning',
      reasoningLabel: '制定计划',
      text: '先确认需求',
      status: 'completed',
      expanded: false,
      ts: 120,
    });
  });

  it('preserves planning delta whitespace when building timeline text', () => {
    const state = createState();

    processAndApply(state, {
      type: 'planning.start',
      planningId: 'planning_1',
      planningLabel: '制定计划',
      timestamp: 100,
    }, 'replay', false);
    processAndApply(state, {
      type: 'planning.delta',
      planningId: 'planning_1',
      delta: '# Title\n',
      timestamp: 110,
    }, 'replay', false);
    processAndApply(state, {
      type: 'planning.delta',
      planningId: 'planning_1',
      delta: '\n## Summary',
      timestamp: 120,
    }, 'replay', false);
    processAndApply(state, {
      type: 'planning.delta',
      planningId: 'planning_1',
      delta: '\n\n正文',
      timestamp: 130,
    }, 'replay', false);
    processAndApply(state, {
      type: 'planning.end',
      planningId: 'planning_1',
      timestamp: 140,
    }, 'replay', false);

    expect(state.timelineNodes.get('planning_0')?.text).toBe(
      '# Title\n\n## Summary\n\n正文',
    );
  });

  it('creates awaiting answer nodes for timeline display', () => {
    const state = createState();

    processAndApply(state, {
      type: 'awaiting.answer',
      runId: 'run_1',
      awaitingId: 'await_1',
      status: 'answered',
      answers: [
        {
          id: 'q1',
          question: '继续执行吗？',
          answer: '继续',
        },
      ],
      timestamp: 220,
    }, 'replay', false);

    expect(state.timelineOrder).toEqual(['awaiting_answer_run_1_await_1']);
    expect(state.timelineNodes.get('awaiting_answer_run_1_await_1')).toMatchObject({
      id: 'awaiting_answer_run_1_await_1',
      kind: 'awaiting-answer',
      awaitingId: 'await_1',
      title: '已提交回答',
      text: '{\n  "status": "answered",\n  "items": [\n    {\n      "id": "q1",\n      "question": "继续执行吗？",\n      "answer": "继续"\n    }\n  ]\n}',
      status: 'completed',
      expanded: false,
      ts: 220,
    });
  });

  it('projects a single form answer into the timeline item list with its title and data', () => {
    const state = createState();
    registerAwaitingFormMeta('run_form', 'await_form', [
      { id: 'await_form', title: '请假申请' },
    ]);

    processAndApply(state, {
      type: 'awaiting.answer',
      runId: 'run_form',
      awaitingId: 'await_form',
      mode: 'form',
      status: 'answered',
      form: { decision: 'approve', data: { days: 2 } },
      timestamp: 220,
    }, 'replay', false);

    expect(JSON.parse(state.timelineNodes.get('awaiting_answer_run_form_await_form')?.text || '{}'))
      .toEqual({
        status: 'answered',
        items: [{ id: 'await_form', title: '请假申请', decision: 'approve', data: { days: 2 } }],
      });
  });

  it('masks password answers in awaiting answer timeline nodes', () => {
    const state = createState();

    registerAwaitingQuestionMeta('run_1', 'await_1', [
      {
        id: 'db_password',
        type: 'password',
        header: '数据库密码',
        question: '请输入数据库密码',
      },
    ]);

    processAndApply(state, {
      type: 'awaiting.answer',
      runId: 'run_1',
      awaitingId: 'await_1',
      status: 'answered',
      answers: [
        {
          id: 'db_password',
          answer: 'super-secret',
        },
      ],
      timestamp: 221,
    }, 'replay', false);

    expect(
      JSON.parse(state.timelineNodes.get('awaiting_answer_run_1_await_1')?.text || '{}'),
    ).toEqual({
      items: [
        {
          id: 'db_password',
          answer: '••••••',
          header: '数据库密码',
          question: '请输入数据库密码',
        },
      ],
      status: 'answered',
    });
  });

  it('rehydrates approval answers without requiring a level field', () => {
    const state = createState();

    registerAwaitingApprovalMeta('run_1', 'await_1', [
      {
        id: 'approval_1',
        command: 'rm -rf /tmp/demo',
        ruleKey: 'dangerous-commands::rm',
        description: '删除临时目录',
      },
    ]);

    processAndApply(state, {
      type: 'awaiting.answer',
      runId: 'run_1',
      awaitingId: 'await_1',
      status: 'answered',
      approvals: [
	        {
	          id: 'approval_1',
	          decision: 'approve',
	          reason: '继续执行',
        },
      ],
      timestamp: 222,
    }, 'replay', false);

    expect(
      JSON.parse(state.timelineNodes.get('awaiting_answer_run_1_await_1')?.text || '{}'),
    ).toEqual({
      items: [
        {
          id: 'approval_1',
	          decision: 'approve',
          reason: '继续执行',
          command: 'rm -rf /tmp/demo',
          description: '删除临时目录',
          ruleKey: 'dangerous-commands::rm',
        },
      ],
      status: 'answered',
    });
  });

  it('prefers the answer description over cached approval metadata', () => {
    const state = createState();
    registerAwaitingApprovalMeta('run_1', 'await_1', [{
      id: 'approval_1', command: 'ls', description: '旧描述',
    }]);
    processAndApply(state, {
      type: 'awaiting.answer', runId: 'run_1', awaitingId: 'await_1',
      status: 'answered', approvals: [{ id: 'approval_1', decision: 'approve', command: 'ls', description: '事件描述' }],
      timestamp: 222,
    }, 'replay', false);
    expect(JSON.parse(state.timelineNodes.get('awaiting_answer_run_1_await_1')?.text || '{}').items[0].description).toBe('事件描述');
  });

  it('maps awaiting answer errors to title and envelope text', () => {
    const state = createState();

    processAndApply(state, {
      type: 'awaiting.answer',
      runId: 'run_1',
      awaitingId: 'await_1',
      status: 'error',
      error: {
        code: 'timeout',
        message: '等待项已超时',
      },
      timestamp: 223,
    }, 'replay', false);

    expect(state.timelineNodes.get('awaiting_answer_run_1_await_1')).toMatchObject({
      id: 'awaiting_answer_run_1_await_1',
      kind: 'awaiting-answer',
      awaitingId: 'await_1',
      title: '等待已超时',
      text: '{\n  "status": "error",\n  "error": {\n    "code": "timeout",\n    "message": "等待项已超时"\n  }\n}',
      status: 'completed',
      expanded: false,
      ts: 223,
    });
  });

  it('maps top-level awaiting answer timeout errors to title and envelope text', () => {
    const state = createState();

    processAndApply(state, {
      type: 'awaiting.answer',
      runId: 'run_1',
      awaitingId: 'await_1',
      status: 'error',
      errorCode: 'timeout',
      errorMessage: '等待项已超时',
      timestamp: 224,
    }, 'replay', false);

    expect(state.timelineNodes.get('awaiting_answer_run_1_await_1')).toMatchObject({
      id: 'awaiting_answer_run_1_await_1',
      kind: 'awaiting-answer',
      awaitingId: 'await_1',
      title: '等待已超时',
      text: '{\n  "status": "error",\n  "error": {\n    "code": "timeout",\n    "message": "等待项已超时"\n  }\n}',
      status: 'completed',
      expanded: false,
      ts: 224,
    });
  });

  it('buffers tool args and upgrades argsText to pretty JSON once complete', () => {
    const state = createState();

    processAndApply(state, {
      type: 'tool.start',
      toolId: 'tool_1',
      toolName: 'demo.run',
      toolType: 'fireworks',
      viewKey: 'viewport_demo',
    }, 'replay', false);
    processAndApply(state, { type: 'tool.args', toolId: 'tool_1', delta: '{\"foo\"' }, 'replay', false);
    processAndApply(state, { type: 'tool.args', toolId: 'tool_1', delta: ':\"bar\"}' }, 'replay', false);

    expect(state.toolStates.get('tool_1')?.toolParams).toEqual({ foo: 'bar' });
    expect(state.timelineNodes.get('tool_0')?.argsText).toBe('{\n  "foo": "bar"\n}');
  });

  it('projects tool.output into a running node and replaces it with tool.result', () => {
    const state = createState();

    processAndApply(state, {
      type: 'tool.output',
      runId: 'run_1',
      taskId: 'task_1',
      toolId: 'tool_live',
      toolName: 'bash',
      stream: 'stdout',
      delta: 'scan ',
      chunkIndex: 0,
      timestamp: 100,
    }, 'live', true);
    processAndApply(state, {
      type: 'tool.output',
      toolId: 'tool_live',
      toolName: 'bash',
      stream: 'stdout',
      delta: 'QR\n',
      chunkIndex: 1,
      timestamp: 101,
    }, 'live', true);
    processAndApply(state, {
      type: 'tool.output',
      toolId: 'tool_live',
      toolName: 'bash',
      stream: 'stderr',
      delta: 'waiting\n',
      chunkIndex: 2,
      timestamp: 102,
    }, 'live', true);

    expect(state.timelineNodes.get('tool_0')).toMatchObject({
      toolId: 'tool_live',
      toolName: 'bash',
      taskId: 'task_1',
      status: 'running',
      startedAt: 100,
      toolOutput: {
        lastChunkIndex: 2,
        truncated: false,
        segments: [
          { stream: 'stdout', text: 'scan QR\n' },
          { stream: 'stderr', text: 'waiting\n' },
        ],
      },
    });

    processAndApply(state, {
      type: 'tool.output',
      toolId: 'tool_live',
      toolName: 'bash',
      stream: 'stdout',
      delta: 'duplicate',
      chunkIndex: 2,
      timestamp: 103,
    }, 'live', true);
    expect(state.timelineNodes.get('tool_0')?.toolOutput?.segments).toHaveLength(2);

    processAndApply(state, {
      type: 'tool.result',
      toolId: 'tool_live',
      toolName: 'bash',
      result: 'scan QR\ndone\n',
      timestamp: 120,
    }, 'live', true);
    expect(state.timelineNodes.get('tool_0')).toMatchObject({
      status: 'success',
      result: { text: 'scan QR\ndone\n', isCode: false },
      endedAt: 120,
      durationMs: 20,
    });
    expect(state.timelineNodes.get('tool_0')?.toolOutput).toBeUndefined();
  });

  it('preserves concurrent image results against late snapshots and duplicate results', () => {
    const state = createState();
    for (const id of ['image-a', 'image-b']) {
      processAndApply(state, { type: 'tool.start', toolId: id, toolName: 'image_generate', arguments: '{"n":2}', runId: 'r1' }, 'live', true);
    }
    processAndApply(state, { type: 'tool.result', toolId: 'image-b', result: { ok: true, images: [{ url: 'b.png' }] } }, 'live', true);
    for (const type of ['tool.snapshot', 'tool.args', 'tool.end', 'tool.result'] as const) {
      processAndApply(state, { type, toolId: 'image-b', toolName: 'image_generate', delta: 'bad', result: { ok: false } }, 'live', true);
    }
    expect(state.timelineNodes.get('tool_0')?.status).toBe('running');
    expect(state.timelineNodes.get('tool_1')).toMatchObject({ status: 'success', result: { text: expect.stringContaining('b.png') } });
    processAndApply(state, { type: 'tool.result', toolId: 'image-a', result: { ok: false, message: 'provider failed' } }, 'live', true);
    expect(state.timelineNodes.get('tool_0')?.status).toBe('failed');
    expect(state.timelineOrder).toHaveLength(2);
  });

  it('preserves terminal vision_recognize results against late events and marks ok:false failed', () => {
    const state = createState();
    processAndApply(state, { type: 'tool.start', toolId: 'vision-a', toolName: 'vision_recognize', arguments: '{"images":[{"referenceName":"a.png"}],"prompt":"inspect"}', runId: 'r1' }, 'live', true);
    processAndApply(state, { type: 'tool.start', toolId: 'vision-b', toolName: 'vision_recognize', arguments: '{"images":[{"referenceName":"b.png"}],"prompt":"inspect"}', runId: 'r1' }, 'live', true);
    processAndApply(state, { type: 'tool.result', toolId: 'vision-a', result: { ok: true, content: 'saw a', images: [{ name: 'a.png', url: '@chat/a.png' }] } }, 'live', true);
    for (const type of ['tool.snapshot', 'tool.args', 'tool.end', 'tool.result'] as const) {
      processAndApply(state, { type, toolId: 'vision-a', toolName: 'vision_recognize', delta: 'stale', result: { ok: false } }, 'live', true);
    }
    expect(state.timelineNodes.get('tool_0')).toMatchObject({ status: 'success', result: { text: expect.stringContaining('saw a') } });
    processAndApply(state, { type: 'tool.result', toolId: 'vision-b', result: { ok: false, message: 'vision failed' } }, 'live', true);
    expect(state.timelineNodes.get('tool_1')?.status).toBe('failed');
  });

  it('keeps tool.end and tool.snapshot non-terminal until tool.result', () => {
    const state = createState();

    processAndApply(state, {
      type: 'tool.start',
      toolId: 'tool_lifecycle',
      toolName: 'bash',
      timestamp: 100,
    }, 'live', true);
    processAndApply(state, {
      type: 'tool.end',
      toolId: 'tool_lifecycle',
      timestamp: 101,
    }, 'live', true);
    expect(state.timelineNodes.get('tool_0')?.status).toBe('running');
    expect(state.timelineNodes.get('tool_0')?.endedAt).toBeUndefined();
    processAndApply(state, {
      type: 'tool.snapshot',
      toolId: 'tool_lifecycle',
      toolName: 'bash',
      arguments: '{"command":"login"}',
      timestamp: 102,
    }, 'live', true);
    expect(state.timelineNodes.get('tool_0')?.status).toBe('running');
  });

  it('marks incomplete tool args when the run ends before buffered args form valid JSON', () => {
    const state = createState();

    processAndApply(state, {
      type: 'tool.start',
      toolId: 'tool_2',
      toolName: 'sandbox.exec',
    }, 'replay', false);
    processAndApply(state, {
      type: 'tool.args',
      toolId: 'tool_2',
      delta: '{"command":"cat << \'PYTHON_SCRIPT\' > /workspace/create.py',
    }, 'replay', false);
    processAndApply(state, {
      type: 'tool.result',
      toolId: 'tool_2',
      result: 'exitCode: -1',
    }, 'replay', false);

    expect(state.timelineNodes.get('tool_0')?.argsText).toContain('[incomplete tool args]');
    expect(state.timelineNodes.get('tool_0')?.status).toBe('success');
  });

  it('records file_write line stats from object tool results', () => {
    const state = createState();

    processAndApply(state, {
      type: 'tool.start',
      toolId: 'tool_write',
      toolName: 'file_write',
      runId: 'run_1',
      timestamp: 100,
    }, 'live', true);
    processAndApply(state, {
      type: 'tool.result',
      toolId: 'tool_write',
      result: {
        status: 'written',
        filePath: '/workspace/src/App.tsx',
        lineStats: {
          addedLines: 12,
          deletedLines: 3,
          editedLines: 3,
        },
      },
      timestamp: 120,
    }, 'live', true);

    expect(state.timelineNodes.get('tool_0')).toMatchObject({
      startedAt: 100,
      endedAt: 120,
      durationMs: 20,
    });
    expect(state.fileChanges).toEqual([
      {
        runId: 'run_1',
        filePath: '/workspace/src/App.tsx',
        addedLines: 12,
        deletedLines: 3,
        editedLines: 3,
        operationCount: 1,
        lastUpdatedAt: 120,
      },
    ]);
  });

  it('records file_edit line stats from JSON string replay results', () => {
    const state = createState();

    processAndApply(state, {
      type: 'tool.snapshot',
      toolId: 'tool_edit',
      toolName: 'file_edit',
      runId: 'run_1',
      arguments: '{"file_path":"/workspace/src/App.tsx"}',
      timestamp: 100,
    }, 'replay', false);
    processAndApply(state, {
      type: 'tool.result',
      toolId: 'tool_edit',
      result: JSON.stringify({
        status: 'edited',
        filePath: '/workspace/src/App.tsx',
        lineStats: {
          addedLines: '4',
          deletedLines: '1',
          editedLines: '1',
        },
      }),
      timestamp: 140,
    }, 'replay', false);

    expect(state.fileChanges).toEqual([
      {
        runId: 'run_1',
        filePath: '/workspace/src/App.tsx',
        addedLines: 4,
        deletedLines: 1,
        editedLines: 1,
        operationCount: 1,
        lastUpdatedAt: 140,
      },
    ]);
  });

  it('aggregates multiple file mutations for the same file', () => {
    const state = createState();

    processAndApply(state, {
      type: 'tool.start',
      toolId: 'tool_write_once',
      toolName: 'file_write',
      runId: 'run_1',
    }, 'live', true);
    processAndApply(state, {
      type: 'tool.result',
      toolId: 'tool_write_once',
      result: {
        filePath: '/workspace/src/App.tsx',
        lineStats: {
          addedLines: 2,
          deletedLines: 0,
          editedLines: 0,
        },
      },
      timestamp: 100,
    }, 'live', true);
    processAndApply(state, {
      type: 'tool.start',
      toolId: 'tool_edit_once',
      toolName: 'file_edit',
      runId: 'run_1',
    }, 'live', true);
    processAndApply(state, {
      type: 'tool.result',
      toolId: 'tool_edit_once',
      result: {
        filePath: '/workspace/src/App.tsx',
        lineStats: {
          addedLines: 4,
          deletedLines: 1,
          editedLines: 1,
        },
      },
      timestamp: 130,
    }, 'live', true);

    expect(state.fileChanges).toEqual([
      {
        runId: 'run_1',
        filePath: '/workspace/src/App.tsx',
        addedLines: 6,
        deletedLines: 1,
        editedLines: 1,
        operationCount: 2,
        lastUpdatedAt: 130,
      },
    ]);
  });

  it('keeps file change aggregates separate by run id', () => {
    const state = createState();

    processAndApply(state, {
      type: 'tool.start',
      toolId: 'tool_write_run_1',
      toolName: 'file_write',
      runId: 'run_1',
    }, 'live', true);
    processAndApply(state, {
      type: 'tool.result',
      toolId: 'tool_write_run_1',
      result: {
        filePath: '/workspace/src/App.tsx',
        lineStats: {
          addedLines: 2,
          deletedLines: 0,
          editedLines: 0,
        },
      },
      timestamp: 100,
    }, 'live', true);
    processAndApply(state, {
      type: 'tool.start',
      toolId: 'tool_write_run_2',
      toolName: 'file_write',
      runId: 'run_2',
    }, 'live', true);
    processAndApply(state, {
      type: 'tool.result',
      toolId: 'tool_write_run_2',
      result: {
        filePath: '/workspace/src/App.tsx',
        lineStats: {
          addedLines: 3,
          deletedLines: 1,
          editedLines: 1,
        },
      },
      timestamp: 130,
    }, 'live', true);

    expect(state.fileChanges).toEqual([
      {
        runId: 'run_1',
        filePath: '/workspace/src/App.tsx',
        addedLines: 2,
        deletedLines: 0,
        editedLines: 0,
        operationCount: 1,
        lastUpdatedAt: 100,
      },
      {
        runId: 'run_2',
        filePath: '/workspace/src/App.tsx',
        addedLines: 3,
        deletedLines: 1,
        editedLines: 1,
        operationCount: 1,
        lastUpdatedAt: 130,
      },
    ]);
  });

  it('ignores failed, non-file, and malformed tool results for file changes', () => {
    const state = createState();

    processAndApply(state, {
      type: 'tool.start',
      toolId: 'tool_failed_write',
      toolName: 'file_write',
      runId: 'run_1',
    }, 'live', true);
    processAndApply(state, {
      type: 'tool.result',
      toolId: 'tool_failed_write',
      result: {
        exitCode: -1,
        filePath: '/workspace/src/App.tsx',
        lineStats: {
          addedLines: 2,
          deletedLines: 0,
          editedLines: 0,
        },
      },
    }, 'live', true);
    processAndApply(state, {
      type: 'tool.start',
      toolId: 'tool_not_file',
      toolName: 'bash',
    }, 'live', true);
    processAndApply(state, {
      type: 'tool.result',
      toolId: 'tool_not_file',
      result: {
        filePath: '/workspace/src/App.tsx',
        lineStats: {
          addedLines: 2,
          deletedLines: 0,
          editedLines: 0,
        },
      },
    }, 'live', true);
    processAndApply(state, {
      type: 'tool.start',
      toolId: 'tool_missing_stats',
      toolName: 'file_edit',
      runId: 'run_1',
    }, 'live', true);
    processAndApply(state, {
      type: 'tool.result',
      toolId: 'tool_missing_stats',
      result: {
        filePath: '/workspace/src/App.tsx',
      },
    }, 'live', true);

    expect(state.fileChanges).toEqual([]);
  });

  it('records recoverable, permanent, and directory file_delete results', () => {
    const state = createState();

    processAndApply(state, {
      type: 'tool.start',
      toolId: 'tool_del_trash',
      toolName: 'file_delete',
      runId: 'run_1',
    }, 'live', true);
    processAndApply(state, {
      type: 'tool.result',
      toolId: 'tool_del_trash',
      result: {
        status: 'deleted',
        filePath: '/workspace/src/old.ts',
        deleteMode: 'trash',
        directory: false,
        lineStats: { addedLines: 0, deletedLines: 14, editedLines: 0 },
      },
      timestamp: 100,
    }, 'live', true);

    processAndApply(state, {
      type: 'tool.start',
      toolId: 'tool_del_perm',
      toolName: 'file_delete',
      runId: 'run_1',
    }, 'live', true);
    processAndApply(state, {
      type: 'tool.result',
      toolId: 'tool_del_perm',
      result: {
        status: 'deleted',
        filePath: '/workspace/src/secret.bin',
        deleteMode: 'permanent',
        directory: false,
      },
      timestamp: 110,
    }, 'live', true);

    processAndApply(state, {
      type: 'tool.start',
      toolId: 'tool_del_dir',
      toolName: 'file_delete',
      runId: 'run_1',
    }, 'live', true);
    processAndApply(state, {
      type: 'tool.result',
      toolId: 'tool_del_dir',
      result: {
        status: 'deleted',
        filePath: '/workspace/tmp',
        deleteMode: 'trash',
        directory: true,
      },
      timestamp: 120,
    }, 'live', true);

    expect(state.fileChanges).toEqual([
      {
        runId: 'run_1',
        filePath: '/workspace/src/old.ts',
        addedLines: 0,
        deletedLines: 14,
        editedLines: 0,
        operationCount: 1,
        lastUpdatedAt: 100,
        operation: 'delete',
        deleteMode: 'trash',
      },
      {
        runId: 'run_1',
        filePath: '/workspace/src/secret.bin',
        addedLines: 0,
        deletedLines: 0,
        editedLines: 0,
        operationCount: 1,
        lastUpdatedAt: 110,
        operation: 'delete',
        deleteMode: 'permanent',
      },
      {
        runId: 'run_1',
        filePath: '/workspace/tmp',
        addedLines: 0,
        deletedLines: 0,
        editedLines: 0,
        operationCount: 1,
        lastUpdatedAt: 120,
        operation: 'delete',
        isDirectory: true,
        deleteMode: 'trash',
      },
    ]);
  });

  it('tracks write-to-delete and delete-to-write transitions within the same run', () => {
    const state = createState();

    processAndApply(state, {
      type: 'tool.start',
      toolId: 'w1',
      toolName: 'file_write',
      runId: 'run_1',
    }, 'live', true);
    processAndApply(state, {
      type: 'tool.result',
      toolId: 'w1',
      result: {
        filePath: '/workspace/a.ts',
        lineStats: { addedLines: 5, deletedLines: 0, editedLines: 0 },
      },
      timestamp: 100,
    }, 'live', true);
    processAndApply(state, {
      type: 'tool.start',
      toolId: 'd1',
      toolName: 'file_delete',
      runId: 'run_1',
    }, 'live', true);
    processAndApply(state, {
      type: 'tool.result',
      toolId: 'd1',
      result: {
        filePath: '/workspace/a.ts',
        deleteMode: 'trash',
        lineStats: { addedLines: 0, deletedLines: 5, editedLines: 0 },
      },
      timestamp: 120,
    }, 'live', true);

    expect(state.fileChanges).toEqual([
      {
        runId: 'run_1',
        filePath: '/workspace/a.ts',
        addedLines: 5,
        deletedLines: 5,
        editedLines: 0,
        operationCount: 2,
        lastUpdatedAt: 120,
        operation: 'delete',
        deleteMode: 'trash',
      },
    ]);

    processAndApply(state, {
      type: 'tool.start',
      toolId: 'w2',
      toolName: 'file_write',
      runId: 'run_1',
    }, 'live', true);
    processAndApply(state, {
      type: 'tool.result',
      toolId: 'w2',
      result: {
        filePath: '/workspace/a.ts',
        lineStats: { addedLines: 3, deletedLines: 0, editedLines: 0 },
      },
      timestamp: 150,
    }, 'live', true);

    expect(state.fileChanges).toEqual([
      {
        runId: 'run_1',
        filePath: '/workspace/a.ts',
        addedLines: 8,
        deletedLines: 5,
        editedLines: 0,
        operationCount: 3,
        lastUpdatedAt: 150,
      },
    ]);
  });

  it('marks tool.result as failed when object result has non-zero camelCase exitCode', () => {
    const state = createState();

    processAndApply(state, {
      type: 'tool.result',
      toolId: 'tool_exit_object',
      result: {
        exitCode: 1,
        stdout: 'The build failed. Fix the build errors and run again.',
        stderr: '',
      },
    }, 'replay', false);

    expect(state.timelineNodes.get('tool_0')?.status).toBe('failed');
  });

  it('marks tool.result as failed when JSON string result has non-zero camelCase exitCode', () => {
    const state = createState();

    processAndApply(state, {
      type: 'tool.result',
      toolId: 'tool_exit_json_camel',
      result: JSON.stringify({
        exitCode: 1,
        stdout: 'The build failed. Fix the build errors and run again.',
        stderr: '',
      }),
    }, 'replay', false);

    expect(state.timelineNodes.get('tool_0')?.status).toBe('failed');
  });

  it('marks tool.result as failed when JSON string result has non-zero snake_case exit_code', () => {
    const state = createState();

    processAndApply(state, {
      type: 'tool.result',
      toolId: 'tool_exit_json_snake',
      result: JSON.stringify({
        exit_code: 1,
        stdout: 'The build failed. Fix the build errors and run again.',
        stderr: '',
      }),
    }, 'replay', false);

    expect(state.timelineNodes.get('tool_0')?.status).toBe('failed');
  });

  it('keeps tool.result successful when structured exitCode is zero', () => {
    const state = createState();

    processAndApply(state, {
      type: 'tool.result',
      toolId: 'tool_exit_zero',
      result: JSON.stringify({
        exitCode: 0,
        stdout: 'ok',
        stderr: '',
      }),
    }, 'replay', false);

    expect(state.timelineNodes.get('tool_0')?.status).toBe('success');
  });

  it('does not infer tool.result failure from non-JSON text mentioning exitCode', () => {
    const state = createState();

    processAndApply(state, {
      type: 'tool.result',
      toolId: 'tool_exit_text',
      result: 'exitCode: -1',
    }, 'replay', false);

    expect(state.timelineNodes.get('tool_0')?.status).toBe('success');
  });

  it('hydrates tool.snapshot from snapshot payload and links a later tool.result', () => {
    const state = createState();

    processAndApply(state, {
      type: 'tool.snapshot',
      toolId: 'call_1',
      toolName: 'datetime',
      toolLabel: '日期时间',
      arguments: '{"offset":"+2D"}',
      toolDescription: '获取当前或偏移后的日期时间',
      timestamp: 100,
    }, 'replay', false);
    processAndApply(state, {
      type: 'tool.result',
      toolId: 'call_1',
      result: '{"date":"2026-03-22"}',
      timestamp: 110,
    }, 'replay', false);

    expect(state.timelineNodes.get('tool_0')).toMatchObject({
      toolId: 'call_1',
      toolName: 'datetime',
      toolLabel: '日期时间',
      description: '获取当前或偏移后的日期时间',
      argsText: '{\n  "offset": "+2D"\n}',
      status: 'success',
      result: {
        text: '{"date":"2026-03-22"}',
        isCode: false,
      },
    });
  });

  it('materializes tool.result even when the mapped tool node is not in state yet', () => {
    const state = createState();
    state.toolNodeById.set('call_2', 'tool_0');
    state.toolStates.set('call_2', {
      toolId: 'call_2',
      argsBuffer: '{\n  "offset": "+2D"\n}',
      toolLabel: '日期时间',
      toolName: 'datetime',
      toolType: '',
      viewKey: '',
      toolTimeout: null,
      toolParams: { offset: '+2D' },
      description: '获取当前时间',
      runId: 'run_1',
    });

    processAndApply(state, {
      type: 'tool.result',
      toolId: 'call_2',
      result: '{"date":"2026-03-22"}',
      timestamp: 120,
    }, 'live', true);

    expect(state.timelineNodes.get('tool_0')).toMatchObject({
      toolId: 'call_2',
      toolName: 'datetime',
      toolLabel: '日期时间',
      description: '获取当前时间',
      argsText: '{\n  "offset": "+2D"\n}',
      status: 'success',
      result: {
        text: '{"date":"2026-03-22"}',
        isCode: false,
      },
    });
  });

  it('resets plan runtime when planId changes and clears current running task on completion', () => {
    const state = createState();

    processAndApply(state, {
      type: 'plan.update',
      planId: 'plan_1',
      plan: [{ taskId: 'task_1', description: 'a' }],
    }, 'live', true);
    processAndApply(state, { type: 'task.start', taskId: 'task_1' }, 'live', true);
    expect(state.planCurrentRunningTaskId).toBe('task_1');

    processAndApply(state, {
      type: 'plan.update',
      planId: 'plan_2',
      plan: [{ taskId: 'task_2', description: 'b' }],
    }, 'live', true);
    expect(state.planRuntimeByTaskId.size).toBe(0);
    expect(state.planCurrentRunningTaskId).toBe('');

    processAndApply(state, { type: 'task.start', taskId: 'task_2' }, 'live', true);
    processAndApply(state, { type: 'task.complete', taskId: 'task_2' }, 'live', true);
    expect(state.planRuntimeByTaskId.get('task_2')?.status).toBe('completed');
    expect(state.planCurrentRunningTaskId).toBe('');
  });

  it('stores task metadata and attaches explicit task ids to visible timeline nodes', () => {
    const state = createState();

    processAndApply(state, {
      type: 'plan.update',
      planId: 'plan_1',
      plan: [{ taskId: 'task_1', description: 'Explore orchestrator' }],
    }, 'live', true);
    processAndApply(state, {
      type: 'task.start',
      taskId: 'task_1',
      taskName: 'Explore agentOrchestrator definition',
      timestamp: 100,
    }, 'live', true);
    processAndApply(state, {
      type: 'content.delta',
      contentId: 'content_1',
      taskId: 'task_1',
      delta: 'searching',
      timestamp: 120,
    }, 'live', true);
    processAndApply(state, {
      type: 'task.complete',
      taskId: 'task_1',
      timestamp: 220,
    }, 'live', true);

    expect(state.taskItemsById.get('task_1')).toMatchObject({
      taskId: 'task_1',
      taskName: 'Explore agentOrchestrator definition',
      taskGroupId: 'task_group_task_1',
      subAgentKey: '',
      status: 'completed',
      startedAt: 100,
      endedAt: 220,
      durationMs: 120,
    });
    expect(state.timelineNodes.get('content_0')).toMatchObject({
      taskId: 'task_1',
      taskName: 'Explore agentOrchestrator definition',
      taskGroupId: 'task_group_task_1',
      subAgentKey: undefined,
    });
    expect(state.timelineNodes.has('agent_group_task_group_task_1')).toBe(false);
  });

  it('tracks sub-agent tasks without creating an agent-group timeline node', () => {
    const state = createState();

    processAndApply(state, {
      type: 'task.start',
      taskId: 'task_child',
      taskName: 'Parallel child task',
      subAgentKey: 'subagent_1',
      timestamp: 100,
    }, 'live', true);
    processAndApply(state, {
      type: 'task.complete',
      taskId: 'task_child',
      subAgentKey: 'subagent_1',
      timestamp: 160,
    }, 'live', true);

    expect(state.taskItemsById.get('task_child')).toMatchObject({
      taskId: 'task_child',
      subAgentKey: 'subagent_1',
      status: 'completed',
    });
    expect(state.timelineNodes.has('agent_group_task_group_task_child')).toBe(false);
  });

  it('auto-assigns visible nodes to the only running task when events omit taskId', () => {
    const state = createState();

    processAndApply(state, {
      type: 'task.start',
      taskId: 'task_1',
      taskName: 'Single running task',
      timestamp: 100,
    }, 'live', true);
    processAndApply(state, {
      type: 'reasoning.delta',
      reasoningId: 'reasoning_1',
      delta: 'thinking',
      timestamp: 120,
    }, 'live', true);

    expect(state.timelineNodes.get('thinking_0')).toMatchObject({
      taskId: 'task_1',
      taskName: 'Single running task',
      taskGroupId: 'task_group_task_1',
      subAgentKey: '',
    });
  });

  it('does not guess task ownership when multiple tasks are running in parallel', () => {
    const state = createState();

    processAndApply(state, {
      type: 'task.start',
      taskId: 'task_1',
      taskName: 'Parallel task A',
      timestamp: 100,
    }, 'live', true);
    processAndApply(state, {
      type: 'task.start',
      taskId: 'task_2',
      taskName: 'Parallel task B',
      timestamp: 120,
    }, 'live', true);
    processAndApply(state, {
      type: 'content.delta',
      contentId: 'content_1',
      delta: 'unassigned',
      timestamp: 140,
    }, 'live', true);

    expect(state.timelineNodes.get('content_0')).toMatchObject({
      taskId: undefined,
      taskName: undefined,
      taskGroupId: undefined,
    });
    expect(state.taskItemsById.get('task_2')?.taskGroupId).toBe('task_group_task_1');
  });

  it('creates a stable source timeline node for live and replay source.publish events', () => {
    const state = createState();
    const event = {
      type: 'source.publish',
      publishId: 'src_pub_1',
      runId: 'run_1',
      toolId: 'tool_1',
      kind: 'kbase',
      query: '退款流程',
      sourceCount: 1,
      chunkCount: 2,
      sources: [
        {
          id: 'kbase:research/docs/refund.md',
          libraryId: 'research',
          agentKey: 'docs-agent',
          name: 'refund.md',
          title: '/docs/refund.md',
          chunkIndexes: [1, 2],
          minIndex: 1,
          chunks: [
            {
              chunkId: 'hit_1',
              index: 1,
              content: '退款需要先提交申请。',
              path: '/docs/refund.md',
              heading: '退款',
              startLine: 12,
              endLine: 14,
              score: 0.82,
            },
            {
              index: 2,
              content: '审批通过后进入打款流程。',
              pageStart: 3,
            },
          ],
        },
      ],
      timestamp: 100,
    } as AgentEvent;

    processAndApply(state, event, 'live', true);

    expect(state.timelineOrder).toEqual(['source_src_pub_1']);
    expect(state.timelineNodes.get('source_src_pub_1')).toMatchObject({
      id: 'source_src_pub_1',
      kind: 'source',
      sourcePublishId: 'src_pub_1',
      sourceKind: 'kbase',
      sourceQuery: '退款流程',
      sourceCount: 1,
      chunkCount: 2,
      toolId: 'tool_1',
      text: expect.stringContaining('退款需要先提交申请。'),
      sources: [
        expect.objectContaining({
          id: 'kbase:research/docs/refund.md',
          libraryId: 'research',
          agentKey: 'docs-agent',
          name: 'refund.md',
          title: '/docs/refund.md',
          minIndex: 1,
          chunkIndexes: [1, 2],
          chunks: [
            expect.objectContaining({
              chunkId: 'hit_1',
              index: 1,
              path: '/docs/refund.md',
              heading: '退款',
              startLine: 12,
              endLine: 14,
              score: 0.82,
            }),
            expect.objectContaining({
              chunkId: '/docs/refund.md_2',
              index: 2,
              pageStart: 3,
            }),
          ],
        }),
      ],
    });

    processAndApply(state, { ...event, timestamp: 120 }, 'replay', false);

    expect(state.timelineOrder).toEqual(['source_src_pub_1']);
    expect(state.timelineNodes.get('source_src_pub_1')?.ts).toBe(120);
  });
});

it.each(['live', 'replay'] as const)('projects file-only steer in %s mode', mode => {
 const commands=processStreamEvent({type:'request.steer',steerId:'file-steer',chatId:'chat-a',runId:'run-a',message:'',
 references:[{type:'file',name:'notes.md',url:'notes.md'}],timestamp:1700000000000},buildProcessorState(createState()),{mode,reasoningExpandedDefault:false});
 expect(commands).toContainEqual(expect.objectContaining({cmd:'USER_MESSAGE',nodeId:'steer_file-steer',text:'',attachments:[expect.objectContaining({url:'notes.md'})]}));
});

it.each(['live', 'replay'] as const)('projects selection-only steer in %s mode', mode => {
  const references = [{ id: 'selected-a', type: 'selection', name: 'Selected text', text: 'passage', meta: { sourceKind: 'message' } }];
  const commands = processStreamEvent({ type: 'request.steer', steerId: 'selected-steer', chatId: 'chat-a', runId: 'run-a', message: '',
    references, timestamp: 1700000000000 }, buildProcessorState(createState()), { mode, reasoningExpandedDefault: false });
  expect(commands).toContainEqual(expect.objectContaining({ cmd: 'USER_MESSAGE', nodeId: 'steer_selected-steer', text: '',
    attachments: [expect.objectContaining({ type: 'selection', meta: references[0].meta })] }));
});


describe('failed stream block ends', () => {
  const error = { code: 'provider_stream_failed', message: 'stream interrupted', category: 'model', scope: 'model', status: 502, retryable: true, userSafeMessageKey: 'provider_stream_failed' };
  it.each(['reasoning', 'content', 'tool'])('keeps failed %s terminal through replay, duplicate end and late events', kind => {
    const state = createState();
    const idKey = `${kind}Id`;
    const end = { type: `${kind}.end`, [idKey]: 'first', runId: 'run', taskId: 'task', status: 'failed', error,
      text: 'partial output', arguments: '{"path":', toolName: 'file_write', startedAt: 100, timestamp: 500 } as AgentEvent;
    processAndApply(state, end, 'replay', false);
    const first = [...state.timelineNodes.values()][0];
    expect(first.status).toBe('failed');
    expect(first.errorDetail?.code).toBe(error.code);
    expect(first.startedAt).toBe(100);
    expect(first.endedAt).toBe(500);
    for (const type of [`${kind}.snapshot`, `${kind}.start`, kind === 'tool' ? 'tool.args' : `${kind}.delta`]) {
      processAndApply(state, { type, [idKey]: 'first', delta: 'late', text: 'partial output', timestamp: 600 } as AgentEvent, 'live', false);
    }
    processAndApply(state, { ...end, timestamp: 700 }, 'live', false);
    const after = state.timelineNodes.get(first.id)!;
    expect(after.status).toBe('failed');
    expect(after.errorDetail?.code).toBe(error.code);
    expect(after.endedAt).toBe(500);
    expect(state.timelineOrder).toHaveLength(1);
    processAndApply(state, { type: `${kind}.start`, [idKey]: 'second', timestamp: 800 } as AgentEvent, 'live', false);
    expect(state.timelineOrder).toHaveLength(2);
    expect(state.timelineNodes.get(first.id)?.status).toBe('failed');
  });
  it('keeps a continuous long reasoning in one node then ends it before retry', () => {
    const state = createState();
    processAndApply(state, {type:'reasoning.start', reasoningId:'r1', timestamp:100}, 'live', false);
    const chunk = 'long reasoning '.repeat(6000);
    processAndApply(state, {type:'reasoning.delta', reasoningId:'r1', delta:chunk}, 'live', false);
    expect(state.timelineOrder).toHaveLength(1);
    processAndApply(state, {type:'reasoning.end', reasoningId:'r1', status:'failed', error, timestamp:400}, 'live', false);
    processAndApply(state, {type:'reasoning.start', reasoningId:'r2', timestamp:500}, 'live', false);
    const nodes = [...state.timelineNodes.values()];
    expect(nodes.map(node=>node.status)).toEqual(['failed','running']);
    expect(nodes[0].text).toBe(chunk);
    expect(nodes[1].startedAt).toBe(500);
  });
});


describe("model retry activity", () => {
  it("shows the exact backoff and retry number for live and replay", () => {
    for (const mode of ["live", "replay"] as const) {
      const commands = processStreamEvent({type: "run.activity", phase: "model_call", status: "retrying", runId: "r", runSeq: 2, timestamp: 1000,
        retry: {attempt: 2, maxAttempts: 6, delayMs: 500, retryAt: 1500}}, buildProcessorState(createState()), {mode, reasoningExpandedDefault: false});
      expect(commands).toHaveLength(1);
      expect(commands[0]).toMatchObject({cmd: "SET_MODEL_RETRY", node: {id: "model_retry_current"}});
      expect((commands[0] as {node: {text: string}}).node.text).toContain("0.5");
      expect((commands[0] as {node: {text: string}}).node.text).toContain("1/5");
    }
  });
  it("does not turn an empty activity into a timeline message", () => {
    expect(processStreamEvent({type: "run.activity", runId: "r"}, buildProcessorState(createState()), {mode: "live", reasoningExpandedDefault: false})).toEqual([{cmd: "SET_RUN_ACTIVITY"}]);
  });
});


describe("transient model retry status", () => {
  const retry = (attempt: number, error: Record<string, unknown> = {code: "provider_rate_limited"}): AgentEvent => ({
    type: "run.activity", runId: "r", timestamp: attempt,
    retry: {attempt, maxAttempts: 6, delayMs: attempt === 2 ? 500 : 2000, error},
  });
  it("replaces attempts and preserves unrelated messages", () => {
    const state = createState();
    state.timelineNodes.set("other", {id: "other", kind: "message", ts: 0});
    state.timelineOrder.push("other");
    for (const attempt of [2, 3, 3]) processAndApply(state, retry(attempt), "live", false);
    expect(state.timelineOrder).toEqual(["other", "model_retry_current"]);
    expect(state.timelineNodes.get("model_retry_current")?.text).toContain("2/5");
    expect(state.timelineNodes.get("model_retry_current")?.text).toContain("限流");
  });
  it.each([
    {type: "run.activity", message: "正在回复"},
    {type: "content.delta", contentId: "c", delta: "hello"},
    {type: "run.complete"}, {type: "run.cancel"}, {type: "run.error", error: {code: "provider_rate_limited"}},
    {type: "run.start"},
  ])("clears retry on $type $status", event => {
    for (const mode of ["live", "replay"] as const) {
      const state = createState();
      processAndApply(state, retry(2), mode, false);
      processAndApply(state, {...event, runId: "r"}, mode, false);
      expect(state.timelineNodes.has("model_retry_current")).toBe(false);
      expect(state.timelineOrder).not.toContain("model_retry_current");
    }
  });
  it("ignores another task recovering", () => {
    const state = createState();
    processAndApply(state, retry(2), "live", false);
    processAndApply(state, {type: "run.activity", message: "正在回复", runId: "r", taskId: "other"}, "live", false);
    expect(state.timelineOrder).toContain("model_retry_current");
  });
  it.each([
    [{code: "provider_unavailable", diagnostics: {upstreamType: "overloaded_error"}}, "过载"],
    [{code: "provider_timeout"}, "超时"],
    [{code: "provider_stream_failed", diagnostics: {reason: "stream_ended_before_output"}}, "返回有效输出前结束"],
  ])("shows structured cause %#", (error, expected) => {
    const state = createState();
    processAndApply(state, retry(2, error as Record<string, unknown>), "live", false);
    expect(state.timelineNodes.get("model_retry_current")?.text).toContain(expected);
  });
});

it("projects wait updates and attach snapshots without reviving a completed card", () => {
  const initial: AgentEvent = {
    type: "tool.wait", seq: 1, runId: "run_1", toolId: "wait_1", toolName: "wait",
    timestamp: 100, startedAt: 100, deadlineAt: 60100, description: "deployment", match: "any",
    conditions: [{ index: 0, satisfied: false, status: "running", condition: { type: "run.terminal", runId: "target" } }],
  };
  const update: AgentEvent = {
    ...initial, seq: 2, timestamp: 101,
    conditions: [{ index: 0, satisfied: true, status: "completed", condition: { type: "run.terminal", runId: "target" } }],
  };
  const snapshot: AgentEvent = { ...update, seq: 0, attachSnapshot: true };

  const state = createState();
  processAndApply(state, initial, "live", true);
  expect(state.timelineNodes.get("tool_0")).toMatchObject({
    status: "running", toolWait: { deadlineAt: 60100, description: "deployment" },
  });
  processAndApply(state, update, "live", true);
  expect(state.timelineNodes.get("tool_0")?.toolWait?.conditions[0].satisfied).toBe(true);

  const restored = createState();
  processAndApply(restored, snapshot, "live", true);
  expect(restored.timelineNodes.get("tool_0")).toMatchObject({ status: "running", toolWait: state.timelineNodes.get("tool_0")?.toolWait });

  processAndApply(state, {
    type: "tool.result", runId: "run_1", toolId: "wait_1", toolName: "wait",
    timestamp: 102, result: { reason: "event" },
  }, "live", true);
  expect(state.timelineNodes.get("tool_0")?.toolWait).toBeUndefined();
  processAndApply(state, snapshot, "live", true);
  expect(state.timelineNodes.get("tool_0")?.status).toBe("success");
});

describe("run progress activity", () => {
  const activity = (message: string, extra: Record<string, unknown> = {}): AgentEvent => ({
    type: "run.activity", runId: "r", timestamp: 1, seq: 0, message, ...extra,
  });
  it("projects a plain server message and clears on an empty message", () => {
    const state = createState();
    processAndApply(state, activity("等待模型响应"), "live", false);
    expect(state.timelineNodes.get("run_activity_current")).toMatchObject({text: "等待模型响应"});
    processAndApply(state, activity(""), "live", false);
    expect(state.timelineOrder).not.toContain("run_activity_current");
  });
  it("keeps only the latest activity at the timeline end", () => {
    const state = createState();
    state.timelineNodes.set("other", {id: "other", kind: "message", ts: 0});
    state.timelineOrder.push("other");
    processAndApply(state, activity("正在思考"), "live", false);
    processAndApply(state, activity("正在调用「网页抓取」"), "live", false);
    expect(state.timelineOrder).toEqual(["other", "run_activity_current"]);
    const node = state.timelineNodes.get("run_activity_current");
    expect(node).toMatchObject({kind: "message", role: "system", systemMessageLevel: "activity", text: "正在调用「网页抓取」", runId: "r"});
  });
  it.each([{type: "run.complete"}, {type: "run.cancel"}, {type: "run.error", error: {code: "x"}}, {type: "run.start"}])(
    "clears on $type", (event) => {
      const state = createState();
      processAndApply(state, activity("正在思考"), "live", false);
      processAndApply(state, {...event, runId: "r", timestamp: 2} as AgentEvent, "live", false);
      expect(state.timelineOrder).not.toContain("run_activity_current");
    });
  it("hides the line when the activity message is empty", () => {
    const state = createState();
    processAndApply(state, activity("正在思考"), "live", false);
    processAndApply(state, activity(""), "live", false);
    expect(state.timelineOrder).not.toContain("run_activity_current");
  });
  it("is not rebuilt from history and does not become the retry notice", () => {
    const state = createState();
    processAndApply(state, activity("正在思考"), "replay", false);
    expect(state.timelineOrder).toEqual([]);
    processAndApply(state, activity("正在思考"), "live", false);
    expect(state.timelineNodes.has("model_retry_current")).toBe(false);
  });
});

for (const mode of ["live", "replay"] as const) {
 it(`preserves delegated answer audit in ${mode}`,()=>{
 const state=createState();
 processAndApply(state,{type:"request.submit",runId:"child",awaitingId:"ask",origin:{type:"agent",agentKey:"lead"},accessGrant:{accessLevel:"auto_approve"}} as AgentEvent,mode,false);
 processAndApply(state,{type:"awaiting.answer",runId:"child",awaitingId:"ask",mode:"approval",status:"success",approvals:[]} as AgentEvent,mode,false);
 expect(state.timelineNodes.get("awaiting_answer_child_ask")).toMatchObject({kind:"awaiting-answer",delegatedBy:"lead",delegatedLevel:"auto_approve"});
 expect(state.timelineOrder.filter(id=>id==="awaiting_answer_child_ask")).toHaveLength(1);
 });
}


describe("agent-delivered inputs", () => {
  const modes = ["live", "replay"] as const;
  const types = ["request.query", "request.steer"] as const;
  const cases = modes.flatMap(mode => types.map(type => ({ mode, type })));
  const mail = (type: string, extra: Record<string, unknown>) => ({
    type, chatId: "main", runId: "run", requestId: "request", steerId: "steer", agentKey: type === "request.query" ? "bot" : undefined,
    mailId: "mail", mailOrigin: "agent", message: "internal body", references: [{ name: "result.md", sizeBytes: 3 }], timestamp: 100, ...extra,
  } as AgentEvent);
  const onlyNode = (state: ReturnType<typeof createState>) => [...state.timelineNodes.values()][0];
  const receiving = (mode: "live" | "replay") => ({ state: createState(), mode });
  const run = ({ state, mode }: ReturnType<typeof receiving>, event: AgentEvent) =>
    processStreamEvent(event, { ...buildProcessorState(state), agentKey: "bot" }, { mode, reasoningExpandedDefault: false });

  it.each(cases)("marks a child Chat reply from $type in $mode without its body", ({ mode, type }) => {
    const target = receiving(mode);
    applyCommands(target.state, run(target, mail(type, { mailKind: "reply", outcome: "completed", origin: { type: "agent", agentKey: "bot", chatId: "worker" } })));
    expect(target.state.timelineOrder).toHaveLength(1);
    expect(onlyNode(target.state)).toMatchObject({ role: "user", text: "", inbound: { kind: "reply", fromAgentKey: "bot", fromChatId: "worker", outcome: "completed", child: true } });
    expect(onlyNode(target.state).attachments).toBeUndefined();
    if (type === "request.steer") {
      expect(target.state.chatId).toBe("main"); expect(target.state.runId).toBe("run");
    }
  });
  it.each(cases)("keeps another Agent's mail body from $type in $mode for expansion", ({ mode, type }) => {
    for (const mailKind of ["letter", "reply", "notify"] as const) {
      const target = receiving(mode);
      applyCommands(target.state, run(target, mail(type, { mailKind, origin: { type: "agent", agentKey: "peer", chatId: "peer-main" } })));
      expect(onlyNode(target.state)).toMatchObject({ text: "internal body", inbound: { kind: mailKind, fromAgentKey: "peer", child: false } });
      expect(onlyNode(target.state).attachments).toEqual([expect.objectContaining({ name: "result.md" })]);
    }
  });
  it.each(cases)("preserves a parent letter and its attachments for expansion from $type in $mode", ({ mode, type }) => {
    const target = receiving(mode);
    applyCommands(target.state, run(target, mail(type, { mailKind: "letter", origin: { type: "agent", agentKey: "bot", chatId: "main" } })));
    expect(onlyNode(target.state)).toMatchObject({
      text: "internal body",
      inbound: { kind: "letter", fromAgentKey: "bot", fromChatId: "main", child: false },
      attachments: [expect.objectContaining({ name: "result.md" })],
    });
  });
  it.each(cases)("never reveals a reply body when the receiving Agent is unknown in $type $mode", ({ mode, type }) => {
    const state = createState();
    applyCommands(state, processStreamEvent(mail(type, { agentKey: undefined, mailKind: "reply", origin: { type: "agent", agentKey: "peer" } }),
      buildProcessorState(state), { mode, reasoningExpandedDefault: false }));
    expect(onlyNode(state)).toMatchObject({ text: "", inbound: { child: true } });
  });
  it.each(cases)("treats a Chat tool input without mail as a letter from $type in $mode", ({ mode, type }) => {
    const target = receiving(mode);
    applyCommands(target.state, run(target, mail(type, { mailId: undefined, mailOrigin: undefined, origin: { type: "agent", agentKey: "peer", chatId: "peer-main" } })));
    expect(onlyNode(target.state)).toMatchObject({ text: "internal body", inbound: { kind: "letter", child: false } });
  });
  it.each(modes)("keeps user input as a plain message and ask as an interactive card in %s", mode => {
    for (const type of types) {
      const state = createState();
      processAndApply(state, { type, origin: { type: "user" }, mailId: "user-mail", mailKind: "letter", mailOrigin: "user", requestId: "user", steerId: "user-steer", message: "real user text", timestamp: 100 } as AgentEvent, mode);
      processAndApply(state, { type, origin: { type: "agent", agentKey: "peer" }, mailId: "ask-mail", mailKind: "ask", mailOrigin: "agent", requestId: "ask", steerId: "ask-steer", message: "approval required", timestamp: 110 } as AgentEvent, mode);
      const nodes = [...state.timelineNodes.values()];
      expect(nodes.map(node => node.text)).toEqual(["real user text", "approval required"]);
      expect(nodes[0].inbound).toBeUndefined();
      expect(nodes[0].mail).toBeUndefined();
      expect(nodes[1].mail).toMatchObject({ id: "ask-mail", kind: "ask" });
    }
  });
  it("shows a user's steer through the mailbox as the same steer live and in replay", () => {
    const live = createState();
    const replay = createState();
    // JSONL keeps requestId and steerId but drops the live-only mail fields.
    processAndApply(live, { type: "request.steer", runId: "run", origin: { type: "user" }, mailId: "mail", mailKind: "letter", mailOrigin: "user", requestId: "req", steerId: "client-steer", message: "go on", timestamp: 100 } as AgentEvent, "live");
    processAndApply(replay, { type: "request.steer", runId: "run", origin: { type: "user" }, requestId: "req", steerId: "client-steer", message: "go on", timestamp: 100 } as AgentEvent, "replay");
    for (const state of [live, replay]) {
      expect(state.timelineOrder).toEqual(["steer_client-steer"]);
      expect(state.timelineNodes.get("steer_client-steer")).toMatchObject({ text: "go on", messageVariant: "steer" });
    }
  });
  it("treats a steer without origin as the user's own input", () => {
    const state = createState();
    processAndApply(state, { type: "request.steer", runId: "run", steerId: "s", message: "go on", timestamp: 100 } as AgentEvent, "live");
    expect(state.timelineNodes.get("steer_s")).toMatchObject({ text: "go on", messageVariant: "steer" });
    expect(state.timelineNodes.get("steer_s")?.inbound).toBeUndefined();
  });
  it("never treats a user's reply-like body as mail metadata", () => {
    const state = createState();
    processAndApply(state, { type: "request.query", requestId: "plain", message: "[Reply] my ordinary text" } as AgentEvent, "replay");
    expect(state.timelineOrder).toEqual(["user_plain"]);
    expect(state.timelineNodes.get("user_plain")?.inbound).toBeUndefined();
  });
});
