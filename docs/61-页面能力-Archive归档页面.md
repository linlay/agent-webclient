# Archive归档页面

## 当前状态
通过 `/archives` 和 `/archives/:chatId` 进入归档页面，可搜索、预览、还原和删除已归档的对话。页面入口 `src/app/pages/archives/index.tsx` 复用 `ArchiveConsole`。

Archive 是独立 `features/archive` 领域，不归 Settings。现有组件/runtime/view-model 分层保持不变：Console 负责编排，List/Detail Pane 负责展示，`useArchiveRuntime` 负责加载与写操作，`archiveViewModel` 保持 React-free。

## 列表、筛选与操作

桌面端使用可拖拽的列表与详情两栏。列表按智能体分组，组内沿用接口顺序，未关联智能体的记录单独分组。搜索框提供智能体、归档日期、创建日期和最后运行日期筛选。嵌入场景仍可按当前 Worker 限定范围。

单条“更多操作”提供还原、还原并打开及删除。分组菜单的“还原全部”和“删除全部”仅作用于当前搜索和筛选结果中该分组列出的对话。确认框打开时固定操作范围并显示数量，执行后分别统计成功与失败。单条和分组删除都只移除接口明确返回 `deleted:true` 的对话。返回 `false` 或缺少该字段时，页面提示失败，保留对应记录及其选中详情。删除或还原完成后，仅按当前列表中实际移除的记录数扣减总数，避免并发搜索或推送刷新导致重复扣减。

## 详情渲染
归档只持久化协议事件，不保存渲染结果。`ArchiveDetailPane` 不再自己拼装事件卡片，而是把 `detail.events` 交给 `buildArchiveConversationData`（`lib/archiveConversation.ts`）用 `buildChatReplayProjection` 走一次与 `/api/chat` 回放相同的投影，再以 `ConversationPreview`（内部即 `ConversationStage`）渲染：用户气泡、Run 分组、“已处理 N”折叠、工具胶囊、Markdown 正文、时间与耗时 meta 都与主对话一致，只是 `TimelineInteractionValue.readOnly` 为 `true`、`conversationActive` 为 `false`，历史 HITL 卡片不可提交，也不会出现流式状态。详情不再提供原始事件视图。

`buildChatReplayProjection` 只在事件带合法 `timestamp` 时才产出节点，因此：

- 有可用事件：按对话时间线渲染。
- 无事件或事件不可回放：回退到 `detail.runs` 的 `initialMessage` / `assistantText`，仍然渲染成用户气泡与助手正文（不带工具、推理与耗时明细）。
- 两者都没有可读内容：显示 `archive.empty.detail`。

详情加载、空态和附件不可用提示独立于列表，附件告警不阻断正文。

## 核心流程
`ArchivesPage` 从路由读取选中的对话，嵌入页面可在本地维护选中项。页面激活时，`useArchiveRuntime` 根据选中项读取 `/api/archive`。重复点击同一条对话仅在加载失败后重试。切换或取消选中后，旧请求的结果和错误不会影响当前详情。还原或删除后刷新列表及相关缓存，“还原并打开”会跳转到对应智能体的对话页面。

Desktop 侧栏或其他窗口也能改变归档状态。`useArchiveRuntime` 通过 `usePushSignal` 订阅 `chat.archived`、`archive.restored`、`archive.deleted`，通过 `useReconnectSignal` 在重连后刷新。搜索词或智能体范围变化时，页面立即清空旧列表。搜索、手动刷新和推送刷新只采纳最新请求的结果，过期请求停止翻页，返回的内容和错误都不会改变当前列表、数量或加载状态。推送或重连刷新成功后，若选中项未变且已不在列表中，页面会清空选中状态和详情。

## 边界与非目标
- 归档索引、归档存储和恢复语义由后端负责。
- Archive 页面不维护 Memory records，也不调度 Automation。
- `/archives` 路由名称和后端 archive API 保持不变。
- 前端只展示归档详情和操作结果，不修复归档数据内容。

## 相关文件
- `../src/app/pages/archives/index.tsx`
- `../src/features/archive/components/ArchiveConsole.tsx`
- `../src/features/archive/components/ArchiveListPane.tsx`
- `../src/features/archive/components/ArchiveFilter.tsx`
- `../src/features/archive/components/ArchiveDetailPane.tsx`
- `../src/features/archive/hooks/useArchiveRuntime.ts`
- `../src/features/archive/lib/archiveConversation.ts`
- `../src/features/archive/lib/archiveViewModel.ts`
- `../src/features/conversation/components/ConversationPreview.tsx`
- `../src/features/timeline/components/ConversationStage.tsx`
- `../src/shared/data/api/http.ts`
- `../src/shared/data/api/routedClient.ts`
- `../src/shared/data/api/endpoints.ts`
- `../src/shared/data/api/requests/archives.test.ts`

## 移动端列表抽屉

`/mobile/archives` 复用归档页。标题栏和右滑打开左侧列表抽屉，左滑或选中记录后关闭。行尾菜单与长按均打开底部动作面板，组级菜单同样使用底部面板。抽屉内保留搜索、筛选与刷新。
