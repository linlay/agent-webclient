# HITL-Awaiting协议与状态机

## 当前状态

HITL 由 awaiting ask/answer 事件驱动，前端支持 question、approval、form、plan 四种 mode。活动态保存在 `state.activeAwaiting`，归一化逻辑集中在 `awaitingRuntime.ts`，提交去重和终态处理由专门工具维护。实时流中的 `awaiting.ask` 可以立即激活交互；历史回放完成后则必须再由 `/api/chat.awaiting` 校准，历史 ask 本身不是可提交凭据。

Platform 的语音答题草稿可从鉴权后的 `GET /api/chat` 的 `awaiting.questionDraft` 读取。WebClient 读取详情来校准当前等待项，表单目前不使用草稿预填。草稿更新不触发全局 Push。

审批提交使用当前等待项的 `awaitingId` 和对应 `approvals[].id`，两者独立。外部引擎的审批项 ID 可对应工具调用。拒绝未知项或重复项，回执必须明确提供 `accepted`，且返回的 Chat、Run、等待项和提交 ID 必须与请求一致。回执不完整或错配时保留当前审批并提示用户检查结果。

## 核心职责

- 解析 awaiting ask 事件并创建对应 ActiveAwaiting。
- 处理 awaiting answer、超时、远端回答和本地提交完成。
- 以 `/api/chat.awaiting` 为 replay 后唯一活动态，清除孤立或不匹配的历史 awaiting。
- 记录 question/approval/form 元数据，用于 timeline answer 回显脱敏。
- 为 Composer awaiting shell 和内置对话框提供统一状态。

## 核心流程

运行事件到达后，action runtime 调用 `reduceActiveAwaiting` 更新 active awaiting。UI 根据 mode 渲染 question、approval、form 或 plan。用户提交后生成 awaiting submit payload，提交成功或收到匹配 answer 后清理 active awaiting。

单选和审批卡片在自动提交前允许改选，只提交最后一次选择。切换待处理项、取消或手动提交会撤销未执行的定时提交。同一 Chat、Run 和待处理项的提交请求在收到响应前去重。失败允许手动重试，切换对话后到达的失败只清除原请求的跟踪记录。

加载历史 chat 时先完整 replay events，再执行权威校准：

- 顶层 `awaiting` 缺失或为 null：清空 replay 产生的 `activeAwaiting` 与 `pendingAwaitings`，但不删除 events、debug timeline 或历史交互展示。
- 顶层 `awaiting.status == "awaiting"`：将 wire `mode:"planning"` 映射为前端 `mode:"plan"`，再按 `runId + awaitingId + mode` 与 replay ask 精确匹配，只保留该项。
- 顶层存在但缺字段、状态不对或找不到完整 ask：不生成空卡片，Composer 保持可输入，并写入 `[awaiting_contract_violation]` debug 诊断。

实时阶段同一 Chat 的 `awaiting.asking` Push 不直接建立 `activeAwaiting`（流事件 `awaiting.ask` 才携带完整交互数据）。若当前 Chat 没有匹配该 `awaitingId` 的本地等待项、且没有 attach 在询问的 Run 上，前端按 `chatId + awaitingId` 去重触发一次 `agent:load-chat`（`forceReload`），让详情快照与 replay 校准补出交互卡；已 attach、正在切换 Chat 或已有本地等待项时不重复加载，避免打断会话。

Submit 收到 `awaiting_expired`、`unknown_awaiting`、`awaiting_interrupted`、`already_resolved` 后，会清理 submit tracker 和本地 awaiting、停止伪 streaming、清空 abort controller，并重新触发 `agent:load-chat`。`awaiting_expired` 提示“该操作已超时，无法提交，请重新发起”；`unknown_awaiting` 提示“未找到对应的待处理操作，无法提交，请查看最新对话状态”，不推断超时、服务重启或操作已恢复。其余提示仍为“服务已重启，请重新发起该操作”“已被其他终端提交”。仅在没有结构化错误码时，兼容旧 Platform 的 unknown/not found 与 expired 文案，分别按未找到和超时处理。

跨重启恢复的 question/plan 采用“先恢复观察、再允许提交”的对称模型：只有 `/api/chat.awaiting` 与同一 `runId` 的 `activeRun(state:"WAITING_SUBMIT")` 同时存在时，前端既恢复交互卡，又在 submit 前主动 attach。`activeRun.lastSeq` 是 replay 覆盖边界；submit 的 `continued:true` 不会触发补 attach。Platform 在同一 EventBus 继续发布时，前端按 `submitId` 去重 submit/answer，并沿原 observer 接收后续输出。timeout、interrupt、cancel 或 planning approve 关闭旧 run 后，统一清除 awaiting、streaming 与 `currentChatActiveRun`；planning approve 的新 execution run 仍通过正常 `run.started` 流程另行 attach。

## Question 问题交互

`awaitingRuntime` 归一化 `questions` 并登记元数据。Composer 的 `confirm-dialog` 支持文本、单选、多选和自由输入，提交时用 `runId`、`awaitingId` 和问题 ID 关联答案。点击取消或按 Esc 发送空 `params: []`，取消整批问题。时间线从 answer 事件显示脱敏摘要。

## Approval 审批交互

`approval-dialog` 按服务端选项展示 `approve`、`reject`、`approve_rule_run` 等决策。卡片显示工具用途与命令，展开审批原因时优先读取 `policy` 中需要人工确认的叶节点，也支持外层 `requirements`。`reasonCode` 与 `subject` 用于本地化，未知原因保留原文。

客户端按审批项 ID 构造 `params`。时间线从登记的审批元数据补齐 `command` 与 `ruleKey`。审批策略、规则持久化和权限由 Platform 负责。

## Plan 计划决策

wire `mode: "planning"` 映射为前端 `plan`。`plan-dialog` 显示标题与本地化批准、拒绝选项。提交时发送单个 `param`，包含 `decision`，可附拒绝原因 `reason`，批准时可附 `executionAccessLevel`。计划与等待项身份由 Run 和 awaiting 路由关联，按钮文案由决策码决定。结构化任务进度见 [计划事件与任务视图](32-运行时间线-计划事件与任务视图.md)。

## Form 表单

HTML/QLC 的加载、单表单收集与提交见 [HITL Form](45-交互容器-HITL-Form表单HTML交互.md)。

## 边界与非目标

- HITL 是前端交互协议消费，不定义后端审批规则。
- 四种 awaiting mode 分别有独立 UI 和提交参数，不应混在一个组件里扩展。
- answer 回显需要脱敏，不直接暴露用户输入中的敏感字段。
- 前端不按本机时钟判断跨重启等待项是否超时；Platform 顶层 awaiting 是唯一事实源。

## 相关文件

- `../src/features/tools/lib/awaitingRuntime.ts`
- `../src/features/tools/lib/awaitingSubmitTracker.ts`
- `../src/features/events/lib/awaitingQuestionMeta.ts`
- `../src/features/events/lib/awaitingAnswerError.ts`
- `../src/features/tools/lib/protocol.ts`
- `../src/features/events/lib/processors/eventProcessorAwaiting.ts`
- `../src/features/composer/hooks/useComposerAwaiting.ts`
- `../src/features/conversation/lib/conversationReplay.ts`
