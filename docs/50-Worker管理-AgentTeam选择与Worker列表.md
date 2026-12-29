# AgentTeam选择与Worker列表

## 当前状态
Worker 是对话选择和历史归属的内部模型，继续兼容 Agent 与 Team。独立左侧导航展示普通对话和项目：本机 Agent 按导航摘要中的 `workspaceDir` 判断项目，远端按 `hasWorkspace` 判断。Platform 会为使用 `@root` 或未配置 Workspace 的 Agent 省略该字段。分类与名称、CODER/KBASE 模式无关。置顶、未读、pending awaiting、active run 等状态继续消费现有协议。

会话预览与 Worker 预览在 pending awaiting 时只显示对应等待标签，不同时显示 running 动画图标；没有 awaiting 的运行中会话仍显示 running 图标。此规则仅控制展示，不改变 awaiting 所属 Run 的活动状态、运行控制或导航关注状态。

侧栏会话行（`WorkerChatPreviewItem`）的 running 图标固定占用行尾“更多操作”按钮的槽位，不再进入状态区或置顶行的元信息行：鼠标环境 hover／聚焦时由操作按钮顶替，触屏运行中隐藏按钮让图标占位。非置顶行加载时预留右侧槽位宽度，移动端固定预留 48px 并把触发按钮放大为 40×40，使图标中心与按钮一致、时间列不跳动；置顶两行行在指针设备上加载时按 hover 的方式裁剪两行并淡出元信息右侧（状态与时间），避免为图标让位造成时间列错位。未读圆点与 awaiting 标签仍在状态区，加载中不额外渲染未读圆点。

## 核心职责
- 从混合列表按 `kind` 拆分 Agent 与 Team，并生成 worker 列表与切换列表。
- 将 chat 与根 Agent（包括 TEAM）关联，用于对话定位和未读计数。
- 使用 Team 的 `stats.totalCount` / `stats.unreadCount`，缺失时再按已加载的 Team chat 计算。
- 处理当前 worker、临时 pin、agent mention 和新建对话目标。
- 展示 pending awaiting、active run、最近对话和 worker 状态。

## 核心流程
首页、侧栏刷新和项目创建完成后，`readSidebarAgents` 使用一次 `/api/agents` 读取 `scope=all`。初始加载携带 `includeChats=5&chatsPinned=false`。普通导航只收录 `visibilityScopes` 含 `nav` 的条目，项目收录所有有工作区的条目。本地项目使用 `workspaceDir`，远端目录用 `hasWorkspace` 标记项目。两组分别保留服务端顺序。旧 Platform 的普通摘要缺少可见范围时，客户端补查 `scope=nav&hasWorkspace=false`，项目仍取首次响应。一次读取要求本机 Platform 的目录摘要也返回有效 `visibilityScopes`。独立 Copilot 保留原有目录和回退规则。Desktop Website 侧栏在 Copilot 目录后追加普通导航中可选的非项目、非 BOT 智能体，按 Agent key 去重。切换智能体和 New Chat 沿用当前网站标签组。路由参数只影响候选列表，网站实例和每次 Run 的网页操作权限由 Desktop 校验。

直连 Platform 的 WebSocket 在完整目录返回时记录其中所有远端设备 ID。首次加载普通聊天预览时复用该连接的设备集合，分别读取本机和每台远端的 `/api/chats`，再按更新时间合并和截取。空集合只读本机。连接关闭或收到 `agents.changed` 时清除设备记录，独立历史、手动刷新或翻页时的全局聊天查询自行发现设备。

导航目录与当前智能体详情在数据结构上分离。`agents: AgentSummary[]` 保存 `/api/agents` 的导航快照，`currentAgent: Agent | null` 独立保存 `/api/agent` 的当前定义；列表刷新只替换导航集合，不合并、清空或覆盖当前定义，列表中的同名字段也不能覆盖当前定义。New Chat、导航刷新和创建 Agent 后的刷新均遵守此边界，不依赖请求到达顺序。

当前智能体的名称、模式、模型、权限、连接器、技能、交互开关与 Workspace 等元数据只读匹配当前 owner key 的 `currentAgent`。详情未加载或 key 不匹配时保持待加载，不以导航条目补成详情。切换与历史归属仍以 Chat/显式选择为准；同 Agent 的 New Chat 保留独立详情。详情读取和经服务端确认的配置变更使用专门 action 更新当前定义，身份清理同时清理当前定义。导航成员删除本身不删除历史 Chat 当前定义，详情查询失败与可用性门禁负责表达真实不可用状态。

`SidebarAgentNavigation` 默认以 `state.workerRows` 顺序展示项目。项目标题与普通对话行左侧对齐，项目内会话只增加 12px 缩进，各项目可独立展开。普通 Agent 通过“对话”标题内的选择器作为新对话目标；按时间/名称排序控制位于新对话图标前，只排序普通会话预览。

