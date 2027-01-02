# Desktop宿主桥接

## 内嵌页面异常

仅正式构建的 Desktop 顶层 WebView 在本机 `http://127.0.0.1:<端口>` 且检测到宿主桥时接入。页面初始化、从缓存恢复、重新可见、解除冻结或 Desktop 再次激活页面时，先关闭采集，再向 `window` 发送 `desktop:agent-webclient:error:ready`。宿主通过 `desktop:agent-webclient:error:collection` 通知采集状态，`detail` 只含 `buildId` 和 `files`，构建编号与当前脚本一致且清单合法时启用，`null` 表示停用。新通知清空本次操作记录，停用或离开时移除监听。登录变化由宿主处理。异常协议不接受页面指定账号，只有隔离的预加载脚本能随 IPC 转交宿主下发的随机会话标识。

React 错误边界、路由错误页、脚本错误和未处理的 Promise 拒绝分别使用 `render`、`route`、`error`、`unhandledrejection`。页面通过 `desktop:agent-webclient:error:report` 的 `detail` 传递 JSON 字符串，字段包括 `schemaVersion: 1`、`webclientBuildId`、`kind`、`errorType`、`frames` 和可选的 `breadcrumbs`。每个位置只含相对文件名、从 1 开始的行号和列号，最多保留 20 个。无法确认脚本归属的全局错误不转发。取消操作和同一异常对象的重复回调会被忽略。原消息、组件栈、路由和复制报告仅供本地诊断。

事件名和字段沿用 Desktop 的共享桥接协议。仅在授权期间记录最近 20 个操作，链接点击记为 `navigate`，发送或追加消息记为 `send-message`，运行开始记为 `request`，内容开始或快照更新记为 `render`。不传递输入、正文、链接、原始事件名或本地诊断历史。撤销授权或重新请求授权时清空，空记录省略该字段。

页面使用宿主下发的清单过滤文件名，宿主独立核验发送窗口、来源、授权和安装目录中的 `desktop-error-build.json`。WebClient 不直接请求异常接口。

## 主聊天顶栏的宿主导航浮层

Desktop 主侧栏收起时，宿主在主聊天顶栏左侧展示搜索、后退、前进与展开按钮。WebClient 的 Agent TopNav 消费独立只读布局桥，为宿主传来的占宽预留空间；普通聊天正文、Composer、Run transport 与 Router 不因该布局更新而重新挂载或导航。

首次文档加载从启动 URL 读取经过有界校验的布局信息；后续折叠变化由顶层 preload 的文档级订阅发送。WebClient 拒绝非法、超界或过期快照，桥撤销时清除预留空间。展示参数只在 Agent Chat 之间生成的 URL 中保留，不传播到 Overview、Copilot 或其他子 Surface；Standalone 不应用 Desktop 布局。快照只表达展示，不授予导航或业务操作权限。契约以 generated Desktop contract 为准，两端同批发布。

工作面板覆盖主聊天时，Desktop 可通过同一文档级布局快照要求紧凑或展开显示。标题与收起按钮由宿主管理，WebClient 保留原消息区、输入框和发送逻辑，恢复紧凑模式时关闭输入菜单。宿主的隔离 preload 仅在紧凑模式下为用户交互请求展开，发送的布局请求不含输入内容。悬浮状态不写入路由。

紧凑模式保留输入区内层的自然高度，供 Desktop 隔离 preload 测量。待发送队列按需增高，多条消息在队列内滚动。审批、问题、计划和表单替换输入框时可以使用悬浮框的可用高度，内容过长时在框内滚动。宿主仅接收当前文档和布局版本的有界高度，不接收输入或审批内容。操作提示在输入行内显示，悬停和键盘聚焦不触发展开。

## 当前状态
WebClient 通过 v6 桥接协议的只读全局对象 `__AGENT_WEBCLIENT_PLATFORM_FRAME_PORT__` 与 `__AGENT_WEBCLIENT_WORKPANEL_BRIDGE__` 接入 Main Broker 和 WorkPanel。Frame Port 传输版本固定为 2。截图、文件系统和右键菜单使用各自的桥接通道。WebClient 不订阅 `desktopContextChanged`，也不向 `/api/query` 的 `params` 自动注入宿主页面快照。

## 聊天区域用户水印

主聊天舞台在 Desktop 模式下通过 `desktop:agent-webclient:user-info` 请求当前用户的展示身份，Host 只返回当前 Desktop SSO 状态的 `sub` 与可选 `name`，不返回 token、邮箱或其他声明；SSO 状态变化时 Host 通过 `desktop:agent-webclient:user-info:changed` 推送。WebClient 校验消息来源与匹配 requestId，解析并缓存展示身份；Gateway 模式直接读取 Gateway 会话用户，不调用 Desktop 桥。

