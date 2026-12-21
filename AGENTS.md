# agent-webclient Project Conventions

Chat 置顶由 Platform `/api/chats/order` 与 `chat-pinned.json` 管理，WebClient 的 `chatPinnedOrder` 仅为内存投影。`features/chats` 维护协议响应解释、mutation 和状态 reducer，`features/workers` 装配统一 Pinned 列表。导航用 `chatsPinned:false` 请求每个 Worker 的 5 条预览，Pinned 全量独立加载；History 保留全部会话。


BOT 是独立的 Native mode。Agent 管理支持创建与编辑 BOT；机器人、对话、项目三区并存，机器人显示偏好仅存 localStorage（agent:show-bots），BOT 的聊天不进入普通对话、项目和置顶列表。点击机器人只使用 Platform 的 primaryChat 指针；首次消息不传 chatId，由 /api/send 原子创建主聊天，文件上传可保留暂存 ChatID。客户端不为 BOT 设置 primary:true，也不把已有分身提升为主聊天。

侧栏置顶区位于机器人分组上方；机器人分组与对话／项目一样可折叠。机器人可按 Agent 身份置顶到统一置顶区，置顶项不在机器人分组重复显示，点击仍读取当前 primaryChat；无主聊天的机器人也可置顶。机器人置顶是按后端身份隔离的 localStorage 导航偏好，不把 BOT Chat 写入 `/api/chats/order`，不受重新开始导致的主 Chat 更换影响。普通 Chat 置顶继续使用 Platform 协议。

BOT 聊天沿用普通对话布局，不增加主聊天／分身标识、返回主聊天按钮或分身历史入口。BOT 所有聊天隐藏规划和终端入口，主聊天另隐藏模型及编辑开关；其余 mode 仍使用后端 interactionConfig。重新开始会先显示严重影响提示：旧分身结果仍在旧聊天，不会转投新主聊天，排队工作可能取消；确认后归档旧主聊天，再以 /api/send 开新主聊天。主聊天运行或待确认时不允许重新开始。

Platform 与 Desktop 的 BOT 主 lane 输入走 `/api/send`，由 Platform 排队或交给分身。其他 mode 与 Gateway 继续使用 query/steer。空闲时客户端发 `/api/query`，运行中进入本地待发送区并经 `/api/steer` 提交，等待项期间禁用普通发送。query 遇到忙碌会话返回冲突，steer 插入指定 Run 并沿用客户端 steerId。入口判定见 `features/composer/lib/messageEntry.ts`。BTW/explain、等待项作答、空白继续、规划批准与语音协议本轮不改。BOT 的语音/WebApp 支持、进行中筛选与跨 Run 最终结果关联仍待讨论，不标记为已交付。

## 0. 回复与交付规范
- 请用中文回复用户。
- 给用户看的内容不要生成 `.md` 文件；需要生成面向人阅读的交付物时，优先生成 HTML 来替代 Markdown，让人类看效果更好。
- 本文件、`CLAUDE.md`、`README.md` 等仓库规范或项目文档属于项目约定文件，不受上一条“不要生成给人看的 `.md`”限制。

已有 Chat 的 Agent/Copilot 路由独立读取 `/api/chat`，不等待当前 Agent hydration；composer 单独检查可用性，404 时显示 `/agents/:agentKey` 配置链接并禁用继续执行，历史 owner 不由路由或有效 Agent 目录覆盖。详见对话加载与 Composer 专题。

当前智能体详情必须独立保存在 `currentAgent`，只由 `/api/agent` 及服务端确认的配置变更更新；`agents` 只保存 `/api/agents` 导航摘要。禁止用列表替换、合并或回填当前详情，也不能以请求时序、字段缺失保护或列表优先级判断代替结构隔离。当前 Composer/执行元数据只读匹配 owner key 的 currentAgent；详情未加载不得从列表构造详情。

## 1. 项目概览
`agent-webclient` 是 AGENT 协议调试前端，用于消费后端 `/api/*`、`/ws` 和 `/api/voice/*` 能力并展示对话、事件流、工具执行和调试信息。它不是业务官网或通用后台，而是面向协议联调、运行观察和前端交互验证的专用客户端。

工具时间线支持临时 `tool.output`：按 `toolId` 投影 stdout/stderr segment 和单调 `chunkIndex`，单调用最多保留 1 MiB 头尾；运行期使用只读 xterm 按实际缓冲内容完整增高展示并解释换行、回车、退格和 ANSI 控制，`tool.result` 是唯一终态并销毁、替换过程终端。过程输出只属于 live/attach 状态，不进入冷回放、transcript 或导出。

Native `wait` 使用 `tool.wait` 的完整状态投影同 Run 等待，旧上游 `tool.wait.update` 在解码时归一，时间线使用独立小卡片按绝对期限本地倒计时，不显示参数表或折叠控件。说明只取本次调用的 description（实时事件优先，其次调用参数），不回退工具定义说明；结束后按结果 `reason` 显示结束原因并移除倒计时、进度条和按钮。“立即继续”仅在根 Run 等待的卡片 hover、键盘聚焦或提交中显示，不经过输入框，直接向 `/api/steer` 发送空白 steer；Platform 把它当作正文为空的普通 steer，回显的 `request.steer` 没有内容，沿用既有规则不渲染用户消息，结果带 `continued: true` 时卡片显示“已立即继续”。等待中的输入框发送仍直接 steer（BOT 聊天走 `/api/send`），只进入待消费队列，不代替等待项作答；attach 的 `seq:0` 快照不修改续传 cursor，冷回放与导出不保留等待过程。

