# 流式传输 SSE 与 WebSocket

## 当前状态

WebClient 业务层只依赖 `RealtimeTransport`，门面固定提供 `runs`、`push`、`inbound`、`terminal` 四项窄能力。Standalone adapter 与数据请求 transport 复用唯一 `wsClientSingleton`；agents、agent、chats、chat、archive 等普通 Data API 按 endpoint 的 `wsBackends` 能力表选择主 WebSocket 或 HTTP。Platform 与 Gateway 已暴露的 WS route 严格走 request/response frame，连接失败、断开和超时都不回退 HTTP。

主 Run query、BTW、attach 和控制由 `RunTransport` 统一承接。 Standalone 的 BTW 启动在发送前明确选择平台公开 `POST /api/query` SSE 入口（body 固定 `lane:"btw"`），并适配到同一 RunExecution 身份、完成与取消观察逻辑；它不是 WS 失败后的重试，不新增物理 WebSocket。BTW 的后续 attach、detach 与 interrupt 继续使用既有 WS。Desktop 的 BTW 始终走宿主 Frame Port 与专用 BTW lane，不走浏览器 HTTP。语音 Query 由 Platform 发起；浏览器仅通过独立媒体 WS 采集/播放，真实 Run 通过同一 RunTransport attach 观察。Admin/Registries、Automation、Project、上传下载、resource Blob 与语音 HTTP 使用各自的专用 HTTP 路径。

全局 Run 终态 Push 可先于已受理 attach 的回放到达；它更新运行事实，但不能截断仍在接收的 attach。该观察者由自己的 stream completion 释放，避免快 Run 的正文在时间线丢失，不新增结果查询或补发 Query。

Desktop 的“详细解释”在 macOS 和 Windows 上都使用独立的 `selection-explain` WebSocket lane，普通 WorkPanel BTW 保持原 lane。主 Chat 发起首次解释前就声明 `transportPurpose=selection-explain`，解释窗口的 attach、续问、interrupt 和执行对象内建 detach 沿用相同 purpose；不能先在普通 BTW lane 启动，再跨 lane 接管。Desktop adapter 只在 Frame Port payload 中附带 `_desktopTransportPurpose`；宿主根据可信 Surface 校验并移除此元数据后路由，不把它作为 Platform BTW 业务参数转发。关闭解释观察者不取消主 Chat 或 WorkPanel BTW，也不自动 interrupt 后台 Run。

Standalone 不提供详细解释，不配置解释 transport；即使调用者直接传入解释 purpose，start、attach 和 interrupt 都在发送前拒绝，不能回退到普通 BTW SSE 或主 WebSocket。浏览器的“添加到对话”和“在顺便问中提问”继续可用。

## 领域接口

- `RunTransport`：`startQuery`、`startBtw`、`subscribe`、`interrupt`、awaiting/tool submit、`steer`、access level。
- `PushTransport`：支持多消费者以及 type/chat/run/agent 过滤；取消订阅立即通过统一 detach 停止该消费者。
- `InboundRequestTransport`：仅 Standalone 根网站注册七个精确 `desktop.workpanel.*` 与 `desktop.display` 反向 request type；handler 同时获得帧顶层可信 `source`。
- `TerminalTransport`：`open`、status subscription、write、resize、detach、close。

`RunExecution` 同步返回 `identity`、`completion` 和幂等 `detach`；`TerminalExecution` 保留自己的 `accepted`。query 的 identity 只从关联 stream 中首个 canonical `chatId/runId/owner` 事件取得，identity 前事件进入有界缓冲并在身份稳定后按原序投影。Terminal 的 `detach` 只停止当前 Surface 观察，`close` 才结束终端；即使先 detach，后续显式 close 仍会发送关闭操作。

## Standalone 生命周期