Projects、各 Project 内的 Chats、普通 Chats 与「工作」中的条目均支持直接拖动现有行进行组内排序，不增加拖拽按钮；项目只从标题行拖动，聊天行不会触发项目拖动。目标行上／下半部决定插入前／后，拖动显示插入线，取消时保留原顺序；聚焦行后也可用 `Alt+↑/↓` 调整。更多菜单和新建按钮保持原交互。手动顺序作为当前浏览器偏好存入 localStorage，按后端身份和列表（含 project Agent key）隔离，刷新与折叠后保留；新增项沿用默认顺序追加，分页或临时不可见项不丢失已存位置。普通 Chats 重新选择按时间／名称排序会清除其手动顺序。拖拽不跨组移动，不修改 Chat owner、Agent 管理顺序、后端置顶协议或 History。

显示机器人时，普通对话将可见、无工作区的 Agent key 作为 `agentKeys` 批量传给 `/api/chats`。直连 Platform 按设备拆分，向每台相关设备发送一次，设备内只有一个 owner 时沿用 `agentKey`。Platform 在截取 `limit` 前应用 owner、工作区和置顶筛选。本地与远端的同名 Agent 分别查询，合并后再截取全局预览。旧后端忽略批量字段时，客户端核对返回的 owner；只有不相关聊天占满一页才扩大读取，扩大到四倍仍不足时，首次加载复用目录中已完整返回的本机会话，仅为剩余 owner 补读。

普通预览独立请求 `/api/chats?hasWorkspace=false&pinned=false`，初始显示 8 条，每次“查看更多”增加 8 条，最多 24 条。项目初始显示 5 条，每次增加 5 条，最多 20 条；展开请求使用 `agentKey` 和 `pinned=false`。分页多读取 1 条判断是否还有下一批，不改变完整历史目录。过期目录和乱序响应被丢弃，合并摘要时保留运行态并按当前平台置顶顺序校准。

“显示历史”始终可用，普通入口与全局历史事件默认全部 Agent，项目入口显式预选对应 Agent。历史请求不携带预览 limit 或 pinned 过滤。

顶部 Quick Actions 采用两行布局：上排依次展示自动化、知识库和记忆三项，下排单独展示新建对话按钮（显示机器人且无可用普通智能体时隐藏新建对话），沿用现有功能开关。智能体管理入口位于 Settings。顶部搜索图标调用已有 Cmd+K 全局搜索，不再维护侧栏搜索行。

## 边界与非目标
- `scope`、`mode` 仅筛 Agent；Copilot 路由是否回退到 nav scope 也只看 Agent 数量，不能被始终返回的 Team 阻止。
- Agent/Team 选择只是前端路由提示，后端仍负责最终运行上下文。
- Worker 列表不是 registry 编辑器；Agent 管理台和 Registry 管理台另有专题。
- `features/workers` 只负责 Agent/Team 选择、会话列表、Worker view model 和工作区入口；Agent CRUD、ZIP 导入、专属 Skill、源码编辑和项目创建实现归 `features/agents`。
- 跨领域设置菜单由 `app/layout/sidebar` 组合，`WorkerNavigator` 只消费菜单 slot 与打开动作，不解释 Memory、Archive、Registry 或 Settings 路由。
- 未读和 pending awaiting 展示只服务导航，不修改后端协议。

## 相关文件
- `../src/features/workers/hooks/useWorkerData.ts`
- `../src/features/workers/lib/workerListFormatter.ts`
- `../src/features/workers/lib/workerConversationFormatter.ts`
- `../src/app/layout/LeftSidebar.tsx`
- `../src/features/workers/components/WorkerNavigator.tsx`
- `../src/features/workers/hooks/useWorkerSidebarData.ts`
- `../src/features/workers/hooks/useSidebarChatPreviews.ts`
- `../src/features/workers/lib/sidebarAgentData.ts`
- `../src/features/workers/lib/sidebarNavigation.ts`
- `../src/features/workers/components/SidebarAgentNavigation.tsx`
- `../src/features/workers/lib/workerState.ts`
- `../src/app/layout/sidebar/SidebarSettingsMenu.tsx`

## 工作与主要聊天

同一个 main-chat 页面有普通（`chat`）和工作（`work`）两种展示模式。由 `useMainChat` 根据当前选中的对象判断，刷新时重新解析。打开群时优先显示该群，关闭群后看当前 Agent 是否是 BOT。侧栏的折叠、置顶、排序都不改变模式。

`MainChat` 共用 `TopNav`、`ConversationStage`、`BottomDock` 和 `ComposerInput`。`WorkChat` 表示工作中的 BOT 或群。BOT 以 Agent 身份找到主要聊天，保留个人消息和运行状态。群聊只展示群内公开消息，群成员、邀请、已读位置和 @ 候选由 `GroupChatProvider` 与 `useGroupChat` 管理。切入群聊时隐藏个人工具、计划、终端和搜索，群 ID 不作为私聊 chatId。