## 2. 技术栈
- 框架：React 18
- 语言：TypeScript
- 构建：Webpack 5、webpack-dev-server
- 样式：CSS、PostCSS、CSS Modules
- UI：Ant Design、`@ant-design/x-markdown`、`@ant-design/cssinjs`（`<ai-chat>` 组件）
- 编辑器与终端：Monaco Editor、`@xterm/xterm`、`@pierre/diffs`、Mermaid、ECharts、PDF.js、React Virtuoso、React Router 7、Tailwind CSS 4
- 数学公式：KaTeX
- 测试：Jest、ts-jest
- 发布：Desktop Program Bundle，交付 `frontend/dist` 与 manifest；HTTP 托管在 Desktop main process 中实现

## 3. 架构设计
应用采用单页前端结构，`src/app/App.tsx` 负责装配 Ant Design 主题与应用上下文，`src/app/index.tsx` 负责入口挂载与全局样式引入。全局状态由 `src/app/state/AppContext.tsx` 统一导出，领域状态、action、初始值和单领域 reducer 由对应 feature 所有，`src/app/state/` 只负责扁平 `AppState`、`AppAction`、初始状态和跨领域 reducer 的组合；消息输入、流式事件消费、语音播放、计划面板、前端工具渲染等能力继续按 `features/*/{components,hooks,lib}` 组织。

核心调用链如下：
- 用户在 Composer 区输入消息
- `src/features/composer/hooks/useMessageActions.ts` 对 BOT 聊天经统一数据层 `/api/send` 受理普通用户文本；其他 mode、空消息续跑与专用 params 走 `RunTransport.startQuery` 的 `/api/query` 路径，入口判定在 `src/features/composer/lib/messageEntry.ts`
- `src/features/transport/lib/platformRunTransport.ts` 与 `src/features/transport/lib/platformFrameClient.ts` 统一传输 Run stream 和控制请求，`src/features/events/lib/eventProcessor.ts` 将协议事件投影为命令
- `src/features/conversation/hooks/useConversationEventHandler.ts` 统一消费 SSE、WebSocket、Composer 与 Voice 事件源，并将命令归并为当前对话运行态
- `src/features/timeline/components/*`、`src/app/layout/*`、`src/features/plan/components/PlanPanel.tsx`、`src/features/tools/components/FrontendToolContainer.tsx` 根据状态树渲染
- `src/features/voice/lib/voiceSession.ts`、`src/features/voice/hooks/useVoiceChatRuntime.ts` 与 `/api/voice/ws` 负责媒体采集/播放和 v1 控制；Query/TTS 编排在 Platform