水印由启动级主开关 `CHAT_WATERMARK_ENABLED` 控制（仅 `true` 启用，默认关闭）；Desktop 通过 agent-webclient 启动参数 `--chat-watermark-enabled true|false` 映射到 `/runtime-config.js`，修改后需重启 agent-webclient 服务或 Desktop 生效。水印只挂载在可交互且已有会话（`chatId` 非空）的主聊天舞台（`surfaceMode` 为 `main` 或 `agent`，且不是 `readOnly` 预览）的背景层，不进入 Virtuoso 列表项，不随内容滚动；内容容器位于其上，因此不遮挡正文与卡片。水印为单行 `name + sub` 旋转平铺的固定颜色 SVG 背景，颜色不取可被皮肤配置的语义 token，并在强制颜色模式与打印媒体下保留。没有可用身份时不渲染水印，也不使用占位文案；新对话页不显示；水印仅作界面威慑与归属展示，不承担防泄漏或鉴权作用；预览、导出与分享等其它渲染入口不挂载该水印。

## 核心职责
- 严格判断 `DESKTOP_APP`：只接受布尔 `true` 或精确字符串 `"true"`。
- 向宿主发送 route、workspace、screenshot、file system 等请求或通知。
- 缺少 canonical Platform Frame Port 时阻断所有 guest 业务 Surface，避免 guest 直连 Platform。
- 将 Run 与 Push 交给共享 Platform transport；WebClient 不维护 WorkPanel workspace/tab state。
- 将 Desktop 截图结果转换为 Composer 可上传文件。
- 在宿主提供 `workpanel.space.pick-document` 能力时，优先使用无入参的 `pickSpaceDocuments()` 批量选择空间文件。只有旧宿主缺少此方法时才使用 `pickSpaceDocument()` 单选替换。取消或失败不会再次打开选择器。查看文件使用 `openSpaceDocument`，由 Desktop 校验节点和预览权限。详见[附件上传与引用](24-对话输入-附件上传与引用.md)。

## 核心流程
Provider 仅在 Desktop Frame Port 结构和 transport version 有效时渲染页面。surface/capability denial 作为相同 request id 的标准 Platform error 留在具体操作中。`DesktopFramePortDriver` 把 Session 的结构化 frame/state/close 交给共享 `PlatformFrameClient`，不依赖 `WsClient`、socket factory 或字符串消息；WorkPanel 保持独立 `getCapabilities()` 宿主查询和逐请求授权。Workspace File、Artifact 和 Reference 统一使用语义化 `openDocument`，成功结果只包含 WorkPanel item 身份与 `native-html | native-image` renderer，不接收 handle、绝对路径、revision 或内部 descriptor。

`openDocument` 使用 `workspace-file | artifact | reference` 来源联合。WebClient 对 descriptor 做结构和编码检查，宿主以真实 sender 的 owner Chat 与权威存储重新校验。只有稳定错误 `unsupported_native_type` 允许 WebClient 打开自己的 Document Surface；`capability_denied`、`target_unavailable`、`invalid_request` 等都停留在原错误。旧 bridge 方法只用于历史 bundle 兼容，Standalone 不进入 Desktop 分支。

DOC/DOCX、XLS/XLSX、PPT/PPTX 的本地预览通过可选 `workPanel.previewDocumentOffice` 和 `workpanel.document.preview-office` 能力交付。WebClient 仅提交桥版本与当前文档的语义来源。Desktop 核对 File、Artifact、Reference 或项目当前选中的 Workspace 文件与真实主 frame 的登记，返回绑定该文档的临时本机查看器地址。WebClient 仅接受宿主本地文件协议下独立 UUID 来源的 `/viewer` 地址，将页面挂入 `sandbox="allow-scripts allow-same-origin"`、`referrerPolicy="no-referrer"` 的跨源 iframe，不授予弹窗、表单或下载权限。切换、刷新或卸载时移除旧页面并忽略迟到结果。地址无效或缺少能力时使用文件卡片，禁止回退到在线分享。桥不传递文档字节、临时路径或宿主令牌。

Resource Viewer 内的 Office/未知文档本地操作走独立的 Service WebView 消息：请求包含 `requestId`、`reveal | open-default`、`chatId`、profile 和受限相对路径，不携带本地绝对路径。Desktop Main Chat Surface 以当前 owner Chat 校验请求，WorkPanel Surface 还要求请求与当前可信 Artifact/Reference descriptor 完全一致，再通过类型化 preload/IPC 调用 Main；响应只返回 `ok`、稳定错误码和安全提示。该能力不修改 Agent WebClient Bridge 版本，也不新增 Agent Platform HTTP 接口。

PPT/PPTX、DOC/DOCX、XLS/XLSX、PDF 的本机直接打开使用 canonical WorkPanel bridge 的可选 `getDocumentOpenOptions`、`openDocumentInLocalApp` 与 `workpanel.document.open-local-direct` capability。只对 `DESKTOP_APP` 且真实已登记的 File、Artifact、Reference 子 Surface 开放。source 复用统一文档来源，并由 Main 与当前可信 descriptor 严格匹配；候选应用只向页面暴露不透明 ID、安全名称、默认标识和可选图标，宿主重新验证应用与文件后启动。已授权本地文件直接打开原件，远端文档由 Main 在后台准备受控缓存；页面不发起下载、另存或上传，也不传命令、协议、凭据、任意 URL 或目标绝对路径，不因该 capability 获得其他 WorkPanel 文档打开权限。旧 `openDocumentCopy` 与原 capability 保留供历史客户端使用，但当前 UI 必须同时具备新的直接打开方法和 capability，不能回退到旧方法弹出保存对话框。初屏登记尚未完成时有限重试；能力查询失败显示不可执行的失败状态与重新检测入口，Surface 再次激活后刷新，不把临时失败记为永久无能力。重复探测按当前桥与来源合并，焦点恢复重新检测；在途请求与迟到响应必须与当前来源匹配。