「工作」中的独立机器人仅包含 BOT。点「＋」可在 Platform 新建 BOT，群聊连接可用时还可新建群或使用邀请码加入群。建群后通过邀请码邀请真人，通过成员列表添加提供者可用的智能体，包括符合条件的 GENERAL、CODER、KBASE。群成员身份不会新增侧栏的独立机器人。

主要对话身份只取 `/api/agents` 的 `primaryChat`，不由最近会话、置顶或预览列表推断，不受 `includeChats=5` 和 `chatsPinned=false` 限制；摘要合入共享 Chat 状态，实时 Push 更新回复和运行状态。普通导航仍按原预览顺序展示。`chat.primary.changed` 会失效导航缓存并刷新目录，归档、删除也重新对账指针。

点击 BOT 加载当前 `primaryChat.chatId`。无主聊天时显示首次输入页，首次发送由 Platform 建立主聊天。「重置上下文」需确认，仅空闲主聊天可用。它保留可见历史和 Chat ID，后续模型从标记后继续。

群聊复用主聊天区和输入框，公开历史从本次入群起可见。只有从成员候选中选择智能体并发送提及才触发回复。普通文本、@真人不触发模型。群聊草稿在页面内按群保留。同一标签页刷新时，优先使用显式导航目标，否则按已登录身份和最新目录尝试恢复上次打开的群或已有主聊天的 BOT。

## 工作排序与普通对话置顶

侧栏顶部「置顶」先显示 BOT 和群聊，再显示普通与项目对话。两组分别拖动排序，不跨组，原列表不重复显示置顶项。浏览器按后端身份保存工作项的置顶和排序偏好，BOT 使用 Agent key，群使用群账号和群 ID。无主聊天的 BOT 也可置顶。未置顶工作项默认按最近活动排列，支持恢复最近活动顺序。普通与项目对话的置顶和排序继续使用 Platform 的 `/api/chats/order`。

顶部「置顶」显示两组的总数。仅在两组均有条目时显示分隔线。普通 Agent、CODER、KBASE 和 Team 对话共用对话组顺序。展开时显示会话标题、所属 Agent/Team、运行/HITL/未读状态；收起时由置顶图标打开列表。会话右键菜单或 hover/focus 时显示的更多按钮支持置顶与取消置顶，更多按钮覆盖行尾、不占固定列宽；键盘 Shift+F10 也可打开菜单。桌面拖动整行或按 Alt + ↑/↓ 完成组内排序，手机在整理模式下拖动行尾手柄。所有智能体图标继续使用 `AgentIcon` 和原始彩色 SVG 资源。

`useWorkerData` 通过一次 `/api/chats/order` 读取完整有序 `pinnedChats`，与 Desktop 共用相同契约，不再探测能力或追加置顶列表请求。后续 Agent 两类目录的 `includeChats=5&chatsPinned=false` 在后端截取之前排除置顶，普通对话、项目预览和收起时的摘要也不重复展示置顶 Chat。Worker 的历史总数、未读计数和 History 搜索仍覆盖完整历史；导航目录的分类不会修改已有 Chat owner。

`chatPinnedOrder` 与同一份 `state.chats` 一起投影 UI，不修改对话 `updatedAt`、普通排序或浏览器持久化。修改成功使用后端返回的顺序，随后刷新并补齐原分组；失败提示并重新对账。并发刷新合并为串行重取，请求期间的 live push、重命名、已读与删除不会被较早的置顶摘要覆盖。读取响应缺少 `pinnedChats` 或接口失败均作为加载失败处理，保留当前置顶状态；空数组才表示无置顶。`updatedAt` 只标记展示偏好，不能用于跳过摘要刷新，实时 Push 仍继续更新运行态和未读状态。

Desktop 提供内嵌页面的主导航。群聊通过仅在 Desktop 模式开放的 `/group-chat` 进入。WebClient 根据当前 Link 账号和可见群列表校验目标，复用群聊的会话区和输入框。群 ID 不作为个人对话 ID，校验期间和目标不可用时不启动个人对话。

## 当前 Agent 可用性同步

Composer 可用性以全局 agentAvailability 为唯一来源，按 Agent 隔离检查版本，历史 Chat owner 保持不变。query 准入拒绝会同时失效该 Agent 的详情缓存并阻止迟到检查覆盖。当前 Agent 的 catalog.updated、重连、认证恢复和显式重试负责重新校准状态，正常 Platform 窗口切换不产生详情请求。



其他模式继续展示原有会话／项目分组、置顶、预览和新建入口，展开与折叠导航使用同一范围；普通预览只读取保留在普通导航的 Agent，BOT 会话不进入普通对话、项目与 Chat 置顶列表。侧栏 Settings 菜单不再提供收件箱入口，待收取计数角标随入口一并移除，收件箱只保留 `/mailbox` 直达路由；Quick Actions 保持自动化、知识库、记忆三项布局。