## 4. 目录结构
- `public/`：HTML 模板等静态入口资源
- `docs/`：中文专题文档，按两位编号和模块分段组织，覆盖前端协议消费、运行态 UI、管理台、页面能力与部署专题
- `src/app/`：应用壳层，包含入口装配、启动引导（`bootstrap/`）、布局（`layout/`）、页面（`pages/`）与 `state/`；`app/pages` 只保留路由参数适配、页面 `<main>` 和 feature 装配，不实现 CRUD、表单、数据加载或领域校验
- `src/export/`：静态对话 HTML 导出与公开分享的独立只读渲染运行时
- `src/chat-element/`：独立可嵌入的 `<ai-chat>` Web Component 源码（经 `npm run build:ai-chat` 构建）
- `src/features/`：按业务域拆分的功能模块；每个域按 `components/`、`hooks/`、`lib/` 分层
- `src/features/appearance/`：主题偏好、皮肤资源、文档语义 token、Ant Design 配色与独立 Desktop appearance `"1.1"` 消费；`AppState.themeMode` 只投影最终明暗，宿主临时外观不持久化
- `src/features/agents/`：Agent 管理台、创建、CRUD、排序、ZIP 导入、专属 Skill、模型/工具配置、源码编辑和项目创建能力
- `src/features/artifacts/`：产物发布列表、产物面板与附件预览
- `src/features/auth/`：Gateway 鉴权边界与会话登录恢复
- `src/features/automations/`：Automation 列表、Execution 历史、编辑 Drawer、领域运行时和表单/DTO 纯逻辑
- `src/features/btw/`：旁聊（Side Question）与独立选区解读（`/explain/:chatId`）运行时和界面
- `src/features/catalog-order/`：Agent / Connector / Skill 等目录置顶与排序状态
- `src/features/chats/`：历史聊天目录、摘要、未读状态和聊天 CRUD UI
- `src/features/command-center/` / `src/features/shortcuts/`：跨领域命令容器与全局快捷键装配
- `src/features/composer/`：输入框、附件/引用草稿、斜杠命令、模型与权限控制、语音输入与消息发送路由
- `src/features/connectors/`：MCP/CLI/VIEW 连接器安装包目录、ZIP 与 MCP 地址导入、外部包删除确认与占用诊断、组件概览、JSON 配置编辑与同步状态
- `src/features/conversation/`：当前对话加载、切换、live/replay 事件编排与 session 快照
- `src/features/debug/` / `src/features/overview/` / `src/features/source/`：右栏内容与独立 Viewer Surface
- `src/features/display/`：过程展示档位与展示偏好
- `src/features/events/`：AGENT 协议事件到 `EventCommand` 的纯投影，不依赖 React 或 transport
- `src/features/execute/`：单次执行测试页（`/api/execute`）与结果展示
- `src/features/kbases/`：知识库中心 `/kbases`、多集合管理、索引状态与召回调试
- `src/features/mailbox/`：收件箱直达页 `/mailbox`、来信状态与人工重投/丢弃
- `src/features/archive/` / `src/features/memory/`：归档与记忆管理页面、内嵌面板及各自运行时；不再归入 Settings
- `src/features/model-config/`：Composer 与 Agent 管理台共用的模型菜单 presenter，以及模型、reasoning、service tier 的 React-free 归一化逻辑
- `src/features/plan/` / `src/features/tasks/`：结构化计划面板、任务运行态与子任务视图
- `src/features/project/`：项目工作区文件树、变更列表与 Diff 浏览器
- `src/features/registries/`：providers/models 与非 MCP tools 管理台的界面、加载/刷新运行时、编辑状态和配置映射逻辑；VIEW 统一在连接器管理，旧 viewport-servers 不进入此管理台
- `src/features/resource-assistant/`：资源页/查看器关联的智能体协作辅助能力
- `src/features/runs/`：run 身份、运行态查询和 attach/detach 事件契约
- `src/features/search/`：Cmd+K 全局对话搜索面板与行投影
- `src/features/selection/`：正文划词工具条、批注编辑与选区片段状态管理
- `src/features/settings/`：外观、语言与客户端通用设置面板
- `src/features/skills/`：技能中心 `/skills`、技能包管理、文件预览与置顶状态
- `src/features/surfaces/` / `src/features/viewers/`：独立窗口外壳、路由目标与带鉴权/跳转行为的内容渲染
- `src/features/terminal/`：嵌入式终端工作区、xterm 过程终端与宿主桥接适配
- `src/features/timeline/`：时间线 view model、展示组件和仅与展示有关的交互
- `src/features/tools/`：前端工具容器、HITL awaiting（question/approval/form/plan）与工具运行态
- `src/features/transport/`：SSE/WebSocket 客户端、帧处理、重试和 executor，不解释业务事件
- `src/features/usage/`：用量统计快照、上下文窗口与费用汇总展示
- `src/features/voice/`：实时语音通话会话、音频采集/播放与听写音频捕获
- `src/features/web-preview/`：网页预览标签页与刷新控制
- `src/features/workers/`：侧栏机器人/对话/项目导航、统一 Pinned 列表与 Worker 选择装配
- `src/shared/`：跨领域基础设施，包含 `config/`（运行时配置与开关）、`contracts/`（协议/桥接类型）、`creation/`、`data/`（端点、API 客户端、鉴权、请求路由与轻量 server-state 缓存）、`hooks/`、`i18n/`、`icons/`、`styles/`（全局 token、reset、基础排版与主题工具）、`components/`、`ui/`（通用基础 UI 组件）、`types/` 与 `utils/`（通用工具函数）；领域样式由 app/feature 自有 CSS Modules 承担
- `scripts/`：Program Bundle、协议同步和构建辅助脚本
- `Makefile`：本地开发、测试、构建与 Program Bundle 发布入口
- `webpack.config.js` / `tsconfig.json`：当前 TypeScript + Webpack 构建链必需配置

`features/**`（含测试）不得反向导入 `@/app/pages/**` 或 `@/app/layout/**`；可依赖 `app/state` 的组合上下文，但领域类型必须直接从所属 feature 或 `shared/contracts` 导入。`shared/**` 不得导入 `app/**` 或 `features/**`，`app/pages/**` 不得直接导入 `shared/data`。`features/**/lib/*.ts` 保持 React-free，React presenter 放在 `components/*.tsx`。领域数据加载时机、刷新策略和响应解释归 feature，`shared/data` 只保留端点、DTO 与请求执行契约。`npm run check:boundaries` 会检查运行时 feature DAG、状态类型所有权、workers 管理职责和 shared 全局样式选择器，任意循环依赖或反向依赖都会失败。

## 5. 数据结构
领域类型由所属模块维护，`src/app/state/types.ts` 只组合扁平 `AppState`：
- `src/shared/contracts/agentEvents.ts`：wire event、awaiting 和 usage 协议类型
- `src/features/agents/lib/agentState.ts`：`Agent` 与 Agent 管理状态
- `src/features/workers/lib/workerState.ts`、`src/features/chats/lib/chatState.ts`：`WorkerRow`、`Chat` 与导航摘要
- `src/features/conversation/lib/conversationState.ts`、`src/features/timeline/lib/timelineState.ts`：会话、run/session 与时间线节点
- `src/features/tools/lib/toolsState.ts`、`src/features/plan/lib/planState.ts`、`src/features/tasks/lib/tasksState.ts`：工具、awaiting、plan 与 task runtime
- 其余拥有全局字段的 feature 在各自 `lib/<domain>State.ts` 维护状态、action、初始值和 reducer