Bridge 全局可见早于 Desktop surface 完成登记属于允许的启动窗口，由 Desktop 在 Frame Port open 层限时收敛；WebClient 不通过 `/api/agents` 预热或业务请求重试规避该窗口。逻辑 Session 生命周期与宿主物理 WebSocket generation 分离；`connecting/connected/reconnecting/closed` 由宿主权威投影，WebClient 不从 guest token 或本地 timer 推断。close 的稳定 reason/error 保留到 UI 与诊断，且不得触发 HTTP fallback。`surface_inactive` 只结束旧逻辑 Session；同一 Driver 自动替换一次（Session 连接后才重新可用），surface 重新激活、用户重试或新操作也可创建新 Session，并重新接受宿主授权。该恢复不重放已经发出的操作、不复活旧 Run observer，旧 generation 的事件与状态一律隔离。协议不兼容、身份失效、应用退出和 dispose 保持终止，不自动重试。

Frame Port 只承载 Platform `request/response/stream/push/error`。新 query 绝不发送预造 `runId`；关联 stream bootstrap identity 解析后释放 identity 前事件。Main Chat、Copilot Chat、Kanban Chat 至多一个 active；Page Visibility 驱动 inactive detach 和 active `lastSeq` attach。Desktop WorkPanel 为 Overview、Debug、BTW、Source、Planning、Artifact、Reference、File、Project、Skill 分别使用判别式 context 和 canonical 路由，不共享全可选 context。Desktop 只依据宿主持有的结构化 surface role 映射 Frame Port 身份，不从 route、查询参数或文件路径推断；File、File Diff、Source、Artifact、Reference、Planning、Skill 等 management surface 可发送各自所需的普通 request/response，但不获得 query、attach 或 BTW live Run lease。File descriptor 只保留 Workspace 相对路径：主机绝对路径先经 Platform `/api/file` 解析，不依赖 `currentWorker.workspaceDir` 做打开前判权；File Diff 的 `/workspace/...` 事件路径可在独立 Overview 中安全归一化为项目相对路径。Artifact/Reference 保留各自 module/context，但共用 Resource route。Skill descriptor 只携带非空 `key`，不继承 Chat、Agent、路径或凭据上下文。Bridge 只负责先打开面板，随后由面板请求 Platform。激活且归属于 Main Chat 的 Overview/Debug 可以发送普通 attach 帧，但 Desktop 只把它注册为 Main Chat 当前 visible Run 的本地只读 consumer，并在本地拦截 detach，不产生第二个上游 observer。本地 replay 游标过期时，Frame Port 保留 `seq_expired`、可重试标记和不含敏感数据的游标窗口诊断；WebClient 重新读取 `/api/chat` 后使用新快照游标订阅。激活的 Main Chat 与 BTW 子 Surface 可以发送各自授权的 `/api/btw` 和 BTW attach。激活的 BTW 子 Surface 可通过 `/api/btw/history` 读取所属 Chat 的分支历史，不能直接发送 `/api/query`。其他独立 Surface 只做 chat replay 或文件读取。

Main Chat 的 active 恢复只能在 URL 中 canonical `chatId` 与当前已投影状态的 `chatId` 相同时执行。Chat 路由切换期间两者不同，WebClient 不得使用旧状态 `forceReload` 恢复旧 Chat；应只保留新路由触发的正常 `/api/chat` 加载。

Desktop route bridge 是 Main Chat SPA 导航的权威命令，协议只保留 `READY + APPLIED`。`BaseShell` 中不会随 Chat 子路由卸载的 Router subscriber 完成注册后，通过 page-to-preload 事件 `__desktopServiceWebviewRouteStatus` 发送 `desktopRouteReady(routerLocation)`；React StrictMode 重挂可重复发送，Desktop 幂等处理。Desktop 收到 READY 后才通过现有命令通道发送最新 `desktopRouteChanged(routeRevision, pathname, search, hash)`，Main Chat 命令必须携带正整数 revision，不接受无 revision 兼容导航。浏览器物理 `window.location` 可能已被宿主更新，而 React Router 仍持有旧 `agentKey/chatId/newChat`，因此物理 URL 只能用于宿主观测，不能用于 WebClient bridge 去重。WebClient 仅以 `useLocation()` 判断目标；不匹配时覆盖最新 pending 并调用 `navigate(target, { replace: true, flushSync: true })`，使目标 Router、历史骨架与页面 DOM 在一次同步提交内进入首帧。Router 已精确匹配时立即发送 APPLIED，否则在 location 提交后的 layout effect 中发送 `desktopRouteApplied(routeRevision, routerLocation)`；IPC 收到和 `navigate()` 返回都不代表完成。A→B→C 中 C 覆盖 B pending，B 的迟到 render 不能确认 C。DevTools 诊断固定为 `[desktop-route] router-ready/bridge-received/router-navigate/router-applied`，记录 revision、Router target 与 physical location。Desktop 缺失 READY 或 APPLIED 时可执行一次异常 reload，但 WebClient 不增加 received ACK、定时重发、HTTP、WebSocket、MessagePort 或 Snapshot 协议。