`RealtimeTransportProvider` 每个 guest 生命周期只创建一个 `StandaloneRealtimeTransport`。首个 data request、push、inbound 或 Run 消费者按需初始化主 WebSocket。`StandaloneSocketDriver` 校验 Platform WS v2 `connected` 后进入 connected，并按握手协商的 heartbeat/silence 参数探活。任意合法业务帧刷新入站时间。GET 仍应用 endpoint cache 和 dedupe。

Standalone 和 Desktop 的终端会话均由 `TerminalSocketTransport` 通过同源 `/api/terminal/ws` 传输二进制帧。Desktop 由宿主代理该路径，主 `/ws` 仍由 Frame Port 承接。Standalone 的全局终端状态订阅经主连接发送 `/api/terminal/status`。

`transport: "auto"` 必须声明 `wsBackends`。当前 backend 在能力表中时只发送 Platform request frame；不在能力表时直接使用 HTTP client，这属于请求前的静态路由选择，不是传输故障后的 fallback。Desktop 命中该能力时复用当前 `DesktopFramePortDriver` 登记的 `PlatformFrameClient`；Frame Port client 未初始化时直接报 `DESKTOP_FRAME_PORT_CLOSED`，绝不创建 guest 直连。

会话通知与 Run 观察分别由 `useChatNotificationRuntime` 和 `useRunSubscriptionRuntime` 编排。Run 恢复固定遵循 replay、推导 owner/run/lastSeq、stale check、subscribe；只读 Surface 使用 epoch、chatId、runId 和 seq 丢弃旧 binding 事件，并从 `RealtimeTransportError.code`、`ApiError.code` 或 `platformError.code` 识别 `seq_expired`/`replay_required`。续接只用 activeRun.lastSeq，值为零也有效。历史事件的 seq 是整个对话内的展示顺序。Overview 和 Debug 遇到过期、详细模式缺口或缺少终态的流结束时，每次激活对同一 Run 立即校准一次。仍无法接续时保留已保存的内容，沿用主对话的退避间隔重读快照，手动重试替换等待中的请求。同一运行结束或出现等待项时可以提前执行待重试的读取，正常观察不受影响。当前对话开始新一轮时重读快照。隐藏、切换或销毁时取消恢复，正常观察期间不轮询。销毁 Surface 只 detach，不 interrupt/close Run。

Run push 的聊天摘要、未读、awaiting 与 active-run 更新仍由 conversation 层解释；transport 只负责连接和帧。管理页 catalog push 同样通过 `PushTransport` 消费，不直接订阅 singleton。

## 时间与 owner 约束

事件必须带安全整数 epoch-ms `timestamp`。缺失、字符串、秒级、浮点或 `0` 时间按 `time_contract_violation` 拒绝，不使用本机时间伪造时间线状态。所有 Agent owner 均使用根 `agentKey`；成员事件不得覆盖 Team Run owner。

## Standalone WorkPanel 反向 Request

Standalone 根路由分别注册七个 `desktop.workpanel.*`：`getState/openTab/openWeb/refreshWeb/activateTab/closeTab/closeWorkpanel`，以及 `desktop.display`。每个 handler 直接读取该 Action 的纯对象 payload；帧顶层 `source.chatId/runId` 必须等于当前页面 Chat/Run，owner 字段不得冲突。WorkPanel Action 把语义投影到现有右侧栏与 Web Preview；内置项 ID 固定为 `sidebar:overview|btw|debug`，网页项 ID 为 `web:<规范化 URL 的 base64url>`。`refreshWeb` 同时激活目标；`closeWorkpanel` 只隐藏右侧栏并保留 Web Preview。native、其他 WebClient module、固定或不可关闭网页 descriptor 返回 `unsupported_in_current_view`。`desktop.display` 支持 fireworks、snowfall、nationalDay，严格校验 1000–30000 ms 整数时长，新效果替换旧效果，减少动态效果偏好下只显示静态装饰与淡入淡出。Desktop adapter 不暴露 `inbound`，因此不会注册这些 handler。