这些结构服务于事件回放、实时流式更新、工具渲染、语音联动和调试面板展示。历史 replay 后必须以 `/api/chat.awaiting` 校准唯一可操作 HITL；孤立 `awaiting.ask` 只保留为历史事件。

## 6. API 定义
接口消费封装位于 [`src/shared/data/`](./src/shared/data/)，其中 [`src/shared/data/api/endpoints.ts`](./src/shared/data/api/endpoints.ts) 统一注册接口，[`src/shared/data/api/http.ts`](./src/shared/data/api/http.ts) 与 [`src/shared/data/api/routedClient.ts`](./src/shared/data/api/routedClient.ts) 负责请求执行和传输路由，当前使用的主要接口包括：
- `GET /api/agents`
- `GET /api/agent`
- `GET/PUT /api/skills`：GET 返回全局有效技能目录与用户级 `pinned`，可选 `agentKey` 仅计算 `configured`；PUT 单条 `{id,pinned}` 更新置顶。Composer 一次查询获得列表与置顶。
- `GET /api/admin/skills`：HTTP 返回 `{skills,packages,pinned}` 聚合管理目录；管理页不请求 `/api/skills` 或业务 WS。
- `PUT /api/admin/skills/pin`：HTTP `{id,pinned}` 返回 `{pinned}`，与使用端共用用户级置顶存储；旧包列表 GET 仅在 Platform 保留供 Desktop。
- `GET /api/admin/tools`
- `GET /api/chats`
- `GET /api/chat`
- `GET /api/view`：builtin/connector 统一视图；HTTP/WS 共享契约，source 必填
- `GET /api/file`
- `GET /api/project/git`：按实际 Workspace 独立读取 Git 快照，不按 mode 筛选，不进入 Agent 列表/详情；只在主界面 New Chat 上框按有效 workspaceDir 异步消费，Platform 走 WS、Gateway 保留 HTTP；实际 HEAD 缓存 30 秒、非仓库 5 分钟、临时失败退避 10 秒
- `GET/POST /api/project/git/branches`：按需加载本地分支、校验 revision 后切换或新建并切换；Platform 同路径支持 WS 读写，保持 Git 本地改动保护，不修改 `expectedBranch` 配置；列表和写入响应直接更新快照缓存
- `GET /api/project/tree`
- `GET /api/project/changes`
- `GET /api/project/diff`
- `POST /api/send`：直连 Platform/Desktop 时 BOT 聊天的主 lane 文本发送，返回 mailId/chatId/delivery/runId，支持活动会话插入或排队、按 requestId 幂等；收件箱三箱按 box 过滤。
- `POST /api/query`：保留的对话流及专用入口；`agentKey` 是唯一 Agent 路由字段（包含 TEAM），缺省时由后端按现有上下文推导
- `GET /api/attach`：Run 事件续接；必须传 `runId` 和 `agentKey`，后端按 run metadata 校验 agentKey
- `POST /api/submit`：Run 前端工具 / awaiting 提交；必须传 `runId` 和 `agentKey`，后端按 run metadata 校验 agentKey
- `POST /api/interrupt`：Run 中断；必须传 `runId` 和 `agentKey`，后端按 run metadata 校验 agentKey
- `POST /api/steer`：Run steering；必须传 `runId` 和 `agentKey`，后端按 run metadata 校验 agentKey
- `GET /api/voice/ws`：语音 / TTS WebSocket
- `GET /ws`：部分实时流式能力的 WebSocket 通道

接口统一按 `ApiResponse` 结构读取，错误会被包装为 `ApiError`。

## 7. 开发要点
- 环境变量以根目录 [`.env.example`](./.env.example) 为契约来源，本地开发使用 `.env`，Program Bundle 运行参数由 Desktop 宿主注入。
- 仓库统一使用 `npm`；根目录提交 `package-lock.json`，不使用 `pnpm` / `yarn` 锁文件。
- 本地开发代理依赖 `webpack.config.js` 中的 `devServer.proxy`，普通 API 与主 `/ws` 代理目标由 `BASE_URL` 控制，语音 HTTP 与精确 `/api/voice/ws` 同样使用 `BASE_URL`；入口须部署 `VOICE_ENABLED=true` 和 capabilities.enabled。
- Desktop Program Bundle 只交付 `frontend/dist` 和 manifest；静态资源、SPA fallback、`/api/*`、`/api/voice/*` 与 `/ws` 代理由 Desktop main process 托管。
- Desktop main process 负责 Program Bundle 的静态托管和代理；WebClient 仓库不维护第二套生产发布链。
- 语音通话和输入法语音均使用浏览器 AudioContext、getUserMedia。输入法语音由 DICTATION_ENABLED 和同源 Platform 代理的 dictation capabilities 驱动，只写 Composer 草稿。语音通话由 VOICE_ENABLED 和 Platform capabilities 驱动。
- `src/app/index.tsx` 引入 `src/shared/styles/globals.css`、`src/shared/styles/overlayScrollbars.css` 与 `katex/dist/katex.min.css` 作为全局样式入口；领域组件自行引入 `*.module.css`，Ant Design portal 通过局部 `:global(...)` 兼容，不得把领域选择器放回 shared globals。