Desktop Main Chat 的普通 `←/→` 工作区快捷键由 WebClient 先做 DOM 语义判定，再以 `desktop:agent-webclient:workspace-arrow-key` 受限消息通知宿主；只在 Agent Chat Shell 安装，不适用于管理页、WorkPanel 或 Standalone。目标位于输入、可编辑内容、按钮、链接、菜单、可聚焦选项、代码/终端，或页面存在 active awaiting/HITL、模态层、非折叠文字选区、修饰键、repeat、IME composition、pointer/drag gesture 时必须放行。active awaiting 采用整页门禁，因为既有 HITL 方向键处理器挂在 window，不能只检查 event target。只有宿主确认消息来自 active、身份已提交且 generation 匹配的 Main Chat surface 后，才把左键解释为左侧栏切换、右键解释为当前 canonical Chat WorkPanel 切换；该快捷键链路不读取或缓存两侧栏业务状态；顶栏仅消费宿主的只读展示快照。

Main Chat 从已有 Chat 发起“新对话重问”时，WebClient 通过一次性 `desktop:agent-webclient:new-chat:prepare` 请求提交 `requestId + agentKey + sourceChatId + newChat`。只有匹配的 `desktop:agent-webclient:new-chat:prepared` 成功响应才允许重置和发送。响应表示 Desktop 已把外层 route 与 guest URL 切换到同一 `newChat`，并以无 `ownerChatId` 的 active Main Chat Surface 完成登记；它不表示 query 或 Chat 已创建。失败、超时、来源变化或重复事务不得降级为直接发送。

Desktop 原生 Market 的创建技能和连接器聊天入口复用普通新 Chat 路由，通过一次性 URL 参数传入本地化 `composerDraft`，并可选提供 `composerSkill`。未提供 `composerDraft` 是普通 New Chat，保留共享草稿与手动技能。明确提供 `composerDraft` 则替换空 Chat 槽位：连接器示例预填可编辑文本并清除旧手动技能，无示例的去对话入口以 `composerDraft=` 同时清空草稿与手动技能；历史 Chat 缓存和合法宿主强制技能保留。创建技能仍使用 `composerSkill=skill-creator`，管理创建或修改只预填需求文本并清除原手动技能，不绑定管理技能。

WebClient 仅在无 `chatId`、有有效 `newChat` 且预填参数唯一时消费；草稿不超过 2048 字符，仅空白文本无效，明确空字符串只在未提供技能时允许。显式提供 `composerSkill` 时必须是合法且非空的 Skill ID，并具备非空草稿，否则忽略整份预填。消费后立即从 URL 删除 `composerDraft` 和 `composerSkill`，同一新对话入口只消费一次，后续渲染不覆盖用户编辑。宿主不能借这些参数自动提交消息或绕过 Composer 确认，执行仍等待用户发送。

macOS 原生共享复用正式 Agent 新对话路由，以宿主批次 ID、Agent key 与一次性 new Chat 身份限定读取。WebClient 通过显式 Service WebView 消息取得文件描述和有界字节片段，仅构造本地 `File` 并追加为可编辑 Composer 的 staged 附件，不自动填指令、上传或提交。Desktop 主进程按真实主窗口、active Main Chat guest 与对应路由再次校验；批次不授予任意路径或其他 Surface 文件访问能力。导入和确认失败均保留原文件与草稿，用户可在原页面重试。所有文件上传成功并由用户确认发送后才确认批次、消费分享参数；路由变化或页面卸载取消旧导入，迟到结果不能附加到新对话。

Desktop 原生 History dialog 不加载 WebClient、不登记 guest surface，也不使用 WebClient 宿主消息。`/history` 只保留 Standalone 基础筛选和页面 Router 导航；Desktop 通过自身受限 Assistant bridge 读取和操作 Chat，因此 WebClient surface 不能借 History 入口取得外层导航权或 live Run lease。

Frame Port 是完全不兼容升级。缺失 port、错误 transport version 或旧 Program manifest 都必须稳定阻断，不安装旧 adapter、不回退 Standalone，也不重新提交 query。vendored contract hash、WebClient bundle 与 Desktop 内置资源必须同批生成、发布和回滚；Desktop 按钮与 WebClient 顶栏入口归属变更也必须原子交付，不能发布重复入口或无入口的混合版本。

物理断线只产生 `reconnecting`，不会 close 逻辑 Session 或终止已接受 stream；Desktop Broker 恢复后从 `lastSeq` 继续向同一订阅者投递。`surface_inactive` 只解除观察者，不 interrupt 后台 Run。协议不兼容、身份失效、应用退出或显式 dispose 才永久关闭，所有未完成操作统一收到 `DESKTOP_FRAME_PORT_CLOSED`。Desktop Driver 不实现 WebSocket readyState、close code/reason、JSON 二次编码、heartbeat timeout 或重连循环。

