# 实时语音

## 状态与入口

WebClient 使用 Platform 实时语音 v2。部署开关 `VOICE_ENABLED` 默认关闭。Platform 模式下，开启部署开关且 `/api/voice/capabilities` 返回 `enabled:true` 时展示入口。建立媒体连接要求能力版本为 2。

capabilities 通过现有认证 HTTP 客户端读取标准 `{code,msg,data}`，包含声音列表；不请求独立 voices 端点，不兼容旧裸响应。HTTP 与 `/api/voice/ws` 都指向同一 `BASE_URL`。请求失败后在主连接恢复或浏览器 online 时重试，合并在途请求并忽略旧身份响应；明确的 `enabled:false` 不重试。能力刷新保留仍有效的音色选择，不自动开启媒体。

## 唯一职责

浏览器只负责采集、必要重采样、PCM 播放及当前媒体控制。`useVoiceChatRuntime` 装配一个 `VoiceSession`；它只发送 hello/listen/abort 和二进制 PCM，不调用 Query、TTS append/commit，不生成时间线节点。Platform 完成 ASR→普通 Query→已持久化完整最终正文→TTS，权限和编辑状态沿用 Agent 默认，不从 Composer 覆盖。

首次用户点击直接准备音频上下文和麦克风权限；采集上下文先请求 16kHz，浏览器拒绝把麦克风接入该采样率（Firefox）时改用默认采样率。输入按实际 `AudioContext.sampleRate` 重采样到 16kHz，跨回调保留采样余量，发送 20ms/640 字节帧，manual stop 先发送对齐的短尾帧。输出按 hello 的 16/24kHz 播放，起始本地余量 140ms，调度窗口 1.5 秒。短暂设备中断保留原 AudioContext 和未播 PCM，暂停时尝试 resume；同时检查时钟进度，覆盖没有 devicechange 的耳机插孔切换。总待播音频最多 10 秒，连续 10 秒无播放进度结束本轮本地播放并提示，保留媒体连接，不重发 Query 或重播全文。慢发送超 64KB 仍结束媒体连接。

每轮开始前检查采集 Context 与音轨，最多等待 10 秒恢复。就绪后发送带 `turn`、`requestId` 和 `intent:"conversation"` 的 `listen.start`。客户端等到同一轮的 `listen.ready` 才发送音频，等待期间最多暂存 500 毫秒音频，5 秒未收到确认则结束会话。采集中设备失效会提示重连，已受理的 Run 可继续。

## 控制与会话

- `hello` 带浏览器 IANA 时区（例如 `Asia/Shanghai`），服务端返回 `sessionId`。已有 Chat 通过 `chatId` 续聊，空白新对话发送 `newChat:true`。服务端在握手时预分配 ID，收到首条有效识别后经普通 Query 创建 Chat。
- 收音由 Platform 在首句结束时自动停止。点击“结束并发送”也可提前结束，客户端先发送已采集的短尾帧，再发送带同一 `turn` 和 `requestId` 的 `listen.stop`。切换音色会建立新的媒体会话。
- run.start 的真实 Chat/Run ID 进入既有 `agent:attach-run` 链，复用主聊天的订阅、事件 reducer、HITL 与历史；文字 Query 保留原入口。新 Chat 在实际 Query 后才出现，并用既有 `agent:new-chat-created` 提升地址；普通历史回放补齐已有 primary 的历史。同一 Chat 回放保留媒体连接，刷新后只恢复历史，不重连媒体或重发 Query。
- Run 和等待确认的消息按 `runId` 关联。播放按 `speechId` 和用途关联，最终回答在 Run 成功、音频全部播完且无需用户确认时自动开启下一轮。需要确认时继续通过聊天界面提交。
- 播报时不上传麦克风数据；下一轮等待期间保留上一轮文字，收到新识别文字后再替换。空定稿沿用当前连接继续听，不创建 Chat/Run、不报链路异常。语聊 ASR 不再设置 10 秒无文字超时，保留单轮 60 秒期限和有界收尾。
- 打断立即停采集和所有已调度 source，确认前丢弃媒体；后端 abort 确认后按确认 turn 校准下一轮才重新收音；确认只代表媒体隔离。Run 取消及排他仍归 Platform，中断失败后允许再次显式打断。
- 挂断、切换 Chat/Agent、隐藏或离开页面会关闭语音连接、采集和播放。已受理 Run 可在聊天界面继续查看。媒体握手或控制请求被拒绝时提示重连。单轮识别失败保留连接，允许重新收音。TTS 失败时，已接收的音频可以播完。

Platform 仅在 ASR/TTS 结束和错误边界记录 sessionId、轮次、耗时、音频时长、文本字符数及结果；不记录录音、识别正文或凭据。

## 鉴权与宿主

普通浏览器复用既有凭据，WS 用 bearer 子协议或同源 cookie，URL 不带 token。Desktop guest 不取得 token，宿主只对精确媒体路径注入认证，并先检查浏览器同源 Origin，再向同一 Platform 转发。主 `/ws`、Query/attach 和 Run 控制继续使用 Frame Port。

旧 asr.*/tts.* 协议、浏览器 Query/TTS 编排、ASR/TTS 调试面板及本地门限设置已删除。tts-voice 不再是专用 segment；历史围栏按普通代码文本显示与搜索，无播放状态、回放按钮或隐藏解析器。VIEW 和普通音频文件保持各自原链。

## 验证范围

自动测试覆盖重采样、设备恢复、尾帧、播放排空、等待确认、打断与断线。使用合成输入和模拟供应商直连 Platform main，已验证 v2 握手、首轮识别、Run 完成、音频播放调度和下一轮收音确认。真人、真实供应商、目标部署及设备验收待完成。验收步骤见 [手工测试](92-质量验证-手工测试用例.md#实时语音-v2-待实机验收)。