## 8. 开发流程
本地开发流程：
1. `cp .env.example .env`
2. 在 `.env` 中设置可访问的 `BASE_URL`，目标部署验收通过后才设置 `VOICE_ENABLED=true`
3. `make install`
4. `make dev`
5. `make test`
6. `make build`

Git 提交与推送规范：
- 当用户说“提交”“提交一下”“提交代码”等要求时，默认流程是先提交本次目标改动，再继续 `push` 到远端分支，直到远端同步完成。
- 提交前必须核对 `git status`、暂存区范围和 diff，只提交本次任务相关文件；未跟踪文件或无关本地改动不得顺手带入。
- 如果 `push` 因远端前进被拒绝，先安全 `fetch` / `rebase`，必要时重新验证，再继续 `push`；不要停在本地提交。
- 完成后报告 commit、远端分支同步状态，以及仍保留的未跟踪或无关改动。

## 9. 已知约束与注意事项

- Compact 消费两级协议：80% 尝试 L1、硬保留最近 5 次完整工具调用，L1 后仍达 90% 才执行 L2。自动阶段按 Chat/Run/cycleId 跟踪，cycleComplete:false 不提前关闭等待；仅维护当前 Platform compact 字段，不再消费旧 generation、tool digest、消息计数和 boundary 字段。
- 本仓库是后端协议的消费方，不在前端定义或修改后端协议语义。
- 本地开发依赖外部 AGENT API / 语音服务，脱离后端无法完成核心联调。
- 若上游返回非标准 JSON、SSE 帧格式异常或 WebSocket 事件不完整，前端会以错误态显示，但无法替代后端修复协议问题。
- 语音、前端工具和运行态调试能力对浏览器能力、代理配置和后端实时链路较敏感，回归时需要重点验证。

## 专题文档索引
### 01 应用基础
- [01-应用基础-应用入口路由与布局壳层](docs/01-应用基础-应用入口路由与布局壳层.md)
- [03-应用基础-运行时配置与功能开关](docs/03-应用基础-运行时配置与功能开关.md)

### 10 协议数据
- [10-协议数据-事件数据结构与协议枚举](docs/10-协议数据-事件数据结构与协议枚举.md)
- [11-协议数据-API端点注册与DTO](docs/11-协议数据-API端点注册与DTO.md)
- [12-协议数据-请求路由缓存与鉴权错误](docs/12-协议数据-请求路由缓存与鉴权错误.md)
- [13-协议数据-流式传输SSE与WebSocket](docs/13-协议数据-流式传输SSE与WebSocket.md)

### 20 对话输入
- [20-对话输入-对话加载回放与LiveSummary](docs/20-对话输入-对话加载回放与LiveSummary.md)
- [21-对话输入-Composer输入与快捷交互](docs/21-对话输入-Composer输入与快捷交互.md)
- [22-对话输入-消息发送路由与运行控制](docs/22-对话输入-消息发送路由与运行控制.md)
- [23-对话输入-运行参数模型与访问级别](docs/23-对话输入-运行参数模型与访问级别.md)
- [24-对话输入-附件上传与引用](docs/24-对话输入-附件上传与引用.md)

### 30 运行时间线
- [30-运行时间线-时间线事件处理与渲染](docs/30-运行时间线-时间线事件处理与渲染.md)
- [32-运行时间线-计划事件与任务视图](docs/32-运行时间线-计划事件与任务视图.md)
- [33-运行时间线-Artifact发布与资源预览](docs/33-运行时间线-Artifact发布与资源预览.md)
- [34-运行时间线-统一DocumentSurface](docs/34-运行时间线-统一DocumentSurface.md)

### 40 交互容器
- [41-交互容器-FrontendTool容器协议](docs/41-交互容器-FrontendTool容器协议.md)
- [42-交互容器-HITL-Awaiting协议与状态机](docs/42-交互容器-HITL-Awaiting协议与状态机.md)
- [45-交互容器-HITL-Form表单HTML交互](docs/45-交互容器-HITL-Form表单HTML交互.md)
- [46-交互容器-VIEW连接器](docs/46-交互容器-VIEW连接器.md)

### 50 Worker管理
- [50-Worker管理-AgentTeam选择与Worker列表](docs/50-Worker管理-AgentTeam选择与Worker列表.md)
- [51-Worker管理-Agent管理台](docs/51-Worker管理-Agent管理台.md)
- [52-Worker管理-Registry管理台与工具目录](docs/52-Worker管理-Registry管理台与工具目录.md)
- [53-Worker管理-连接器](docs/53-Worker管理-连接器.md)