Desktop active 信号可能早于当前 Chat 的 React 状态提交。恢复钩子应保留当前 Router 目标的单次恢复意图，等待该 Chat 的加载、应用与滚动恢复事务结束，并让 inactive 观察者的完成通知落定后检查本地订阅。目标 Chat/Run 已有有效 query 或 attach 时直接保留；否则强制读取 `/api/chat` 并从服务端 `activeRun.lastSeq` 新建观察。不得把恢复合并进仍在进行的加载，否则 inactive 期间提前结束的 attach 不会重建。再次 inactive、目标路由变化、卸载或加载失败时取消该意图；不恢复旧 Chat，不轮询，不重发 query。

## 边界与非目标

- 所有宿主业务接口与协议的名称、消息类型、字段和命名空间必须品牌无关；品牌只参与应用展示、宿主身份和存储隔离。原生共享必须保持来源无关，使微信、飞书、企业微信、QQ 的后续适配共用相同文件交付与 Composer 草稿协议。
- APPLIED 仅表示 Router 提交，不代表历史数据 ready。页面拒绝更旧 revision 或同 revision 的冲突目标；会话阶段日志以对应目标的 route revision 与 transaction seq 关联。surface 激活恢复只消费 Router 提供的目标，不使用物理 URL 推断应恢复哪个 Chat。准备超时由 WebClient 展示错误，不触发 Desktop 再次 reload。
- Standalone 浏览器独立运行；Desktop 标记一旦启用就不得降级为 Standalone。
- Standalone 根路由与 Desktop WorkPanel 都只使用正式 `desktop.workpanel.*` 语义，不维护平行 sidebar Action 映射。
- Standalone 根路由分别注册七个精确 `desktop.workpanel.*` 与 `desktop.display` request type，直接消费纯 payload，并校验帧顶层可信 `source.chatId/runId/owner`；Desktop 模式不注册该 provider，因为 Platform 的 `desktop.*` 反向请求由 Desktop Main Broker 处理。
- Agent WebClient guest 不读取、缓存或接收 access token；Desktop host 对 manifest 声明过鉴权的显式 HTTP `/api` 请求在 Main 内注入并在一次 401 后刷新。
- Agents、Agent、Chats、Archives 等 capability 标记为 Platform WS 的数据请求复用 Frame Port；Memory（`/api/memory/*`）、Automations、Admin/Registries、Project（Git 快照/分支除外）、上传下载和资源 Blob 保持普通 HTTP。Copilot 嵌入场景仍兼容读取 `wsSource=desktop-copilot` 查询参数。
- Program manifest 只声明显式代理路由 `/api/dictation/ws`、`/api/voice/ws`、`/api/terminal/ws` 与 `/api`；主 Platform request/response/stream/push 统一走 Main Broker Frame Port，guest 不声明 `/auth`、主 `/ws` 或 query/attach SSE。
- Desktop 负责把 WebView 容器铺满主内容区，WebClient 的独立管理路由负责用页面布局填满 guest viewport；宿主不得注入 CSS 修补 guest 页面高度。
- Desktop 的 Main Chat WorkPanel 按钮、presentation visibility 和 hide/show 语义属于宿主；WebClient 不维护 workspace/tab/visible 状态，也不借 Copilot Dock 代替该入口。Agent Chat 顶栏保留由 Debug 功能开关控制的调试按钮，通过既有 openTarget/WorkPanel bridge 打开当前 Chat 的 Debug item；它不承担整个 WorkPanel 的显隐控制。Settings Menu 与 Quick Actions 在 Desktop 模式下始终隐藏。
- Program Bundle 的静态托管由 Desktop main process 负责，不在前端启动服务。
- File、Artifact 与 Reference 的 Workspace、ChatScope、canonical path、symlink 和越界访问权限以 Platform 为唯一权威；WebClient 与 Desktop 仅做 descriptor/URL 结构校验，不复制权限规则。
- `identity-center` 是 Desktop 侧的 token 签发基础，不作为 webclient 与 Desktop 的 postMessage 协议名称。

## Desktop 原生右键语义 v1

WebClient 使用 `WeakMap<Element, Descriptor>` 登记消息、代码、Web 链接、Workspace 文件和 Chat 资源目标，不向 DOM 属性写入正文、代码、路径、Token 或鉴权 URL。Desktop 通过既有 service action channel 下发 `contextMenu.resolve`；页面以 `document.elementFromPoint(x, y)` 从最近元素向上解析，因此代码、链接和附件会优先于所属消息。响应只包含 v1、requestId、短 targetId、目标类型、安全展示元数据和固定 capability。

`contextMenu.execute` 会按坐标重新解析并同时核对 targetId、目标类型和 capability，再调用左键共用的复制、Web Preview、Workspace Preview 或资源下载处理器。虚拟列表回收、流式更新或 DOM 位移使目标变化时无操作。该桥只通过 `electronAPI.onFromMain` 安装动作监听，不安装 DOM `contextmenu` 监听，也不调用 `preventDefault()`；普通浏览器继续使用浏览器原生菜单。

WorkPanel 外层 Artifact/Reference tab 的下载不依赖坐标解析。Desktop 只可发送共享契约声明的 v1 `workPanel.resource.downloadCurrent`；统一 Resource Viewer 在挂载期间注册唯一的当前目标处理器，并调用 Content Viewer 既有鉴权下载执行器。动作不包含资源身份，未挂载 Resource Viewer、版本错误或处理器已卸载时无操作，Desktop 不解析 `/resource-viewer` route 来复制 Platform 权限逻辑。

