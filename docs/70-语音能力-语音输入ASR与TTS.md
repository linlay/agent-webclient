# 实时语音

输入法语音由 `DICTATION_ENABLED=true` 和同源 Platform 能力探测共同启用。开发与发布宿主都将 `GET /api/dictation/capabilities` 和精确 `WS /api/dictation/ws` 转到 Platform。Standalone 以登录 Bearer 查询能力，握手提议 `dictation.v1, bearer.<token>`。Desktop 内嵌页与系统浏览器只提议 `dictation.v1`，后者通过 HttpOnly 会话识别。宿主向本机 Platform 提供 App JWT，Platform 在升级时读取 SSO 业务凭据访问固定 ASR。协商成功后发送 start 与 PCM，partial/final 只更新当前草稿。


## 状态与入口

WebClient 已切换 Platform 实时语音 v1，并通过隔离协议、音频与 Chrome 合成输入验证。真人 ASR、真实供应商、目标 Agent、长时间运行及 ESP32 尚未验收；部署开关 `VOICE_ENABLED` 默认关闭。只有 Platform 模式、部署开关开启且 `/api/voice/capabilities` 返回 `enabled:true` 才展示入口。Gateway 当前不开放。

capabilities 通过现有认证 HTTP 客户端读取标准 `{code,msg,data}`，包含声音列表；不请求独立 voices 端点，不兼容旧裸响应。HTTP 与 `/api/voice/ws` 都指向同一 `BASE_URL`。请求失败后在主连接恢复或浏览器 online 时重试，合并在途请求并忽略旧身份响应；明确的 `enabled:false` 不重试。能力刷新保留仍有效的音色选择，不自动开启媒体。

## 回复朗读

Platform 模式通过同一次能力请求检查 `readAloud.enabled`。服务端开启 `voice.read-aloud-enabled` 并配置实时 TTS 后可用，无需开启 `VOICE_ENABLED` 或授权麦克风。Gateway 模式暂不提供。

- 成功结束的回复在点踩与派生新对话之间显示朗读。只读最后一块主正文，跳过代码块、VIEW、表格、图片和裸网址。无可读内容时隐藏按钮。
- 点击后新建同源 `/api/voice/read-aloud/ws`，只发会话、运行、正文和请求标识。收到 `read.ready` 后流式播放 PCM。`read.end` 后断开连接，剩余音频播完才复原按钮。
- 准备和播放时可原位取消或按 Esc。滚出视口后底部保留停止入口。切换回复、会话、听写或语音通话会停止播放，不影响运行任务。
- 采样率、等待超时和缓存上限由 Platform 的 `readAloud.sampleRate`、`timeoutMs` 和 `cacheBytes` 下发。当前会话内存仅保留最近一次完整接收且未超过上限的音频，设为零可关闭缓存。重播从头开始。切换身份、会话或离开页面后释放，未命中时按需重新合成。无自动重试或系统语音回退。

## 唯一职责

浏览器只负责采集、必要重采样、PCM 播放及当前媒体控制。`useVoiceChatRuntime` 装配一个 `VoiceSession`；它只发送 hello/listen/abort 和二进制 PCM，不调用 Query、TTS append/commit，不生成时间线节点。Platform 完成 ASR→普通 Query→已持久化完整最终正文→TTS，权限和编辑状态沿用 Agent 默认，不从 Composer 覆盖。

首次用户点击直接准备音频上下文和麦克风权限；采集上下文先请求 16kHz，浏览器拒绝把麦克风接入该采样率（Firefox）时改用默认采样率。输入按实际 `AudioContext.sampleRate` 重采样到 16kHz，跨回调保留采样余量，发送 20ms/640 字节帧，manual stop 先发送对齐的短尾帧。输出按 hello 的 16/24kHz 播放，起始本地余量 140ms，调度窗口 1.5 秒。短暂设备中断保留原 AudioContext 和未播 PCM，暂停时尝试 resume；同时检查时钟进度，覆盖没有 devicechange 的耳机插孔切换。总待播音频最多 10 秒，连续 10 秒无播放进度结束本轮本地播放并提示，保留媒体连接，不重发 Query 或重播全文。慢发送超 64KB 仍结束媒体连接。