### 60 页面能力
- [60-页面能力-Memory页面](docs/60-页面能力-Memory页面.md)
- [61-页面能力-Archive归档页面](docs/61-页面能力-Archive归档页面.md)
- [62-页面能力-Automation页面](docs/62-页面能力-Automation页面.md)
- [63-页面能力-Project文件浏览器](docs/63-页面能力-Project文件浏览器.md)
- [64-页面能力-知识库中心](docs/64-页面能力-知识库中心.md)

### 70+ 周边能力与交付
- [70-语音能力-语音输入ASR与TTS](docs/70-语音能力-语音输入ASR与TTS.md)
- [80-界面基础-样式主题基础UI与国际化](docs/80-界面基础-样式主题基础UI与国际化.md)
- [81-宿主集成-Desktop宿主桥接](docs/81-宿主集成-Desktop宿主桥接.md)
- [82-界面基础-皮肤与背景协作](docs/82-界面基础-皮肤与背景协作.md)
- [90-交付运维-开发代理与Desktop托管](docs/90-交付运维-开发代理与Desktop托管.md)
- [91-交付运维-版本化打包与部署](docs/91-交付运维-版本化打包与部署.md)
- [92-质量验证-手工测试用例](docs/92-质量验证-手工测试用例.md)

VIEW 使用 `/api/view` 与 `view: {source,key,connectorId?,version?,hash?,renderer?}`；HTTP/WS 共享契约，连接器只按事件 hash 读取快照。Markdown VIEW 块为 ` ```view key=<connectorId>/<viewKey> ` 加 JSON 数据，只渲染平台 `content.view`/`content.snapshot.views` 绑定的块，语法与平台共用 golden 用例；带 `query=<name>` 的块正文是参数，`ViewEmbed` 经 `/api/view/query`（带内容节点 runId）执行快照声明的查询，模板用 `viewHost.query()` 重新查询（返回 `{data, executedAt}`，同名查询以最后一次为准）；内置与外部连接器的 native/cli/mcp 查询共用同一接口。新 VIEW iframe 仅 `allow-scripts`，HITL 表单只响应宿主收集；display VIEW 仅可通过 viewHost.invoke 请求快照声明的 actions，必须经宿主确认、平台实时鉴权及幂等收据执行，保留 CSP 禁止原生表单和网络直连。QLC 当前为 JSON 兜底，旧 viewport 接口与字段已移除；详见 [VIEW连接器](docs/46-交互容器-VIEW连接器.md)。

运行中附件 steer 复用 `/api/upload` 与 `references`：支持纯图片、HTML/MD 等普通文件与混合附件；待发送队列、取消/拒绝恢复、实时与历史时间线均保留附件。同一主 Chat 的首次 query 要求非空正文，后续 query 可只带有效文件或选区引用；空正文且无引用的 query 仅在已有主 query 历史、服务端 Chat 明确 `canContinue:true` 且无活动 Run 或待处理 awaiting 时允许；Run 结束后，已有主 query 历史的纯引用排队项也可转为后续 query；缺少历史确认时恢复输入区等待正文。详见 [消息发送路由与运行控制](docs/22-对话输入-消息发送路由与运行控制.md)。

连接器认证支持六种 authMode：none、self、token、oneid（别名 oneid-token）、oauth、mcp。none 在 Composer 与管理页直接显示无需配置，不请求认证接口；Desktop 复用通用展示，没有独立连接配置流程。详见 [连接器](docs/53-Worker管理-连接器.md)。

`/api/agent` 的 tools、skills、connectors 统一为 ID 数组；tools/skills 是已发布运行时关联，connectors 是已保存的非预置挂载。展示元数据分别取工具、技能和连接器目录。`toolBindings` 仅由 `/api/admin/agent` 及管理端创建、修改、改名响应返回，描述预置、自身、连接器和运行时工具的来源、removable、excluded 与 active。管理界面锁定不可删除项并展示排除状态；表单仅从 definition.toolConfig.tools 初始化自身工具，保留 excludeTools，避免把有效工具列表写回源码。预置和排除由 Platform / agent.yml 源码配置管理。

连接器使用与管理接口分别定义 DTO。Composer 开关只读取当前 Agent 的已保存 connectors，不单独读取 `/api/agents/connectors`，单项写入仍用该路径。目录 `/api/connectors?agentKey=...` 提供 id/name、可选 description/iconUrl/mutuallyExclusiveWith、`availability` 状态及原因、实际挂载 `active` 和 MCP 同步快照，并返回 Agent 的 reloadPending。账号断开会在连接器名称下提示重新连接，保留挂载开关和解除操作。目录读取不执行 CLI 或主动探测上游，不调用管理接口。`/agents` 的能力区按连接器、工具、技能排列，管理接口展示预置、声明和实际生效连接器，点击展开所属工具。原生归属取 nativeTools、MCP 按当前 Agent 过滤，连接器工具不重复列入自身工具，预置挂载只读。连接器管理“发起对话”读取 `/api/admin/agent` 的 `connectorBindings` 完整生效状态。两套挂载 PUT 都由 Platform 拒绝预置修改（403 preset_connector_readonly）。

Composer 的连接器目录、Agent 关联读取与开关写入统一经 routedClient：Platform 复用主 WS（Desktop 走 Frame Port/Broker），Gateway 当前保持 HTTP。Agent 沿用详情缓存与请求合并，目录不缓存，保存使 Agent 缓存与在途检查失效；WS 失败不回退 HTTP、不自动重放写入；管理和认证接口仍保持 HTTP。

平台控制审阅使用 Platform 内置 HTML 的 `mode: form` view，业务数据位于 wire `form.data`；通用 Approval 不含 review 扩展。HTML Form 宿主限制整体高度、仅响应主动 collect、超时不自动提交。见 [Form 表单](docs/45-交互容器-HITL-Form表单HTML交互.md)。

工具展示使用 Platform 解析的 label/toolLabel，源码名称仅由 i18n.label 定义。Desktop 宿主在连接建立时同步全局语言，设置切换时由宿主侧通过 `/api/locale` 更新已连接通道；WebClient 普通请求与 query/attach 不携带 locale，不维护请求或 Run 级语言。见 [界面国际化](docs/80-界面基础-样式主题基础UI与国际化.md)。

知识库中心 `/kbases` 由 `features/kbases` 管理，创建使用 `collections:[{name,sourcePath}]`，召回使用 `method`（缺省 `query`）与可选集合范围，每条 chunk 展示 collection、相对文件路径与行号。单通道可用性以 KBX status 为准；图谱构建尚未接通，见 [知识库中心](docs/64-页面能力-知识库中心.md)。

管理工具归属：`/api/admin/tools` 与 Agent 管理详情的 `toolBindings` 仅展示独立工具；原生连接器工具及 MCP 工具由 `/api/admin/connectors` 每项的 `tools` 提供名称、说明与路由标识。`catalogVisible:false` 仍限制独立目录，不阻止在所属连接器中查看详情；不改变原始 definition、运行时工具集合及挂载权限。通用 bash/file_read 依赖不视作连接器所属工具。

管理详情与管理端创建、修改、改名响应不再返回顶层 tools，工具展示使用 toolBindings，编辑与保存使用 definition.toolConfig；使用端 /api/agent.tools 保留运行时工具 ID 数组。

`/agents` 的连接器管理编辑 `definition.connectorConfig.connectors` 对应的表单草稿，随 Agent 创建／保存统一提交；预置按 connectorBindings.source 锁定，包 builtin/readOnly 不限制普通挂载选择。未保存增删与后端 active/pendingRemoval/reloadPending 分开展示，目录与运行快照刷新不覆盖草稿；安装、卸载及账号配置通过新窗口进入连接器中心。

共享知识库通过单个 kbaseConfig.libraryId 绑定所有 Native Agent，Workspace 独立用于项目与编辑。项目创建可选已有库或从目录同时建库与 Agent；中心 collection 保存 include/exclude/chunk。source.publish 的 libraryId/agentKey 必须在 live/replay 投影保留；来源详情通过专用 Chat 已发布来源 read/file API 回读，不转换成 Workspace /api/resource 链接。旧 Agent refresh 与等待回执已删除，库中心自动维护。

集合支持 description，管理表单保留 include/exclude/chunk/defaultQuery。知识库配置不授予来源目录的文件读写权限，旧 editable 字段已删除；目录权限统一由 Agent Workspace、hostAccess 与通用 AccessPolicy 决定。editingMode 仅控制本次 Workspace 编辑，四种 Native Agent 显式 true/false 语义一致；省略时沿用模板默认值（KBASE 只读，其他可编辑）。

Composer 模型、思考强度与 service tier 按 Chat 隔离，旧 Chat 从最近主 Run 恢复，不随 New Chat 的 Agent 默认值修改；已有 Chat 的菜单调整仅作为下一次 query 覆盖，不写 Agent 配置。偏好按后端与身份隔离保存于 sessionStorage，详情见运行参数专题。

TEAM 与普通 Agent 共用 agentKey 身份、目录、管理和运行控制。成员配置来自 teamConfig；不维护独立 Team 列表。

入口显示只读 Platform 解析后的字段：规划、Workspace 编辑、终端分别按 `/api/agent` 的 `interactionConfig.showPlanningMode/showEditingMode/showTerminal === true` 展示，编辑开关初始始终为关闭，显示时显式发送其值（含 false）、隐藏时省略参数由 Platform 取 Agent 自身默认，刷新后按 `activeRun.planningMode/editingMode` 还原运行中 Run 的选择；编辑只从当前会话的后端 activeRun 快照采纳一次，request.query、Session 与事件缓存不解析或同步编辑状态，详情加载中不得清除选择，项目入口按有效 `workspaceDir`，模型入口按 `interactionConfig.model`；字段缺失或未加载时隐藏，不得按 mode 或 engine 推断。Query 只在规划开启时发送 `planningMode:true`。Agent 管理表单支持这三个入口开关，只保存显式覆盖（包括 false）；未配置字段与恢复默认值仍交由 Platform 解析。

实时语音已切换 Platform v1，浏览器不发 Query/TTS 编排。默认部署开关关闭；隔离测试和 Chrome 合成音频验证通过，真人/供应商/设备验收未完成，不宣称整阶段交付。旧协议、调试面板及 tts-voice 专属消费已同批删除，历史块按普通代码显示。

过程展示配置接受 simple/detailed/summary（不兼容旧 none/full）；本阶段已接入 summary 配置选项、协议类型和 display 元数据，summary 暂复用 Platform 的 simple 白名单（不生成 simple 启动占位），自动思考/工具状态概要及按档位装配 announce/提示词尚未实现；simple 保留后端一次启动提示、模型公示、必要状态及清除，隐藏每轮自动思考、工具等一句话进度；detailed 展示真实过程，不生成占位。Agent 编辑页提供继承模式配置、简洁、详细、概要，各档带内容说明，概要注明当前接入范围。默认值由 Platform 解析的 interactionConfig.defaultDetail 决定（agent.yml 覆盖 agent-settings.yml mode 配置，兜底 simple）；send/query/attach 不得发送 detail（Platform 拒绝），只有 `/detail` 重读空闲历史的 /api/chat 可带 detail，不读取旧全局 detail 偏好。历史 /api/chat.display 与下发 run.start.display 区分 defaultDetail/effectiveDetail；时间线显示后端下发的全部节点，不按档位隐藏思考或工具节点（simple 下工具节点只有 wait 与 simpleVisible 工具如 image_generate），simple 仅隐藏重试提示节点，且会话舞台在 simple 下去掉节点之间的时间线竖线并取消图标列：`TimelineRow` 读交互上下文的 `detailLevel`，把节点图标行内放进各块自己的头部（折叠块走 `icon` 插槽渲染在 label 里，系统提示与卡片类行用行内图标行，steer 指令行的图标与气泡同一行、附件与图标同左边缘），所有行收成单列，正文与折叠展开的明细因此共用同一条左边缘，不需要负边距补偿；正文（`[data-kind="content"]` 与 assistant 消息）不显示节点图标。detailed 仍是图标列 + 竖线（`ConversationStage` 标记 `data-detail-level`，纯样式收敛，不过滤节点）；Agent 管理表单只保存显式覆盖，删除 defaultDetail 恢复继承。详见界面基础专题。

Mailbox 位于 `features/mailbox`，`/mailbox` 直达页面按收件 Agent、类型与状态过滤收件箱，使用 `/api/mails` 与 `/api/mails/action`；侧栏 Settings 菜单与 Quick Actions 均不再提供入口。仅 suspended 的 letter/reply 提供人工重投或丢弃，确认界面显示消费证据与冻结权限。`mail.updated` 刷新收件箱。实时、attach 与历史 request.query/request.steer 只按 Platform 写入的 `origin.type` 区分来源，不依赖 Chat 是否 Primary：无 origin 或 user 为用户输入，完整显示（长文折叠）；所有 Agent 的 letter（含同一 Agent 的不同 Chat、跨 Agent 和 BOT 主聊天向分身派活）均显示“收到{发信人名称}的来信”，正文与附件默认折叠，点击展开；同一 Agent 的 reply/notify 是分身内部回信，时间线不显示提示行、不保留正文与附件，不生成空白消息或问题锚点；其他 Agent 的 reply/notify 显示可展开的回信或即时消息。发信方可点击跳转（BOT 到主聊天，其余到发信 Chat）。ask 保留交互请示。自动化触发的 query 或 steer 按任务名显示折叠来信。Agent 投递不覆盖导航摘要、不进入问题锚点与文本搜索，Run Query 导出不含其正文；收件箱保留全部邮件；普通 wait 支持 reason=mail。


Agent 默认权限由 `accessConfig.default` 持久化，使用目录返回 `defaultAccessLevel`。New Chat 及无历史/本地权限的 Chat 未显式选择时发送 default（后台默认选择器），界面只显示三个具体权限，不显示跟随默认；明确请求审批发送 ask_for_approval；运行中经服务端确认的切档（`/api/access-level` 回执/对账或 `run.access_level.changed`）同时更新 `runtimeAccessLevelByRun`、`lastRunAccessLevelByChatId` 与该原 Chat 的 `accessLevelByChatId`，Run 结束后不弹回旧档位；历史已完成 Chat 在无本地偏好时沿用最近根 Run 的有效权限，有本地偏好时保留本地偏好。v3 偏好读取 v2 时将旧显式 default 映射为 ask_for_approval，不恢复旧 v1，切档不保存 Agent 配置。编辑器清除默认与重置 interactionConfig 独立。


主要对话（primaryChat）导航仅作用于显式 `mode=BOT`（见 `features/chats/lib/primaryChatIntent.ts`），不显示“主要对话”标题；其余模式保持普通导航、置顶、预览和新建会话，文字／语音创建均不发送 `primary:true`。

`release:conversation-export` 仅在本仓构建、校验并输出分享模板 `dist/conversation-export.zip`，不读写 Hub 源码仓库。完整内容 hash 为唯一版本，build.commit/dirty 仅记来源。Hub 管理员上传后手动启用。