WorkPanel 评审批注复用同一 service action channel，但使用独立版本化 preview-review action 与 page event。Resource Viewer 在当前可访问的图片或 HTML 目标上声明 capability；批注权威状态始终在 Desktop renderer。图片接收编辑模式和编号矩形的无状态同步，并按请求导出有尺寸/字节上限的临时 PNG。HTML 继续使用不带 `allow-same-origin` 的 sandbox `srcDoc`，由 Viewer 在 CSP 之前插入窄批注脚本；父页面只接受当前 iframe `contentWindow` 且匹配运行期 token 的消息，iframe 只接收父窗口同步的启用状态和有界批注列表。该桥不提供任意 JavaScript/CDP 执行，不回传资源 URL、凭据或表单输入值。


文本类 WorkPanel tab（Markdown、文本与代码）默认只读：正文以只读方式展示，文档工具栏（含刷新/更多）、选区批注、保存和交接入口全部隐藏。Resource Viewer 通过 `document-state` 的 `textEditable` 声明当前 tab 可进入文本编辑；Desktop 在 tab 右键菜单声明“进入/退出编辑模式”，并通过版本化 `workPanel.document.editMode`（`enabled`）发送 per-tab 开关。HTML 元素批注与图片区域批注仍使用带 `kind` 的既有路径，不能与文本开关互相推断。退出编辑模式时若存在未保存修改或批注，宿主确认后丢弃；刷新、重载或重新挂载后由宿主重新断言当前模式。

Main Chat Composer 只消费 owner Chat 匹配的 `workPanel.composer.insertDraft`。草稿为空时填入，非空时追加分隔符；可选 PNG 先转为本地 `staged` 附件，不在动作处理时上传，也不自动发送。WebClient 通过共享 preview-review page event 返回一次 ack，Desktop 只有收到成功 ack 才清理运行期 ReviewSession。vendored contract hash、Desktop mirror 与 Program Bundle 必须原子发布，缺少新能力时保持只读。

划词动作使用 bridge v6 的 `selectionToolbar.execute`。Desktop 只提供 request/selection/target ID、动作枚举与首尾坐标；WebClient 按坐标、DOM Selection 和语义 target 三重核对后创建最多 50,000 字符的 `type=selection` reference，正文使用顶层 `text`，可选用户批注使用顶层 `annotation`；正文保持引用材料语义，批注属于用户指令。操作只返回请求标识与成功或失败状态，失败时附带稳定错误码。选区内容、凭据和 URL 留在 WebClient。macOS 与 Windows 均提供添加引用与侧边提问，浏览器使用本地工具栏，不注册 Desktop 宿主动作。

划词按消息或代码的正文归属解析：内联网页、Workspace 文件和 Chat 资源链接的可见文字属于所在消息或代码，支持只选链接的一部分及跨链接选择正文。Desktop 的语义探测以 `purpose: selection` 请求正文所属目标，动作执行和 Standalone 选区读取使用同一归属规则；普通右键仍优先使用链接本身的预览、路径和下载能力。此规则只跳过内联链接，不跨越消息、嵌套代码或独立资源卡片边界，也不将没有正文所属目标的独立链接提升为可操作选区。

## 相关文件
- `../src/shared/data/desktop/desktopHostBridge.ts`
- `../src/shared/data/auth/appAuth.ts`
- `../src/shared/data/desktop/desktopScreenshot.ts`
- `../src/shared/data/desktop/desktopFileSystem.ts`
- `../src/shared/hooks/useDesktopRouteChange.ts`
- `../src/shared/data/desktop/desktopContextMenu.ts`
- `../src/shared/data/desktop/desktopUserInfo.ts`
- `../src/shared/hooks/useCurrentChatUser.ts`
- `../src/features/timeline/components/ConversationWatermark.tsx`
- `../src/features/transport/components/RealtimeTransportProvider.tsx`
- `../src/features/transport/contracts/realtimeTransport.ts`
- `../src/shared/contracts/generated/agentWebclientBridge.ts`
- `../src/features/transport/lib/desktopBridge.ts`
- `../src/features/transport/lib/desktopFramePortDriver.ts`
- `../src/features/transport/lib/desktopPlatformFrameClientRegistry.ts`
- `../src/features/transport/lib/platformFrameClient.ts`
- `../src/features/transport/lib/desktopWorkPanelTransport.ts`

## 外观快照 "1.1"

固定只读 `__AGENT_WEBCLIENT_APPEARANCE__` 提供 getSnapshot/subscribe，复用 canonical mirror 的受控解析器；版本与 routeRevision、WorkPanel v6、Frame Port v2 分离。`DESKTOP_APP=true` 只决定背景归属，仍需有效 `background.mode=host` 才启用透明；失效或旧宿主保留明暗实色回退。不分发壁纸、不操作业务导航或 transport。宿主先确认 guest 消费桥，再停止旧 URL 主题更新；最新快照优先于 URL。契约、竞态和双方发布检查见[皮肤与背景协作](82-界面基础-皮肤与背景协作.md)。