旧的统一 Action envelope 不注册 handler，按 `unknown_request_type` 失败。`action.*` 事件仍可进入事件枚举与 Debug 展示，但历史或实时事件都不再执行主题切换或视觉副作用；显示效果只能通过可信反向 `desktop.display` request 启动。

## Desktop adapter

`DESKTOP_APP` 只接受布尔 `true` 或精确字符串 `"true"`。Desktop 模式读取固定只读全局 `__AGENT_WEBCLIENT_PLATFORM_FRAME_PORT__` 与 WorkPanel bridge；Frame Port 缺失或 transport version 不兼容时显示稳定阻断页，任何错误都不回退 Standalone。`DesktopFramePortDriver` 只消费结构化 frame/state/close 事件，不构造网络 URL、不读取 access token、不创建心跳 timer、不自行重连，也不创建 Agent Platform `/ws`。

`PlatformFrameClient` 是网络无关的唯一帧状态机，统一拥有 request 关联、stream 生命周期、业务 push、`ApiError` 与时间字段转换。`StandaloneSocketDriver` 只增加真实 WebSocket、鉴权、v2 握手、协商存活和网络重连；`DesktopFramePortDriver` 只增加宿主 Session 与连接状态投影。两种模式的普通 data request 以及 query、attach、detach、interrupt、submit、steer 和 access-level 都生成结构化 Platform request frame；控制帧不进入业务 Push，Platform stream 一帧投影一个 event，不存在 Desktop batch adapter。

Desktop 与 Standalone 共用 Device Link 目录和历史列表处理。本机保留原始 ID，远端 Agent、Chat、Run 在页面、路由和缓存中使用 `~deviceId~原始ID`。请求通过 Frame Port 传原始 ID 和顶层 `targetDeviceId`。一次性响应由请求端补回设备身份，实时流由 Desktop Broker 在校验和续接时补回，Desktop 驱动直接消费，避免重复添加前缀。设备业务 Push 由查看端 Platform 或网页 Gateway 补齐引用。远端 Chat 可能首次通过改名或运行通知出现，页面先合并随事件携带的同设备摘要。`agents.changed` 会刷新导航目录。

Desktop 的连接状态由当前 Frame Port Session 的 `state` 和生命周期事件决定。带请求 ID 的错误只交给对应的请求或流。请求已经超时或取消时，忽略迟到的 `connection_unavailable`，保持宿主最后报告的连接状态。后续切换 Chat 仍可读取历史，原请求不会重发。

Desktop 收到 `reconnecting` 时保留已接受 stream 和原订阅者，不 reject Promise。物理恢复和 `attach(lastSeq)` 由 Desktop Broker 完成，恢复帧继续进入原 stream。重连期间新的一次性请求以可重试 `PLATFORM_CONNECTION_UNAVAILABLE` 失败。Frame Port 逻辑 Session close 以 `DESKTOP_FRAME_PORT_CLOSED` 终止该 Session 的待处理操作；若 reason 为 `surface_inactive`，或宿主明确发送可重试的 closed state，该错误带 `retryable: true`，界面显示“正在重新连接”而不是原始关闭文案；同一 Driver 在下一个宏任务中自动新建一次逻辑 Session，宿主重新激活 surface（Page Visibility 或 surface lifecycle）以及后续重试或新操作也会按需新建，均不重放旧请求和 Run。自动新建只在 Session 达到 connected 后重新可用：未连接就再次关闭的替换 Session 不会被自动重建，只等待用户操作或 surface 激活，因此不会形成循环。当前 Desktop 只为 connecting/reconnecting 标记可重试，closed state 只来自应用退出或协议不兼容，可重试 closed 分支属于契约防御；`identity_invalidated` 目前也不会由 Desktop 发送。新 Session 连接后沿用既有重连恢复：首个连接前已失败过的尝试同样视为中断，刷新导航与 Agent/技能数据，重新加载加载失败的 Chat，或在仍有 Run/awaiting 时重新读取 `/api/chat` 并按服务端游标 attach。订阅者与登记的 client 引用保持稳定，旧 Session 的迟到事件不得进入新 generation。身份失效、协议不兼容、应用退出或 dispose 后禁止重建，不循环重试、不回退 HTTP。`WS_DISCONNECTED` 仅属于 Standalone 真实 WebSocket。

