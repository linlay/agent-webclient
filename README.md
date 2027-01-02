# AGENT Webclient

AGENT Webclient 是面向智能体平台的前端展示框架，在桌面端的中文服务名为“智能体客户端”。它把智能体后端输出的对话、事件流、计划、工具调用、人工确认、产物和用量数据，整理成一个可直接使用的 Web 工作台。

后端负责智能体如何运行，AGENT Webclient 负责把运行过程展示清楚，并提供操作、调试和交付界面。

过程展示配置支持 Simple、Detailed、Summary；Summary 本阶段完成配置和协议识别，自动状态概要及提示词差异尚待接入，详见[过程展示配置](docs/80-界面基础-样式主题基础UI与国际化.md#过程展示与-agent-配置)。

WebClient 侧栏顶部「置顶」集中展示工作项（BOT、群聊）和对话（普通、项目）。通过行尾菜单置顶或取消，拖动或按 Alt + ↑/↓ 在各自组内排序。收起侧栏后可从图钉打开同一列表。工作项偏好保存在浏览器，对话顺序由 Platform 的 `chat-pinned.json` 管理。各 Worker 的 5 条预览在后端截取前排除置顶对话，历史总数保持完整。

Standalone 支持浅色/深色/跟随系统、内置薄雾、PNG/JPEG 背景与 Desktop `"1.1"` ZIP 皮肤。`DESKTOP_APP=true` 且宿主明确声明透明合成能力时，主聊天复用 Desktop 唯一壁纸；否则使用匹配明暗的实色。演示运行 `npm run preview:appearance`，详见[皮肤与背景协作](docs/82-界面基础-皮肤与背景协作.md)。

## 这个项目是什么

`agent-webclient` 是 AGENT 协议的 Web 客户端。它不包含智能体后端，也不定义模型、工具、调度、记忆或权限的最终语义；它消费上游 `/api/*` 与 `/ws` 能力，为智能体平台提供统一前端。

公开对话分享不由本项目运行或代理。Desktop 向 Tunnel 一次提交 `ConversationSnapshotV1` 和已发布的 HTML 附件；Tunnel 保存冻结副本，并在公开 `/share/{shareId}` 使用当前分享渲染包生成 HTML。

对话静态 HTML 使用 `ConversationPreview → ConversationStage` 的统一展示链路和严格的 `ConversationSnapshotV1` parser。`npm run release:conversation-export` 独立构建模板、manifest、JS、CSS 和字体，并输出 `dist/conversation-export.zip`，管理员在 Hub 版本管理页上传后手动启用；普通 WebClient 构建和 Program Bundle 不包含或发布它。模板引用内容 Hash 资源并保留 SRI；Tunnel 使用当前资源集渲染新页面，同时保留历史资源集供已有 HTML 引用。Desktop 的本地 HTML 导出仍从 Tunnel 获取当前模板后在本地组装文件，附件预览仅在在线分享页可用。

同一份 ZIP 可用于不同部署。Hub 根据 `BRAND_ID`、`PRODUCT_NAME` 和可选的 `PRODUCT_DOWNLOAD_PAGE_URL` 生成公开应用入口，公开资源源站由 `SHARE_PUBLIC_BASE_URL` 提供。本地 HTML 只使用 WebClient 的 `BRAND_ID` 和 `CONVERSATION_EXPORT_ASSET_ORIGIN`，不显示应用入口。入口、弹窗和标签页从模板运行脚本所在站点请求 `/assets/conversation-export/brand/{brandId}/icon.png`，图片不可用时显示包内通用 SVG。本地未配置品牌时不设置标签页图标。

分享运行时通过 Ant Design `ConfigProvider` 将页面 nonce 传给动态样式。Tunnel 每次渲染分享或返回可下载模板时，都会生成独立的 32 字节随机 nonce，同时填入 CSP 与 `conversation-export-style-nonce` 元数据；本地导出客户端仍只替换 Snapshot、资产 origin 和品牌占位符，不需要生成 nonce。新增运行时资产必须发布为新 hash 集合，不能覆盖历史资源。

每份 HTML 的 `conversation-export-asset-set` 同时绑定主 JS/CSS 和 HTML 附件预览的 bootstrap；iframe 请求携带 `embed=1&assetSet=<父页面版本>`，指定版本缺失时显示预览失败并保留下载入口，不改用当前版本。动态 JS 和独立 SVG 使用 `runtime.js` 所在版本目录，CSS 字体使用同包相对路径，Material 图标精灵随 HTML 内嵌。构建检查拒绝 CSS 引用包外资源。Desktop 的模板缓存策略保持不变；附件原文自带的第三方 HTTPS 依赖不属于渲染包，也不做 URL 改写。

公开分享中的已闭合完整 HTML 代码块默认显示静态视图，片段默认显示代码并可手动预览；残缺块禁用视图。`ShareHtmlCodeBlock` 负责切换、复制原文、放大与重试，和附件适配器 `ShareHtmlPreview` 共用 `ShareHtmlFrame` 的文档绑定通道。正文只在可见且选中视图时占用现有并发槽位，离屏／切换／关闭时销毁 iframe 并取消读取，成功以 bootstrap 的 `rendered` 通知为准。短内容按实测高度展示，内联上限为 `min(600px, 70vh)`。正文入口 `/share/{id}/html-preview?assetSet=<父页面版本>` 只返回预览壳，原文经端口一次交付；DOMPurify 只清理预览副本，HTTP CSP 阻止内容脚本、外部资源和导航，保留 HTML/CSS/SVG 与 CSS 动画。聊天、Desktop 面板、本地离线导出和 HTML 附件的既有权限不变。发布时先部署支持该入口的 Hub，再上传、启用模板 ZIP；回滚重新启用旧模板。

分享和 HTML 将同一轮的执行过程、引导语句和交互记录按时间顺序收进一个默认折叠的区域。展开后可查看只读的 `awaiting-answer` 卡片。最终答复、生成图片和终态错误直接显示。Snapshot V1 的可选 `turn.error` 转成一条终态错误，旧失败快照使用通用提示。Markdown 由 Platform 生成问答摘要，包含未完成状态和错误兜底，不包含交互明细。发布时先交付兼容新字段的 Tunnel 渲染资源，再交付 Platform／Desktop；旧快照缺失的交互和具体原因需从原对话重新分享，不做历史回填。

本地调试分享页时运行 `npm run preview:conversation-export`，打开 `http://127.0.0.1:11959/preview`。默认无品牌。通过进程环境或本地 `.env` 同时设置 `BRAND_ID` 和 `PRODUCT_NAME` 可预览入口，按需设置 `PRODUCT_DOWNLOAD_PAGE_URL`。本地预览站没有部署图标时会显示通用图标。预览直接构建 `src/export/`，修改组件、样式或模板后浏览器自动刷新，无需启动或部署 Tunnel。默认读取忽略目录 `.local/share-preview/current.snapshot.json` 中的 Snapshot V1；文件不存在时使用内置样例，`?case=example` 可强制查看内置样例。也可设置 `CONVERSATION_PREVIEW_SNAPSHOT=/absolute/path/snapshot.json` 显式加载本地 JSON，此时忽略 `case` 参数。修改当前快照文件会触发浏览器刷新；端口可通过 `PORT` 调整。预览仅监听 `127.0.0.1`，使用开发态资源路径和自动刷新连接；发布前仍需执行正式导出构建与资源一致性检查。

接入以后，一个智能体后端可以快速拥有：

- 面向用户的对话主界面。
- 面向研发的事件时间轴、计划面板和 debug 侧边栏。
- 面向运营的 usage 统计和 budget 配置入口。
- 面向业务的 HITL、表单、审批、业务视图和文件预览能力。

## 能做什么

### 智能体对话工作台

主界面围绕“选 Agent、发消息、看执行、接管运行”组织。顶部按钮提供新对话、用量统计、debug 面板和运行状态入口；左侧用于 Agent 与对话导航；中间展示时间轴；底部 Composer 提供发送、附件、运行参数、[会话模型选择](docs/23-对话输入-运行参数模型与访问级别.md#模型与思考强度的会话隔离)、访问级别、steer 和 interrupt 等操作。

BOT 是独立的 Native mode。Agent 管理支持创建与编辑 BOT；工作、对话、项目三区并存，机器人显示偏好仅存 localStorage（agent:show-bots）。BOT 本身可作为工作项置顶，其聊天不进入普通对话、项目或 Chat 置顶列表。点击机器人只使用 Platform 的 primaryChat 指针；首次消息不传 chatId，由 /api/send 原子创建主聊天，文件上传可保留暂存 ChatID。客户端不为 BOT 设置 primary:true，也不把已有分身提升为主聊天。

BOT 聊天沿用普通对话布局，不增加主聊天／分身标识、返回主聊天按钮或分身历史入口。BOT 所有聊天隐藏规划和终端入口，主聊天另隐藏模型及编辑开关；其余 mode 仍使用后端 interactionConfig。空闲的 BOT 主聊天可确认「重置上下文」。后续模型从重置位置开始读取历史，Chat ID、主指针和可见记录保持不变。运行中或等待确认时禁用重置。

Platform 与 Desktop 的 BOT 主 lane 输入走 `/api/send`，由 Platform 排队或交给分身。其他 mode 与 Gateway 继续使用 query/steer。空闲时客户端发 `/api/query`，运行中进入本地待发送区并经 `/api/steer` 提交，等待项期间禁用普通发送。query 遇到忙碌会话返回冲突，steer 插入指定 Run 并沿用客户端 steerId。入口判定见 `features/composer/lib/messageEntry.ts`。BTW、等待项作答、空白继续、规划批准与语音协议本轮不改。BOT 的语音/WebApp 支持、进行中筛选与跨 Run 最终结果关联仍待讨论，不标记为已交付。

![智能体对话工作台](docs/images/screenshots/main-workspace.png)

### 运行过程可观测

运行中的每个事件都会进入时间轴：消息内容、推理、规划、工具调用、来源、产物、等待用户输入和错误状态都能按顺序展示。结构化计划会进入计划面板，展示任务状态、进度、耗时和任务关联的运行内容。

工具卡片支持 live-only `tool.output`：Native Host Bash 可在命令结束前通过只读终端展示 stdout / stderr（包括完整扫码二维码），终端会解释换行、回车、退格和 ANSI 控制并随全部已保留内容增高；最终仍由 `tool.result` 销毁过程终端、替换并收口。旧后端或没有过程输出的工具保持原有展示。

![运行时间轴](docs/images/screenshots/timeline-events.png)

![计划面板](docs/images/screenshots/plan-panel.png)

### Usage 与预算管理

前端支持 `usage.snapshot`，可以展示当前调用、最新 run、对话累计和上下文压缩相关用量，包括输入 / 输出 / 推理 token、总 token、缓存命中、LLM 调用数、工具调用数、上下文窗口、首字延迟、输出速度和预计费用。Agent 管理台支持维护 `budget` JSON，把 token、步骤、工具调用等预算约束交给后端执行。

![Usage 与预算管理](docs/images/screenshots/usage-stats.png)

### Debug 联调侧边栏

右侧 debug 侧边栏可以按 run、request、content、reasoning、planning、plan、task、tool、awaiting、artifact、source、memory 等类型筛选事件，并查看原始事件、前端归并状态和可读 transcript。它是协议联调、现场排障和演示解释时最有用的面板之一。

![Debug 联调侧边栏](docs/images/screenshots/debug-sidebar.png)

### 人在回路交互

支持 question、approval、form、plan 四类 HITL 场景。智能体运行到关键节点时，可以向用户提问、请求审批、展示表单或发起计划确认；用户提交后，结果会回到运行流并在时间轴中回显。历史加载时以 Platform 返回的顶层 awaiting 为唯一可提交状态，孤立旧 ask 不会锁住输入框。

![人在回路交互](docs/images/screenshots/hitl-awaiting.png)

### 业务视图容器

VIEW 连接器使用 Chat 快照和隔离 iframe 展示 HTML，QLC 提供 JSON 兜底。HITL 表单由宿主收集和提交。Frontend Tool 保留独立容器。Artifact 面板提供常见文件预览，Desktop 使用[本地只读 Office 预览](docs/33-运行时间线-Artifact发布与资源预览.md#office-本地预览)，Standalone 可按配置使用在线预览。接入细节见 [VIEW 连接器](docs/46-交互容器-VIEW连接器.md)。

Markdown 内的 Chat 资源使用 `@chat/...`，Workspace 文件使用 `@workspace/...` 或由 Platform 校验的主机绝对路径。资源读取、预览和下载规则见 [Artifact 与资源预览](docs/33-运行时间线-Artifact发布与资源预览.md)。

### 侧边栏与管理入口

左侧侧边栏聚合 Agent、Team、对话、pending awaiting、active run 和未读状态。管理页提供 Agent 定义查看、创建、编辑、排序和诊断；Registry 页面管理 provider、model 与非 MCP tools，MCP/CLI/VIEW 连接器安装包、附带技能和组件工具由独立 `/connectors` 页面管理，支持 ZIP 或 MCP 地址导入和外部包删除；删除前确认并检查 Agent 占用，内置包保持只读。

Composer 从 `/api/agent.connectors` 复用关联 ID，`/api/connectors` 提供候选及状态，`/api/agents/connectors` 仅用于单项切换，隐藏平台预置。tools、skills、connectors 都是 ID 数组，toolBindings 留在管理详情，技能展示元数据从技能目录读取。智能体管理 `/agents` 显示只读预置连接器，包配置仍在 `/connectors` 查看；默认挂载不可通过开关修改。

Composer 连接器目录、挂载状态和开关写入统一经请求路由：Platform 复用主 WS，Desktop 复用 Frame Port/Broker，Gateway 当前保持 HTTP。Agent 沿用详情缓存与请求合并，目录不缓存；WS 失败不回退 HTTP 或自动重放写入。

![侧边栏与管理入口](docs/images/screenshots/sidebar-management.png)

## 能带来什么好处

- **更快搭平台**：不用从零做智能体前端，对话、时间轴、计划、HITL、业务视图、用量统计和部署方式都已就绪。
- **更容易联调**：事件流、debug 侧边栏和历史回放让协议问题、工具问题、状态问题更容易定位。
- **更适合交付**：用户看到的不只是聊天框，而是一个能看计划、批操作、填表单、预览产物、接管运行的工作台。
- **更方便控成本**：usage 让消耗可见，budget 让限制进入 Agent 定义，便于团队治理和运营复盘。

## 工作方式

<img src="docs/images/agw-webclient-flow.svg" alt="AGENT Webclient 工作方式" width="100%" />

前端只消费后端协议和资源，不替后端决定智能体如何规划、如何调用工具、如何鉴权或如何存储数据。后端仍是事实源，Web Client 负责把事实源展示成可用的产品界面。

## 快速开始

### 前置要求

- Node.js 18+
- npm 9+
- GNU Make
- 可访问的 AGENT API 服务

### 1. 初始化配置

```bash
cp .env.example .env
```

本地开发至少需要设置：

```bash
BASE_URL=http://localhost:11949
```

- `PORT`：可选。本地开发端口，未设置时默认使用 `11948`；也可由 CLI args、环境变量或 Desktop 宿主注入。
- `BASE_URL`：Platform 或 Bot Gateway地址，前端会把 `/api/*` 和 `/ws` 代理到这里。
- `BACKEND_MODE`：默认 `platform`，保留 Bearer Token；官网 Bot 部署设置为 `gateway`，使用 Bot Gateway 的同源 Session Cookie，并在最终 401 后进入 SSO 登录流程。

### 通过本地 Platform 使用外部引擎

1. 在运行 Platform 的机器上，使用同一系统账号安装对应 CLI，确认能在终端对话。在 Desktop 的「设置 → 插件」导入与系统和架构匹配的引擎 ZIP 并启动。独立部署请由管理员在 Platform 主机上安装插件。WebClient 无需安装 CLI 或保管密钥。
2. 进入「创建项目 → 外部引擎」，选择可信目录，在「外部引擎」按[完整引擎 ID](docs/51-Worker管理-Agent管理台.md#外部引擎项目)选择。每个项目只绑定一个引擎 ID。
3. 在新对话发送「记住代号 X17，只回复收到」。若提示「需要登录」，按[会话配置与认证说明](docs/23-对话输入-运行参数模型与访问级别.md#acp-引擎会话)恢复后手动发送。重新打开同一对话并询问代号，检查回答是否为 X17。

停用插件前，等当前运行结束或手动停止。已创建的项目保留原绑定，不自动改用其他引擎。详见[并存与回滚验收](docs/92-质量验证-手工测试用例.md#外部引擎并存与回滚)。

### 通过本地 Platform 使用群聊

保持默认 `BACKEND_MODE=platform` 和本地 `BASE_URL`。WebClient 只向当前 Platform 请求 `/api/group-chats` 及其子路径。Platform 的个人 Device Link 连上支持群聊的 Gateway 后，`GET /api/group-chats/session` 返回群成员身份 `data.userId`，群聊和 BOT 在侧栏「工作」里同级显示。当前身份不可用时显示「群聊 · 未连接」，点击可查看提示。旧 Platform 未提供该接口时隐藏群聊操作。Link 切换和主 WebSocket 重连后重新读取身份。群聊账号与本地登录主体可以不同。

使用「工作」旁的「＋」新建机器人、建群或通过邀请码加入群聊。点击群名在主聊天页继续聊天。「工作」默认按最近活动混排，可拖动排序。置顶后条目移到侧栏顶部，取消置顶后回到「工作」。群名旁的成员菜单支持管理群成员、添加智能体。切回个人聊天或其他群时，本页保留每个群的草稿和已选成员。同一标签页刷新后，会按当前身份和最新目录尝试恢复原群或 BOT 主聊天，未发送的群草稿会清空。

在「工作」里右键或点「···」，机器人的「查看分身对话」只列出它自己的非主要聊天，点选后在主聊天页打开。连接 Platform 时，群的「查看内部对话」可只读查看你在本机提供给该群的智能体的已完成问答与工具名称。智能体移除或群内绑定更换后，旧记录不再显示。

输入 `@` 后可搜索群成员，支持多位真人和一位已加入本群的智能体。可按上下键、回车选择，按 Esc 收起，按退格或点击标签取消。真人提及按文字发送，暂不提供定向通知。只有明确选择智能体才附带结构化 `mention`，直接粘贴或发送普通文本不会触发智能体。部署在 Gateway 上的网页版继续使用原有网页登录和会话能力。

### 2. 安装依赖并启动

```bash
make install
make dev
```

打开 [http://localhost:11948](http://localhost:11948)。

开发模式下，Webpack Dev Server 会代理：

- 普通 `/api/*` 到 `BASE_URL`
- 实时语音 v1（`/api/voice/ws`）与普通 API 共用 Platform `BASE_URL`；`VOICE_ENABLED=true` 且 capabilities.enabled 才显示入口。默认关闭，已通过隔离与 Chrome 合成输入验证，真实供应商/真人/设备验收待完成。
- 语音听写 `/api/dictation/ws` 到 `BASE_URL`
- 嵌入式终端 `/api/terminal/ws` 到 `BASE_URL`
- `/ws` 到 `BASE_URL`
- `/auth/*` 到 `BASE_URL`，供 Gateway OIDC/SSO 使用

### 3. 测试和构建

```bash
make test
make build
```

### 独立聊天消息区

在 `agent-webclient` 根目录安装仓库锁定的 npm 依赖后，执行 `npm run build:ai-chat`。依赖已安装时也可直接执行 `node scripts/build-ai-chat.mjs`。输出为 `build/ai-chat/ai-chat.js` 和 `build/ai-chat/ai-chat.css`。将同次生成的两个文件放在同一 URL 目录，页面用 ES Module 导入 JS，组件会自行加载同目录 CSS。

构建检查 JS 和 CSS 原始体积，合计上限为 3,000,000 字节。需要交互式图表的宿主可在渲染消息前加载图库，让页面提供 `window.mermaid` 或 `window.echarts`。缺少相应图库时，图表围栏显示为可复制的源码。

宿主可在每个 `<ai-chat>` 上设置 `lang="zh-CN"` 或 `lang="en-US"`，以及 `theme="light"` 或 `theme="dark"`，默认中文和亮色。初始化时继续接受 `setSession({ theme })`，且该选项优先于当时的属性。会话开始后修改属性即可原地切换，历史、当前消息、`ChatFeed` 和订阅继续使用。语言只影响组件预设文案。

打开 [普通 HTML 接入示例](qa/ai-chat.html) 可查看入参和返回值，并验证同页两个不同设置的实例、实时切换、历史回放、两种实时接法和文件下载。通过静态 HTTP 服务访问示例，服务根目录设为本仓根目录。Agent Lab 用 `--cdk-chat-dir` 指定本次构建的 `build/ai-chat` 目录。

### 主站及分享模板

普通构建产物输出到 `dist/`，不构建分享渲染包。在 CI 或已忽略的 `.env` 设置逗号分隔的 `FORBIDDEN_BRAND_TERMS`。名单只供 Node 构建检查使用，缺失、为空，或者在分享源码、测试、预览、脚本、文件名及待打包文本中命中时，发布会失败。需要更新 Tunnel 渲染资源时单独执行 `npm run release:conversation-export`；该命令构建并校验 `dist/export/`，输出 `dist/conversation-export.zip`；不读取或修改 Hub 仓库。管理员上传后手动启用，历史资源集保留。

`assetSet` 是 HTML 与静态资源完整内容的 SHA-256。manifest 的 `build.commit` / `build.dirty` 仅记录构建开始时的来源，null 表示未知，来源变化不改变内容版本。

分享与应用预览复用纯展示组件。图片打开/下载/重试、技能头像、选中文本定位、复制和运行状态由宿主通过现有交互上下文注入；导出构建检查实际发出的全部模块（含异步依赖），禁止主应用状态、资源鉴权客户端和连接控制混入。固定 HTML bootstrap 必须是单文件，且只含文档准备逻辑；全部资源由同一次 manifest/hash/SRI 发布。

公开附件通过一个 MIME 分派入口展示 HTML、图片、音频、视频，其他文件提供下载。HTML 在无同源权限的网络 iframe 中运行，父页仅一次交付该 HTML 和显式 `mediaRefs` 指向的冻结媒体；不开放动态资源 RPC。资源使用规范 sourceRef 精确匹配，已删除旧 `/api/resource` 尾部猜测。省略资源逐项展示原因；本地 HTML 导出没有离线媒体包，缺失媒体显示降级提示。公式/图表异步加载、媒体和复制失败在局部展示，根边界只处理整体不可恢复错误。

## Desktop Program Bundle 发布

项目支持打包为 Desktop 托管的 Program Bundle：

```bash
make release
```

等价命令：

```bash
make release-program
```

默认按当前主机平台生成对应压缩包（如 `dist/release/agent-webclient-vX.Y.Z-darwin-arm64.tar.gz`）；显式传入 `PROGRAM_TARGET_MATRIX` 或 `PROGRAM_TARGETS` 时可按目标矩阵批量生成多平台归档（如 `darwin/arm64` 的 `.tar.gz`、`windows/amd64` 的 `.zip`）。

Program Bundle 包含 `manifest.json`、`.env.example`、`frontend/dist/` 和 Desktop 启停脚本。它不内置后端服务，HTTP 托管、静态资源服务和代理路由由 Desktop main process 负责。Desktop Program Bundle 中的 `PORT`、`DESKTOP_APP` 和普通 `/api` 的 `BASE_URL` 由 Desktop 在 host-managed start 阶段提供，不写入 bundle `.env`；Agent Platform `/ws` 只由 Desktop Main Broker 持有，guest 不具备该路由。

`DESKTOP_APP=true` 只支持 canonical Platform Frame Port。Frame Port 缺失、transportVersion 不兼容或旧 Program manifest 都显示稳定阻断页，不安装兼容 adapter，也不会临时回落 Standalone；contract hash、WebClient bundle 和 Desktop 内置资源必须原子发布与回滚。

## 配置说明

环境变量契约以 [`.env.example`](./.env.example) 为准。

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `PORT` | 否 | 本地开发端口；Program Bundle 运行时由 Desktop 宿主注入 |
| `BASE_URL` | 是 | Platform 或 Bot Gateway HTTP API 与主 `/ws` 基地址 |
| `DESKTOP_APP` | 否 | 是否以 Desktop 宿主托管模式运行（`true` 时由 Desktop 宿主注入，本地开发省略或设为 `false`） |
| `VOICE_ENABLED` | 否 | 部署语音入口开关，默认 false；仍须 Platform capabilities.enabled；只支持 Platform 模式 |
| `DICTATION_ENABLED` | 否 | 输入法语音听写开关，默认 false；需配合 Platform dictation capabilities 使用 |
| `BACKEND_MODE` | 否 | `platform`（默认）保留 Token 认证；`gateway` 使用 Bot Gateway 的 Session Cookie、CSRF 与 SSO 回跳 |
| `DEBUG_PANEL_ENABLED` | 否 | 是否显示调试面板入口 |
| `SETTINGS_MENU_ENABLED` | 否 | 是否显示设置入口 |
| `QUICK_ACTIONS_ENABLED` | 否 | 是否启用快捷操作，默认关闭 |
| `DEBUG_RUN_OBSERVATION_ENABLED` | 否 | 是否启用 Run 观察调试，默认关闭 |
| `DELTA_LOGS_ENABLED` | 否 | 是否记录增量事件日志，默认关闭 |
| `CHAT_WATERMARK_ENABLED` | 否 | 是否启用聊天区域用户信息水印，默认关闭 |
| `BRAND_ID` | 否 | 本地 HTML 导出的品牌标识，未配置或留空时输出空值 |
| `PRODUCT_NAME` | 否 | 侧栏和首页使用完整产品名。留空时侧栏保留两行 `AGENT` 和 `Webclient`，首页标题为 `AGENT Webclient` |
| `PRODUCT_DOWNLOAD_PAGE_URL` | 否 | 公开分享页本地预览可选的应用下载页链接（仅 `preview:conversation-export` 使用） |
| `CONVERSATION_EXPORT_ASSET_ORIGIN` | HTML 导出时是 | Tunnel 资源 origin；生产必须为 HTTPS，本地开发可使用 loopback HTTP，例如 `http://127.0.0.1:11961` |
| `FORBIDDEN_BRAND_TERMS` | 分享发布时是 | Node 侧分享模板发布校验使用的逗号分隔禁用品牌词表（仅用于忽略的 `.env` 或 CI） |

本地开发和 Program Bundle 构建复用同一组变量名。`.env` 是本地真实配置，不提交版本库。

## 上游服务要求

AGENT Webclient 需要一个可访问的上游智能体服务。常用入口包括：

- `GET /api/agents`：返回普通 Agent 列表，包含 mode: TEAM、对话统计与最近 chats。HTTP 与 WebSocket `/api/agents` 使用相同字段。
- `GET /api/chats`：可带 `agentKey`、`mode`；`mode` 只影响 Agent-owned chat，必须保留 Team-owned chat。
- `GET /api/chat`
- `POST /api/query`
- `GET /api/attach`
- `POST /api/submit`
- `POST /api/interrupt`
- `POST /api/send`（BOT 聊天文本受理，返回 mailbox 收据）
- `POST /api/steer`
- `GET /api/view`：builtin/connector 统一视图；HTTP/WS 共享契约，source 必填
- `GET /api/resource`
- `GET /ws`

前端统一按 `ApiResponse` 结构读取数据，并把错误包装为可展示的前端错误态。具体协议语义以后端 AGENT 服务为事实源。

## 项目结构

```text
public/                 HTML 模板等静态入口资源
docs/                   中文专题设计文档和截图资源，专题按模块编号
src/app/                应用壳层、路由、布局、状态与页面入口
src/chat-element/       可独立嵌入的 <ai-chat> Web Component 源码
src/export/             静态对话 HTML 的独立只读渲染运行时
src/features/           对话、时间线、工具、计划、worker 等功能模块
src/shared/data/        API 端点注册、请求客户端、鉴权和轻量缓存
src/shared/styles/      全局主题变量和样式入口
src/shared/ui/          通用基础 UI 组件
src/shared/utils/       通用工具函数
qa/                     组件/管理台/外观/移动端/分享页本地预览夹具
scripts/                Program Bundle、协议校验与构建辅助脚本
```

## 深入文档

项目细节拆分在 [docs/](./docs/) 下。文档按两位编号分段，建议按模块阅读：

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

## 常见问题

### 页面能打开，但接口请求失败

检查 `.env` 中的 `BASE_URL` 是否能被本地开发环境访问，并确认目标服务端口正确。

### WebSocket 无法连接

确认上游服务实际提供 `/ws`。本地开发检查 Webpack Dev Server 代理配置，Desktop 中检查 host-managed 服务状态与 Main Broker 日志。

### 实时输出变慢或一次性刷出

检查上游事件是否逐帧 flush，并确认本地开发代理或 Desktop 托管层没有积压响应。

### 本地启动端口冲突

修改 `.env` 中的 `PORT` 后重新执行：

```bash
make dev
```

## 边界说明

- 本仓库只提供 Web 客户端，不包含智能体后端。
- 前端不定义后端协议的最终语义，只消费和展示后端事件。
- 模型、工具、权限、记忆、任务调度和资源存储以后端服务为事实源。
- 脱离可访问的 AGENT API 服务，无法完成核心联调。
- 依赖方向固定为 `app/pages、app/layout → features/<domain> → shared`；页面不发数据请求，`shared` 不反向依赖应用层或领域层。
- `npm run check:boundaries` 同时检查目录边界、Transport/Event 纯度和 feature 循环；构建与测试都会先执行该检查。

直连 Platform/Desktop 时，BOT 聊天的消息（正文，或只带有效文件/选区引用）走 `/api/send`，待发气泡按身份本地保存，消费后按 requestId 转正式消息；刷新恢复待收取，启动清库后提示未送达，允许新 requestId 重发或本地删除。收件箱分待收取、已收件和只读垃圾箱，角标取待收取总数。收据 `status` 已为 failed 时直接标未送达，不挂接 runId。其他 mode 及网关模式下，运行中附件 steer 复用 `/api/upload` 与 `references`，支持纯图片、HTML/MD 等普通文件及混合附件；待发送队列、取消/拒绝恢复、实时与历史时间线均保留附件。同一主 Chat 首次 query 要求非空正文，后续 query 可只带有效文件或选区引用。Run 结束后，已有主 query 历史的纯引用排队项可转为后续 query；缺少历史确认时恢复输入区等待正文。空正文且无引用的 query 仅在已有主 query 历史、服务端 Chat 明确 `canContinue:true` 且无活动 Run 或待处理 awaiting 时允许。详见 [消息发送路由与运行控制](docs/22-对话输入-消息发送路由与运行控制.md)。

知识库中心 `/kbases` 由 `features/kbases` 管理，支持多 collection 建库、后台索引状态、集合与路径浏览，以及综合/全文/向量/图召回方式选择；可用性以 KBX 索引状态为准，图谱构建尚未接通，见 [知识库中心](docs/64-页面能力-知识库中心.md)。

TEAM 与普通 Agent 共用 agentKey 身份、目录、管理和运行控制。成员配置来自 teamConfig；不维护独立 Team 列表。