## 连接器内嵌授权

Platform 从 `connector.json.authBrowser` 固定会话展示策略，start/status 的 `authBrowser` 为唯一运行时事实源；省略保持 system。WebClient 不读取 CLI 配置。只有当前观察器发起或显式继续的授权会话展示弹窗，列表后台检查不自动弹窗。

Standalone 使用 sandbox 模态 iframe；Desktop 使用独立 v1 Connector Auth Browser bridge，通过 connectorId/sessionId 请求宿主重新校验会话并打开隔离 WebView。缺失 bridge 或嵌入失败不降级外部浏览器。授权成功只依据 Platform 状态。用户关闭弹窗通过带 sessionId 的取消接口取消当前会话；页面卸载只关闭展示与观察，不注销凭据。

## Kanban ChatPreview 接入要求

WebClient 提供 `/chat-preview/:chatId`（只读实时）及 `/chat-preview/:chatId?live=false`（只读历史快照），适合 Kanban issue detail 左侧 guest。右侧属性、人员、工作流、审核、运行记录和动态继续由 Desktop 持有。Desktop 以运行记录关联的 chatId 切换预览；in_progress 打开时选择当前 Run 关联 Chat。URL 是 Chat 级入口，不承诺单 Run 过滤。

本次 WebClient 实现未修改 Desktop 仓库，也未新增 canonical wire 字段。Desktop 发布前必须完成以下登记与授权检查，不能仅加载新 URL 就视为集成完成：

1. 将新 pathname 识别并登记为 Kanban 的只读 Chat 观察 Surface，绑定可信 ownerChatId、owner 和宿主既有 surface/generation 身份；身份不得由 guest URL 中的 agentKey 或 role 自授。
2. 通过现有 Frame Port v2 Session/Main Broker 提供目标 Chat 的 `/api/chat` 读取、匹配 active Run 的 `/api/attach`、当前 observer 的 detach，以及授权范围内的 Chat push。快照模式不申请 live observer。宿主应拒绝该 Surface 的 query、BTW、submit、steer、interrupt、access-level 和终端写入/关闭等运行修改能力。
3. 切换 Chat 时先使旧观察身份失效，再完成新身份登记与既有 `desktop:service-webview:route` 的 revision/READY/APPLIED 同步。APPLIED 仅表示 Router 提交，不代表 Chat 已 ready；不得在旧 ownerChatId 下放行新 Chat attach。
4. hidden、退出 issue 和关闭 guest 继续经 `desktop:service-webview:surface-lifecycle` 下发 `desktopSurfaceActiveChanged`。释放 observer，不中断后台 Run；重新激活实时页后 WebClient 先 replay 再决定 attach。
5. 页面只通过现有 WorkPanel/openDocument 路径请求资源预览，宿主按当前 Surface 和目标资源逐请求授权；无权打开时不得扩大权限。Frame Port/WorkPanel 缺失或不兼容继续稳定阻断，不回退 guest 直连。

具体 Desktop 路由枚举和 Broker allowlist 的修改位置应在 Desktop 仓库核对，不能由 WebClient 推断为已经存在。若现有宿主登记模型必须扩展共享契约，应从 canonical 来源生成 mirror/hash，再同批发布双方与 Program Bundle，不手改本仓库 generated contract 绕过检查。

Chat Preview 仅提供会话内容与必要的加载、错误重试、等待确认提示，不渲染 Chat 标题或只读历史状态栏。嵌入 Kanban 时，“问题详情 / 历史记录”导航栏由 Desktop 原生 UI 持有，切换离开预览仍按既有生命周期释放观察者。

划词引用弹层支持为每条原文编辑可选批注；输入过程只改本地草稿，Enter 或确认按钮才把批注写回引用，点层外或 Escape 丢弃未确认内容；清空并确认后省略 `annotation`。主聊天、旁聊及独立旁聊共用编辑组件，发送后的时间线与待发送 steer 队列只读展示原文和批注。发送失败保留草稿。仅使用顶层 `text`，不读取 `meta.text`；服务端引用无需 name/sourceKind 即可回放。ID 保持原始值，由 Platform 在模型提示词中映射短编号。首次 query 仍需输入消息文字，已有主 query 历史的后续 query 与 steer 均可只提交有效划词引用。

划词编号使用独立正整数 `annotationIndex`，与 Reference ID 分离，进入请求及历史记录。页面蓝色序号气泡和模型称呼 `Annotation N` 均采用该值，不按文件/图片引用排序；编辑或清空批注不改变编号。编号在划词加入目标对话草稿时分配，主聊天按 chatId、旁聊按 session 隔离，新对话从 1 开始；切回已有草稿保留编号，删除后剩余草稿立即重排为连续编号（已恢复的历史引用保持原编号，新草稿接在其后），新建空白对话重置。捕获选区、历史读取与跨窗口解析不推进计数。DOM Range 仅在内存保留；添加引用后在原文附近打开无语音入口的可选批注栏，Enter 或确认按钮写回并收起、同时把焦点交还 Composer 输入框，Shift+Enter 换行，点击序号再次编辑。原文 DOM 消失或改变时隐藏锚点，引用仍可在片段汇总弹层编辑；点击汇总里的某条引用会回到原文：能重建锚点时高亮该批注并打开编辑栏，行被折叠面板藏住时先由时间线展开面板滚到该行再重画标记，都不可达时退回滚动到引用来源。

