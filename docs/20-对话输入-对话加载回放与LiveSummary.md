# 对话加载回放与LiveSummary

## 当前状态

历史聊天目录、live summary、未读状态和 CRUD UI 由 `src/features/chats/` 负责；当前对话加载、切换、快照和回放由 `src/features/conversation/` 负责。回放事件与实时事件共用 `src/features/events/` 的纯投影入口。

## 历史读取与当前 Agent 状态

已有 `chatId` 的 Agent/Copilot 路由立即启动 `/api/chat`，不等待 `/api/agent`。历史身份由详情的 `agentKey` 与 mode 决定，路由或当前选择不覆盖持久化 owner。失效、已删除或暂不可用的 Agent 不影响合法历史回放；401/403、Chat 404 与历史损坏仍是独立的历史加载错误。

全局历史和 HistoryModal 使用 `/api/chats`；全局历史 owner 选项包含 Chat 记录中的缺失 Agent，以历史名称或 key 展示。不把 `/api/agents?includeChats=...` 的当前有效 Agent 预览当成完整历史。新 Chat 仍沿用当前 Agent 初始化流程。

Composer 单独检查当前 Agent，内存 `agentAvailability` 不进入 Chat 历史或 query 参数。不可用时显示配置链接并封闭执行入口；页面加载期限只覆盖 Chat 加载与应用，不包含 Agent 详情检查。详见 [Composer](21-对话输入-Composer输入与快捷交互.md#当前-agent-不可用)。

本地 query 首次取得正式 `chatId` 时，若当前 query session 的 Agent 与 Chat 匹配、期间未启动历史加载且没有待完成的新一轮可用性刷新，Composer 沿用同一 Agent 已确认可用的结果，不因 URL 升级再次请求 `/api/agent`。历史会话切换、Agent 切换、主动重试和焦点刷新仍执行检查；失败或未确认的结果不复用。

## 核心职责

- 加载对话摘要并合并运行中对话的 live patch。
- 切换 chat 时恢复 conversation snapshot、timeline、plan、artifacts 和当前 agent 绑定。
- replay 后用 `/api/chat.awaiting` 校准 Composer 的唯一可操作等待态。
- 根据 pending awaiting、active run、未读计数更新 worker 列表展示。
- 支持删除、重命名、归档、标记已读和导出。

## 核心流程

`useConversationActions` 拉取对话详情，并把详情事件按 replay 模式交给事件处理器；`useConversationEventHandler` 处理实时事件。两条路径生成相同的 `EventCommand`，再分别由 replay/live adapter 应用。历史 replay 完成后，`reconcileReplayAwaiting` 读取顶层 `/api/chat.awaiting`：没有顶层等待项时清空 replay 产生的活动队列；存在时按 `runId + awaitingId + mode` 精确匹配完整 ask，planning 先映射为前端 plan。该校准只改变 Composer 操作态，不删除历史 events 或 debug timeline；协议不一致时记录诊断并保持输入框解锁。

详情存在 `activeRun` 时，从其 `lastSeq` 接入 Run 事件流更新当前对话。`activeRun.announcement` 随详情提交到当前进度行，实时活动继续更新这行文字。等待模型首响应、推理、工具执行和 HITL 均可能没有正文，不以正文缺失为条件定时请求 `/api/chat`。会话切换、显式刷新和断线重连后的恢复仍可加载详情；一次加载只保留有上限的请求失败重试，成功响应不安排后续历史刷新。

同一 Chat 的 `awaiting.asking` Push 只提示“当前 Run 已进入等待”，不直接生成 Composer 交互卡。当前 Chat 没有匹配该 `awaitingId`（或该 `runId`）的 `activeAwaiting`/`pendingAwaitings`，且没有 attach 在这个询问中的 Run 上时，按 `chatId + awaitingId` 去重后触发一次 `agent:load-chat`（`forceReload`），由详情快照与 replay 校准补出交互卡；已 attach、正在切换 Chat 或已有本地等待项时不打断会话。平台顶层 `/api/chats` 摘要与详情不一致时仍以详情校准为准，前端不自行合成空卡片。

`useChatReadSync` 是单 Chat 自动已读的唯一业务入口，worker 选择逻辑位于 workers 模块。`loadChat()` 只在请求仍匹配 `chatLoadSeq + targetChatId` 时，把 `/api/chat` 顶层的 owner、`lastRunId/lastRunContent` 与完整 `read` summary 同 replay Timeline 放进一次 React 提交；因此由 Desktop Cmd+K、Sidebar 或外部路由打开、此前不在 `state.chats` 的 Chat 也具有权威 read 基线。Hook 只有在目标仍为当前 Chat、切换已经进入 `ready`（无切换事务的 active live Chat 视为已提交）且 `read.isRead === false` 时才发送 `/api/read`，并按 `chatId + lastRunId + readRunId` 去重。已读、请求失败、过期切换和内容尚未提交的路由变化都不写 read；当前可见 Chat 收到更新 Run 的 `chat.unread` 后，新 `lastRunId` 会形成新的唯一触发键。`/api/chat` 详情与 `chat.read/chat.unread` Push 通过 `readAt/readRunId` 和 Platform `RunIDAfter` 语义合并，较旧详情不得覆盖较新的 Push；`chat.read` 不把 `readAt` 写入 Chat `updatedAt`。手动标记未读可以重置同一 Run 的读游标。后台会话按手动操作时间合并读状态，不改变内容排序。当前会话等到重新进入时才采用详情中清空的读游标，并在内容提交后确认已读。过期详情、当前会话的后台重载和请求开始后收到的较新已读记录都不允许回退。

`/agent/:agentKey?newChat=` 的首条 query 仅在收到稳定 `chatId` 后将路由 replace 为 `?chatId=`。promotion 标记只说明导航来源，不是数据已加载的证据。会话领域统一协调 Router、历史选择、恢复和重试；只有目标已提交，或确有目标原始 live query 时才可免历史请求。live 数据尚未绑定目标时仍保留有期限的事务；attach 不能充当原始 query。壳层不再通过“登记过路由”或自行消费标记来跳过加载，也不依赖整个 AppContext 重复派发选中态更新。

### Chat 切换事务

历史切换由 `AppState.chatTransition` 表示，阶段固定为 `loading → applying → restoring → ready`，失败进入 `error`。事务身份使用全局递增的 `chatLoadSeq`，所有请求结果、重试、原子应用和滚动恢复都必须同时匹配 `seq + targetChatId`；较早的 A→B 请求即使晚于 A→C 返回，也不能再修改可见状态。

收到 Router 目标时就登记事务，而非等待 Agent 初始化或历史请求发出。从登记目标起，历史加载、请求重试、数据应用和 live 接管共用 30 秒准备时间。重复渲染或同目标请求不得重置截止时间。超过期限进入当前目标的可重试错误态，旧请求结果失效且调用方等待结束，不销毁共享传输或中断其他 Chat 的 Run。重新激活按绝对截止时间校验；重试创建新事务，不自动回到来源 Chat。滚动恢复使用独立期限，不能把准备失败伪装成恢复成功。

会话 Surface 的共享展示层由 Router 目标、事务和实际 Chat 归属共同决定。timeline、artifact、plan-tasks 以及顶部 Chat 信息统一占位、保持和淡出；输入框保留但禁用，来源内容不可点击、聚焦或通过快捷键、语音、awaiting 提交。路由目标不匹配时首帧就遮蔽内容，即使旧事务已 ready/error 也不能覆盖新目标的判断。timeline 保持挂载以测量布局和恢复滚动；产物和计划真实面板在遮蔽期间不展示。自动已读同样等待共享遮蔽结束。共享 UI 时钟不拥有数据加载状态，领域模块不得通过依赖壳层形成反向依赖。

切换开始时，`useConversationActions` 先通过 AppContext 中的 viewport handle 同步保存来源 Chat 阅读位置，再创建事务。跨 Chat 请求保留来源 timeline 的布局，不再用 `streaming=true` 模拟历史加载，也不提前清空事件；共享展示层在 Router 同步提交首帧立即遮蔽三个内容区域。Chat ID、reset、replay 投影和 `currentChatActiveRun` 在同一个 `flushSync` 批次内应用，目标缺失的字段显式清空。即使目标存在有效 activeRun，跨 Chat 仍须完成恢复与统一骨架退出；只有归属一致的同 Chat 活动刷新才从开始到结束保持 `background`，不能由新目标的 activeRun 将跨 Chat 事务提前改为后台模式。

历史 Chat 优先复用数据与布局签名均匹配的 Virtuoso snapshot；否则按 anchor key、后邻 key、前邻 key和合法 index 恢复保存的 offset。bookmark 缺失、签名不匹配或候选位置无法解析时确定性回到对话最后。中部 anchor 与保存 offset 的误差不超过 1px、底部实际到达末端，并连续两个动画帧稳定后，事务立即进入 `ready`。恢复 Effect 因数据、布局或书签依赖变化而 cleanup 时，只取消本轮 RAF 与定时器；同一 `seq + targetChatId` 必须使用剩余时间重新进入恢复，不得提前写入完成标记或重置总期限。从事务首次进入 `restoring` 起最多等待 2000ms，超时后保留当前最佳滚动位置并强制进入 `ready`，只牺牲滚动精度，不进入错误或请求重试流程。骨架从首次挂载起完整保持至少 160ms；位置提前 ready 时等待满 160ms 后开始 80ms 渐隐，位置更晚 ready 时立即开始 80ms 渐隐；`prefers-reduced-motion` 下满足位置与 160ms 条件后直接移除。新目标会取消旧目标的 restore RAF、恢复超时与 hold/fade timer。加载错误立即改为可重试错误层，不受最短显示时长限制。诊断使用 `chat-scroll-restore-start`、`chat-scroll-restore-fallback-bottom`、`chat-scroll-restore-timeout` 和 `chat-scroll-restore-ready`。

new Chat 首次创建、数据归属一致的 canonical promotion 与有效同 Chat 后台恢复保留实时内容。只有原始 query 拥有目标且可见数据已经绑定该目标时，协调器才清除竞态创建的历史事务，使其迟到响应失效；时间线不再自行决定取消数据事务。失败时来源数据继续保留但不可见，重试创建新事务，不提交空目标会话。

历史加载（包括 `same-chat-reload`）在重置展示与事件缓存前，必须同步解除旧 query/attach 的本地观察身份并停止事件投递，再读取快照、从其 `activeRun.lastSeq` 建立新 attach。远端 detach 的完成不得清除新观察者；旧执行的迟到事件不得写入新投影。已有订阅的游标不能用于跳过快照之后尚未展示的事件。该交接只 detach，不 interrupt 或重新 query。主 Chat attach 以 `seq_expired`/`replay_required` 结束时，Run 仍在运行：当前 Chat 按 2s、4s、8s、16s、30s 退避强制重读 `/api/chat` 并从新的 `activeRun.lastSeq` attach，同一 Chat 的 `awaiting.asking` Push 立即触发待执行的重读；切换 Chat 即放弃。单个超大 step 尚未持久化时快照游标可能早于 Platform 保留窗口，重读会继续过期，该 step 期间的实时内容暂不显示，持久化后恢复。

`forceReload` 使用 `same-chat-reload` 并执行同样的保存与恢复。新建空白对话会先保存来源位置、取消当前事务，再 reset；新 Chat 获得 canonical `chatId` 的 session promotion 仍须验证原始 live query 所有权和数据归属。共享展示层阻塞期间（包括退出动画与错误），Composer 及旧的 awaiting、plan、frontend tool 交互均不可提交；有效同 Chat 后台刷新不额外阻塞交互。聚焦 Composer 使用 `preventScroll`，不可使仍被遮蔽的内容获得焦点。

导出与公开分享不复用上述 replay/live 状态。Markdown 直接请求 Agent Platform；WebClient HTML 导出并行请求 Platform Snapshot 与同源模板后用 Blob parts 组装，Desktop 分享则由常驻 Worker 读取 Snapshot 与专用资源接口，冻结后交给 Tunnel。公开 `/share/` 由 Tunnel 按当前模板返回 HTML 主文档。所有路径都不 attach active run，也不从当前 renderer timeline 重建快照。

当前对象历史与全局历史是两个独立入口。Copilot 顶栏、全局搜索和全局快捷操作通过 Command Overlay 打开当前 Agent/Team 的历史抽屉：Agent 历史使用 `GET /api/chats?agentKey=...`，选择记录后派发 `agent:load-chat` 并在当前壳层内切换。全局聊天历史独立使用 `/history`，以无参数 `GET /api/chats` 获取全量摘要，并在前端按关键词、`updatedAt` 自然日范围和 Agent/Team 归属组合筛选；Agent-owned 记录只输出 `/agent/:agentKey?chatId=...`。Overview、Debug、Planning、Source、Artifact、Reference 的 URL 定位字段不会传给后端；它们只调用 `GET /api/chat?chatId=...`，再从同一 replay 投影按各自稳定 ID 定位。缺少或无效 ID 显示无效目标，不回退到其他节点或最新 Run。

Agent Copilot 使用相同的稳定对话身份规则：新对话收到稳定 `chatId` 后将 `/copilot/:agentKey` replace 为 `/copilot/:agentKey?chatId=<id>`，有效原始 live query 不重复回放。历史选择和 Router 目标进入同一个会话协调入口，兼容 `agent:load-chat` 事件不维护另一套加载判定；点击新对话或切换 Agent 时清除旧 `chatId`。这些导航保留 `lang`、`theme`、`hostTheme`、`wsSource` 等宿主参数。Desktop 只被动镜像 URL，不读取 query 流 payload。`/agent/:agentKey` 同样以路由 `chatId` 为当前 Chat：带 `agentKey` 且目标不同于当前路由的 `agent:load-chat` 由壳层改写为 `/agent/:agentKey?chatId=<id>` 导航，Desktop 据此同步导航目标与 owner；不带 `agentKey` 的事件仍只在本地加载，否则路由协调会切回原 Chat。

## 边界与非目标

语音首轮也复用稳定 Chat ID 的路由提升，普通空 Agent 路由与带 newChat 的路由均可 replace 到 canonical Chat。语音 attach 仍是观察者，不伪装成本地 live query；已有 primary 的历史由原加载流程读取。同一 Chat 的投影重置显式保留当前媒体会话，切 Chat、新建、隐藏或挂断仍释放媒体。刷新只加载持久化历史，不自动重连媒体或重发 Query。

- chat store 是后端事实源，前端只做读取、展示和缓存归并。
- replay 不应发起新的 run，也不应改变后端历史。
- 历史 `awaiting.ask` 不能单独恢复活动卡片；只有匹配的顶层 awaiting 才能锁定 Composer。
- worker 侧的对话聚合只服务前端导航，不改后端 team/agent 定义。

## 相关文件

- `../src/features/conversation/hooks/useConversationActions.ts`
- `../src/features/conversation/lib/conversationReplay.ts`
- `../src/features/conversation/hooks/useConversationEventHandler.ts`
- `../src/features/conversation/lib/conversationSession.ts`
- `../src/features/conversation/lib/chatTransition.ts`
- `../src/features/chats/lib/chatSummary.ts`
- `../src/features/chats/lib/chatSummaryLive.ts`
- `../src/features/runs/lib/runAgentIdentity.ts`
- `../src/features/workers/components/WorkerConversationPreviewList.tsx`
- `../src/features/workers/components/WorkerChatPreviewItem.tsx`

## 独立 ChatPreview 局部状态

`useChatPreview` 装配 React-free `chatPreviewRuntime`，使用 `getChat`、`buildChatReplayProjection` 和统一 RunTransport。状态只属于当前预览页，不写入主会话、已读标记或 sessionStorage。路由 Chat 或 live 参数变化首帧隐藏旧投影，并销毁旧 runtime；请求 epoch 与订阅 epoch 使旧响应、identity/completion 和迟到事件全部失效。

冷 replay 丢弃 `tool.output`。只读 stream 使用 `applyReadOnlyStreamEvent` 投影展示命令，保留从 stream 到达的 request.query（观察者没有 Composer 乐观消息），忽略有副作用的命令。工具临时输出只留在 live 节点，不进入 events；tool.result 替换并移除临时终端。

事件按 Chat/Run/seq 校验、重复去重；序列缺口、seq_expired/replay_required 每个 Run/激活周期至多自动 replay 一次，再失败保留内容和稳定错误，显式重新加载可开启新恢复周期。关闭或 inactive 只 detach，恢复激活时重新读取服务端 Chat，再决定是否 attach。run.complete/error/cancel 投影后清除 activeRun 并释放观察者，结果继续显示。只有 stream completion 而没有协议终态时最多重新校准一次，不把传输完成伪装为运行完成。

Push 只提示同一 Chat 的新 Run，需要重新读取可信 Chat 后才能订阅；不直接以 Push owner 建立授权。相同 Run 提示去重，读取期间到达的新 Run 提示在响应后校准，不轮询。`live=false` 完全跳过 Run/Push/重连观察，仅加载快照。

### 新会话与路由提交竞争

新会话动作同步登记正在离开的路由目标并使所有旧加载失效，再清空会话；Router 尚未提交时，旧目标的自动加载不得重新创建事务。路由确认变化后释放旧目标保护，允许历史导航与浏览器前进后退重新打开该 Chat。请求应用还必须匹配本地加载 epoch，因此新会话之后迟到的响应不能恢复旧内容或观察者。Standalone 根页面未声明路由 Chat 时继续使用显式历史动作；Standalone Agent/Copilot 与 Desktop guest 共用此规则，不依赖新增宿主 bridge。离开只 detach 观察，不 interrupt 后台 Run。

只读时间线在已结束 Run 下保留复制按钮，与主时间线复用 `serializeRunTranscript`，复制该轮 Query、Thinking、Tools 参数/结果和 Answer；不复制其他 Run 或临时 tool.output，不显示点踩和分支入口。该能力同时适用于 ChatPreview 的实时/快照模式及其他只读时间线容器。