每轮开始前检查采集 Context 与音轨，恢复挂起 Context 或重新获取已结束的音轨，恢复最多等待 10 秒，就绪后才发送 listen 并显示收音。采集中设备失效结束媒体连接并提示重连，不取消 Run。关闭或打断使在途恢复操作失效，迟到权限结果释放设备；复用原重采样和尾帧逻辑。

## 控制与会话

- 已有 Chat 通过 hello.chatId 续聊；空白新对话显式发送 `newChat:true`。后端握手只预分配 ID，首条有效识别经普通 Query 创建，后续轮次续用同一 Chat。默认不传新字段的客户端仍使用主要聊天；WebClient 不以该默认语义代替新建。前后端须配套发布，旧后端拒绝新字段时直接提示，禁止去掉新建意图重试。
- auto 首句结束由后端停听；manual 累计多句，用户点击“结束并发送”后只发送一次 listen(stop)。切换收音模式或声音会建立新的媒体会话，只允许在收音/空闲/错误时选择。
- run.start 的真实 Chat/Run ID 进入既有 `agent:attach-run` 链，复用主聊天的订阅、事件 reducer、HITL 与历史；文字 Query 保留原入口。新 Chat 在实际 Query 后才出现，并用既有 `agent:new-chat-created` 提升地址；普通历史回放补齐已有 primary 的历史。同一 Chat 回放保留媒体连接，刷新后只恢复历史，不重连媒体或重发 Query。
- 成功 Run 结束、最终回答的 tts.stop(done)、该回答的所有 source 播完且非 awaiting，才自动再 listen。提示与最终回答分别记录播放用途；即使提示的排空回调晚于 run.end，也不能开启下一轮。固定 awaiting 提示播完仍等待已有界面 Submit。
- 播报时不上传麦克风数据；下一轮等待期间保留上一轮文字，收到新识别文字后再替换。空定稿沿用当前连接继续听，不创建 Chat/Run、不报链路异常。语聊 ASR 不再设置 10 秒无文字超时，保留单轮 60 秒期限和有界收尾。
- 打断立即停采集和所有已调度 source，确认前丢弃媒体；后端 abort 确认后按确认 turn 校准下一轮才重新收音；确认只代表媒体隔离。Run 取消及排他仍归 Platform，中断失败后允许再次显式打断。
- 挂断、切换 Chat/Agent、隐藏或离开页面只关闭语音连接/采集/播放，不关闭共享主聊天连接，不取消已受理 Run。断线显示错误；用户重连执行全新 hello，不补播、不补录音、不重发 Query。hello 之后的 error 按 turn 隔离，旧轮错误与播放阶段迟到的识别结果、识别错误忽略；实际识别失败保留连接并提示。TTS 失败允许已收到的音频播完，只有尾部排空后才能再次 listen。hello 前的 error、断线、设备失效和 turn_busy 结束媒体会话；turn_busy 携带的可能是服务端上一轮，不能被新轮过滤。错误后紧接断线时显示该错误。Platform 与 WebClient 的 turn 错误契约需一起部署。

Platform 仅在 ASR/TTS 结束和错误边界记录 sessionId、轮次、耗时、音频时长、文本字符数及结果；不记录录音、识别正文或凭据。

## 鉴权与宿主

普通浏览器复用既有凭据，WS 用 bearer 子协议或同源 cookie，URL 不带 token。Desktop guest 不取得 token，宿主只对精确媒体路径注入认证，并先检查浏览器同源 Origin，再向同一 Platform 转发。主 `/ws`、Query/attach 和 Run 控制继续使用 Frame Port。

旧 asr.*/tts.* 协议、浏览器 Query/TTS 编排、ASR/TTS 调试面板及本地门限设置已删除。tts-voice 不再是专用 segment；历史围栏按普通代码文本显示与搜索，无播放状态、回放按钮或隐藏解析器。VIEW 和普通音频文件保持各自原链。

## 验证范围

自动测试覆盖重采样、设备恢复、尾帧、播放排空、awaiting、打断与断线。Chrome 合成音频与隔离服务验证过自动及手动收音、多轮和主 Run 续接。真实供应商、真人连续对话、耳机切换、目标部署及 ESP32 验收仍待完成。验收步骤见 [手工测试](92-质量验证-手工测试用例.md#实时语音-v1-待实机验收)。