## Agent 不可用时的配置入口

Composer 的配置入口按运行环境分流：Standalone 保留 `/agents/:agentKey` 链接；Desktop 使用受限 Service WebView 请求，请宿主打开当前 Main Chat 的 Agent 管理页，不先改变 guest Router 或物理 URL。宿主仅接受 active Main Chat 且与宿主路由 Agent 一致的请求，目标路径由宿主构造，不由 guest 提供 URL。该交接不依赖 Agent 当前是否可执行，也不修改历史 Chat 的读取与 owner。

WebClient 等待匹配 requestId 的宿主响应；桥接缺失、拒绝、发送失败或超时均在入口显示可重试错误，不回退到 guest 跳转。此能力在 macOS 与 Windows 上使用同一 Service WebView 通道，WebClient 和 Desktop 必须配套更新；旧宿主会显示超时错误。

## 侧栏 awaiting 数字快捷键

Desktop 侧栏保留 Chat 行焦点和上下方向键导航，只向当前已提交身份的 Main Chat 定向投递普通数字键。WebClient 同时核对 Router、已加载 Chat 与当前渲染的 active awaiting；切换中、提交中、已解决、模态层或 guest 已取得焦点时拒绝转发，不排队或重试。有效数字复用 awaiting 原有键盘处理与提交规则，Desktop 不解析选项、不直接提交答案。延迟选项自动聚焦只在 guest 仍拥有焦点时执行，不能从侧栏抢回焦点；macOS 与 Windows 共用此语义，双方与 Program Bundle 配套发布。

## HTML 代码块临时预览

v6 宿主通过 `workpanel.document.open-draft-html` 显式声明支持临时 HTML 草稿。Markdown 的实际 owner Chat 与 Agent 从渲染上下文传入，不用当前前台 Chat 兜底；代码块的 UTF-8 正文、SHA-256 与确定性建议名通过 openDocument 提交，Main 再次校验。Desktop 原生 WorkPanel 负责隔离显示与 DOM 批注，不创建 Platform 资源、文件地址或保存入口。

同正文重复打开复用标签，正文变化打开新标签。来源 WebClient 顶层文档刷新或销毁后，Desktop 撤销相应预览、批注与 pending claim，不恢复、不跨代接管。批注交接只追加所属 Composer 的草稿，不自动发送，要求智能体在回复中给出修订代码块，用户再次点击预览。

Standalone、缺少 canonical Chat/Agent 和旧宿主未声明能力时沿用 blob 侧栏预览；明确不支持原生类型也可回落。正文超 4 MiB、授权、摘要与其他宿主失败停止并提示，不回落绕过校验。请求进行中禁重复提交，组件卸载或来源上下文变化后的结果不改新页面。

## 产物文件拖出

Main Chat 的正式产物卡片、正文已发布产物链接／图片、WorkPanel 概览产物列表和文件预览消费独立 v1 Artifact Drag bridge，hover 或按下时以 Chat、Run、真实 Artifact ID 或规范产物路径准备临时副本，真实 dragstart 时仅交付不透明租约。页面不接收或提交本地路径，不在拖动手势中等待下载。准备中与失败由卡片提示，尚未准备好时需稍后再次拖动；普通浏览器及旧宿主保持现有预览和下载。

Desktop 根据真实顶层 sender、当前 Main Chat／Overview／Artifact 注册代次与 owner Chat 校验请求，Artifact 页面还须匹配所绑定文件；从 Platform 权威清单解析唯一正式发布身份、文件名及 Run，使用现有 artifacts/read 取得并校验文件，系统拖拽仅交付临时副本。Chat 切换、归档、删除或连接轮换使旧租约失效。macOS Finder 与 Windows 资源管理器共用身份契约，原生适配由 Desktop 分平台处理。本能力与生成契约镜像须随 Desktop 与 WebClient 同批发布，不涉及 Platform API 变更。

## 文件保存

Desktop 保存使用独立、版本化、只读暴露的 File Save bridge。文件名只是建议；系统对话框决定目标路径，路径只保留在 Main。所有保存框排队，取消不写文件、不提示成功。页面按有界块传输，每块写入确认后继续，最终提交完成才返回 saved；附件尽量从鉴权 HTTP 响应流读取，不先汇总为 Blob。生成 HTML 等内容仍由原导出生成器负责其内存预算。

任务绑定真实 sender、顶层文档和 Registry generation，不能跨页面复用。卸载、导航、取消和传输空闲过期清理未提交临时文件。提交开始后的取消以最终提交结果为准，不把已保存报告为取消；通信异常无法确认结果时提示用户检查文件，不能自动重试。用户可长时间停留在保存框，不将等待对话框的时间当作写盘失败。

Standalone 继续浏览器下载，仅报告 started。Desktop 缺少保存能力必须提示升级，不因大小或版本静默降级浏览器下载。契约 mirror、vendored hash、Desktop 与 WebClient Program Bundle 必须同批发布。