新 Chat query 不预造 chatId/runId，继续 Chat 只携带 chatId。页面仅在相关 stream identity 就绪后把 `?newChat=` replace 为稳定 `?chatId=`；`chat.created` push 不参与 query 归属判断。Desktop 宿主通过独立 surface lifecycle 信号同步 Main Chat 页面离开、Copilot 关闭和 Kanban Chat 页面退出；guest inactive 且存在 stream 时永久释放本次 observer 并幂等 detach，identity 未就绪则等 bootstrap 后 detach。进入页面不复用旧 execution，而是先强制读取 `/api/chat` replay，以服务端 `activeRun` 判断是否仍需观察，仅在 active 时从服务端 `lastSeq` 新建 attach。左侧 Nav 只切换页面并展示 push 投影的状态，不读取 `activeRun`，也不生成 query/attach/detach。独立 Overview/Debug 在 Desktop WorkPanel 中通过本地只读订阅共享主对话的上游流；独立 BTW 可使用 `startBtw`。

## 相关文件

- `../src/features/transport/contracts/realtimeTransport.ts`
- `../src/features/transport/components/RealtimeTransportProvider.tsx`
- `../src/features/transport/lib/standaloneRealtimeTransport.ts`
- `../src/features/transport/lib/platformDataRequestTransport.ts`
- `../src/features/transport/lib/platformRunTransport.ts`
- `../src/features/transport/lib/platformPushTransport.ts`
- `../src/features/transport/lib/standaloneInboundRequestTransport.ts`
- `../src/features/transport/lib/terminalSocketTransport.ts`
- `../src/features/transport/lib/terminalStatusSubscriber.ts`
- `../src/features/transport/lib/desktopRealtimeTransport.ts`
- `../src/features/transport/lib/platformFrameClient.ts`
- `../src/features/transport/lib/desktopSelectionExplainClient.ts`
- `../src/features/transport/lib/desktopFramePortDriver.ts`
- `../src/features/transport/lib/desktopPlatformFrameClientRegistry.ts`
- `../src/features/transport/lib/wsClient.ts`
- `../src/features/conversation/hooks/useChatNotificationRuntime.ts`
- `../src/features/conversation/hooks/useRunSubscriptionRuntime.ts`
- `../src/features/conversation/hooks/useChatSurfaceReplay.ts`

## ChatPreview 观察策略

独立 `/chat-preview/:chatId` 通过现有 `runs.subscribe` 创建 attach execution，不传入冒充 Main Chat 的 role，不新增后端端点、WebSocket、SSE 或 Frame Port 消息。role 不是宿主授权凭据。其读快照模式 `?live=false` 不调用 subscribe，也不安装 Push 或状态观察者。

Standalone 断线使用既有 transport 恢复，重新连接后 replay 再 attach；Desktop 物理 reconnecting 保留已接受 execution，由 Broker 接续 stream，guest 不额外重连或重复 attach。Desktop 重新连接时若当前没有 execution，可重新读取 Chat 以补齐断线期间产生的新 Run。Surface inactive/卸载调用幂等 detach 并隔离迟到回调；不调用 interrupt、submit、steer、query 或 terminal.close。Desktop adapter 的内部 isSurfaceActive() 仅暴露当前已投影的生命周期状态，供页面首次挂载判断，不是新增 wire 契约或授权标记。

Gateway 当前把 HTTP query 转为主 lane Channel 请求，尚不支持 BTW 分流；Standalone 在 Gateway 模式下发送前明确报错，不向主会话转发旁聊。直连 Platform 与 Desktop 的 BTW 不受此限制。
