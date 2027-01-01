# Composer输入与快捷交互

## 当前状态
Composer 由 `ComposerArea` 组合输入框、操作按钮、slash 命令、mention、附件行、语音入口、运行参数控件和 awaiting shell。输入交互拆在 `src/features/composer/components/` 与 `hooks/`。

## 核心职责
- 管理文本输入、IME、键盘发送、换行和焦点。
- 提供 slash 命令、Agent Skills 多选、agent mention、随机 introductions/wonders 和快捷操作。
- 在 awaiting、voice、streaming、frontend tool 活跃时限制不安全输入。
- 展示附件、语音、模型、访问级别和 planning mode 控件入口。

## 核心流程
用户输入文本时，Composer hooks 同步 draft、mention 和 slash palette 状态。历史 Chat 的文本草稿和手动技能选择按 `chatId` 保存和恢复；未获得稳定 `chatId` 的 New Chat 统一使用空 key，因此不同 Agent 的 New Chat 共享同一份运行期草稿与手动技能选择。普通 Chat、New Chat 或 Agent 切换只切换当前槽位，不清空已保存内容。用户发送时清空当前草稿和手动技能；宿主提供显式一次性预填时替换空 Chat 槽位的草稿与手动技能，纯文本预填清除旧手动技能，明确空草稿则同时清空两者；显式技能预填替换为指定技能。未提供预填字段的普通新聊天保留共享草稿与选择，历史 Chat 缓存和合法宿主强制技能不受影响。独立 `/查询词` 同时过滤内置命令与当前 Agent 的 Skills；选择 Skill 后形成可移除的统一引用标签，再次选择其他 Skill 是追加而不是替换，支持重复打开 slash palette 多选。点击发送或按快捷键后，`useComposerSend` 决定执行 slash command、steer、普通 query 或阻止发送。Skills 入口按 `interactionConfig.attachment.skills` 判定（不再按 TEAM 隐藏），Native 活动 Run 的 steer 支持携带完整 `references`（含技能、知识库、对话、文件与选区引用）；附件、语音和 awaiting 会影响发送按钮可用性。

跨端划词“添加到对话”把 WebClient 在执行时重新校验的文本保存为当前 Chat 的内存态 `selection` reference，Composer 聚合显示 `N 条批注`，可预览和逐条移除；它与原草稿、文件和 Skills 合并但不自动发送，运行中发送时可独立或随文字一起进入 steer 队列；入队后由队列持有引用，取消或拒绝时恢复，Run 结束后，已有主 query 历史的纯选区排队项也可转 query 并继续携带引用；缺少历史确认时恢复输入区等待正文。同一主 Chat 的首次 query 要求非空正文，后续 query 可只带有效文件、对话或选区引用，仅最后一次主 Run 明确异常结束或取消、且服务端 canContinue 为 true 时允许正文和引用都为空，表示继续。空 query 保留空 message，仅模型输入补充 `Continue based on the current conversation context.`，时间线不生成空白用户气泡；空 steer 仍禁止；只有 Run identity 被接受后才清理对应片段，受理前失败继续保留。未发送片段不写 localStorage。

Side question Tab 默认不显示。`/btw` 会先为当前 chat 创建一个空 session，再显示并激活该 Tab；`/btw 问题` 会在主 query/steer 路由前被识别，并把问题作为全新隐藏只读分支的首次请求发送，不能携带此前已关闭分支的 `btwId`。BTW 可以和主 run 并行；没有有效 `chatId` 时命令不可用。

Desktop 主对话的 `/btw` 打开或激活当前 Chat 的“侧边对话”工作面板，与划词入口共用同一标签。`/btw 问题` 打开独立标签，等子页面读到 Chat owner 后，由子页面发起旁聊请求。问题、引用和运行参数通过同源内存通道一次性交付，路由只携带交付目标标识。面板打开或交付失败时保留主输入框内容并提示重试。

Desktop 划词“在顺便问中提问”只打开并聚焦宿主 WorkPanel 中当前 Chat 的单例“侧边对话”子 Surface，`AgentChatShell` 不再嵌入第二层 RightSidebar。来源页与 `/btw/:chatId` 使用同源 `BroadcastChannel` 完成有界、一次性的内存态交付：Desktop descriptor 只包含固定 target 与 Chat ID，不包含选区正文。子 Surface 保留已有文字草稿与分支，追加片段并聚合显示 `N 个已选文本片段`，但不自动发送。用户在没有文字问题时显式点击发送，WebClient 会使用不包含选区正文的本地化最小问题，以满足 BTW 的非空 `message` 契约；选区仍只通过标准 `references` 传递。BTW identity 接受后才清理片段。

Standalone 划词只提供“引用”和“侧边提问”，与 Desktop 共用引用、动作校验、BtwProvider 和 BtwTab。顺便问的划词只是待发送的引用：不在来源页或主对话上绘制编号标记层，引用列表也不提供定位回原文，标记与批注只属于主对话的“引用”。根网站复用已有 RightSidebar；Agent/Copilot 页面使用同一旁聊状态的页内侧栏，不额外打开浏览器标签。浏览器不注册 Desktop 动作监听，Desktop 不安装网页工具条。

Side question 在回答中也允许关闭。桌面右侧 Tab 的关闭按钮和 Copilot BTW 面板的关闭按钮都执行永久前端丢弃：清除当前 chat 的内容、续接身份和持久化记录，界面回到 Overview，旧分支不能从前端恢复；再次执行 `/btw` 会创建空白新分支。右侧栏最外层的关闭按钮仍只收起侧栏，不丢弃 BTW。丢弃不会中断后端 run 或终止其 SSE，后台请求会自然结束，迟到事件也不能让 Tab 复活。

BTW Composer 在 idle 时于发送位显示 Send；running 时始终在同一位置显示危险态 Stop。run 尚未注册时 Stop 可见但禁用，注册完成后才可点击；中断请求进行中显示 loading 并防止重复请求。只有后端接受中断才结束本地流，中断被拒或网络失败时保持真实 running 状态、显示错误并允许重试。

## 长文本粘贴

单次粘贴达到 2,000 字符或 20 行时，`ComposerInput` 将文本折叠为卡片，显示首行摘要与字符数；点击卡片打开编辑弹窗，可直接修改正文并保存（⌘/Ctrl+Enter），保存后仍保持折叠，清空保存即移除；取消丢弃修改，有未保存修改时点击遮罩不关闭；“放回输入框编辑”携带弹窗内当前内容展开。短文本维持原生粘贴，剪贴板包含文件时优先走现有附件处理。预览只渲染纯文本。 图片、文件与粘贴文本卡片共用同一条附件行，超出可见宽度时横向滚动；与粘贴文本并排的图片保留缩略预览。

输入框直接读取当前 Chat 的 `composerDraft`。切换时，聊天 ID 和草稿同时更新，恢复过程不回写输入值。粘贴内容保留在字符串草稿中，不上传为文件，也不新增协议引用。发送资格判断、query、steer、失败恢复与草稿持久化都使用完整正文。

`useComposerPastedText` 和 `lib/pastedText.ts` 按原始位置记录卡片，在同一个 `AppProvider` 内按 Chat 隔离。快速切换、重新挂载输入框或用上下键翻阅历史输入后，正文仍与快照一致时恢复卡片及前后文字。正文不匹配时显示当前全文。展开或移除最后一张卡片时清除快照。清空草稿后，只有待发送队列及可恢复的提交仍需该文本时才保留快照。卡片信息只保存在内存中。

## 技能图标

`/` 技能候选与加号技能菜单每次打开都失效当前 Agent 的技能查询及请求缓存，读取 Platform 的最新可用技能，避免市场安装或卸载后仍展示旧候选。刷新时机由 Composer 的菜单 hook 管理，公共数据层不承担菜单生命周期；菜单保持打开时不因输入筛选文本反复请求，失败后等待显式重试或重新打开。技能标签等非菜单消费者仍复用正常缓存，技能列表和置顶顺序由同一次 `/api/skills` 响应提供，不额外请求置顶。

加号菜单中的技能列表与 `/` slash 技能候选共用 `SkillIcon`，保留 `/api/skills` 返回的可选 `icon` 字段，使用现有平台身份请求图片 Blob。未提供图标、请求失败或图片损坏时显示默认技能图标；切换候选时中止旧请求并释放 Blob，避免旧图标串用。技能图标来自全局技能中心，不随 Agent 改变。

## 技能包选择

加号技能菜单消费 `/api/skills` 可选 `packages` 字段，将技能包和独立技能放在同一列表，技能包仍可展开成员。搜索框下提供“技能包”和“独立技能”两个类型筛选按钮，默认均未选中时显示全部；选择一个后只显示该类型，再次点击取消，恢复全部。筛选与搜索共同生效，不改变已选技能。技能选择面板保留固定的可用高度，结果在内部滚动；开始操作筛选、搜索或成员后，移出悬停区域不自动关闭，可用 Escape、点击外部或切换分类退出。包名行展开成员，右侧“全选／清空”操作整包；点击成员行切换选择，以背景深浅和已选计数表示全部或部分选中，不显示复选框。独立技能、包内成员与整包操作都是对当前已选集合的增减：选中第二项时追加而不是替换，只有再次点击已选项才取消；整包在未选满时补齐缺少的成员，选满后再点“清空”只移除该包的成员，不影响其他已选技能或技能包。Hover 或键盘聚焦包名预览成员；输入框包标签使用普通 Tooltip，悬停或键盘聚焦时只列出已选技能名称，不展示完整技能树、包标题、长描述或操作按钮。缺失成员显示不可用，包不完整时禁止整包选择，但允许选择已就绪成员。旧 Platform 未返回包信息时保留原平铺列表。

选中状态仍保存具体技能，不持久化可自动扩大的包引用，发送继续使用去重后的 references 中的 skill 引用。包更新不能悄悄增加本轮选择；输入区每个已选技能是一个可移除标签，成员可继续在加号技能菜单中单独增减，宿主强制技能保持锁定。目录刷新后发现已选技能失效时提示移除并阻止发送，不默默漏掉用户选中的能力。

## 技能置顶
加号菜单的技能行右侧提供置顶/取消置顶按钮，悬停、键盘聚焦或触屏时可见，已置顶按钮持续高亮。选择菜单和技能中心共用基础混排规则：技能包和独立技能均可整体置顶，按同一置顶顺序靠前，其余项目按展示名称一起排序；不再为置顶或类型单独分区。包置顶保存包 ID，不展开成员，也不由成员置顶状态推导。取消置顶后按名称重新排序，不重复展示。置顶只调整候选顺序，不会选中技能或关闭菜单，运行中仍可调整；最近置顶的技能在前，取消后恢复名称顺序。搜索继续过滤所有候选，`/` 技能候选也共享置顶顺序。

加号技能菜单每次打开时，在基础排序上优先展示当前草稿已选技能（包含宿主强制技能）及含有已选成员的技能包；已选组与未选组内分别保留置顶和名称顺序。包保留成员层级与全部／部分已选计数，不复制成员到独立列表。独立技能以勾选图标、背景和 `aria-pressed` 标记当前选择，`configured` 仍只表示智能体已配置，不参与选择排序。打开期间保留本次选择排序依据，选中标记继续反映最新状态，下次打开再更新排序。搜索和类型筛选仅在匹配候选中应用上述顺序，不添加技能、不修改置顶偏好，也不依据运行中实际使用记录排序；技能选择仍按原规则形成发送时的 references 中的 skill 引用。

置顶由 agent-platform 保存到 `runtime/skills-center/order.json`，只按登录用户区分，同一用户的所有 Agent 共用一份有序置顶列表。前端通过 `GET /api/skills?agentKey=...` 读取，通过 `PUT /api/skills` 提交单个 `{id,pinned}`；平台 WebSocket 使用同一路径，空 payload 读取，`{id,pinned}` 更新。响应中的 `pinned` 只包含已置顶 id，与 `skills` 同级；技能目录全局共享，`agentKey` 仅计算 `configured` 标记，已配置技能显示“智能体已配置”，不自动加入 skill 引用。技能中心改用 HTTP `GET /api/admin/skills` 读取管理目录和置顶，HTTP `PUT /api/admin/skills/pin` 写入；与使用侧共用存储，但不调用 `/api/skills`。前端只保留内存查询缓存，打开菜单、显示 slash 候选及窗口重新聚焦时重新读取，保存成功后才更新排序，失败时保留原状态并提示重试。旧 localStorage 置顶不再读取或写入。

## 对话引用候选

加号菜单的“对话”列表由 `features/chats/hooks/useChatReferenceCandidates` 管理加载与搜索。无搜索词时通过现有 `/api/chats` 请求当前 Agent 的前 25 条摘要，排除当前对话后最多显示 24 条，保留后端排序；不加载完整目录或逐条读取 `/api/chat`。有搜索词时停顿 250ms 后调用现有 `/api/chats/search`，请求最多 75 条命中，按 `chatId` 去重、排除当前对话后最多显示 24 条。搜索结果直接采纳后端命中，不再按标题进行二次过滤，以保留正文匹配；搜索覆盖范围由后端决定，前端不补取全量目录。

默认列表在同一次菜单打开期间保留，清空搜索立即恢复；中文输入法组词期间暂停搜索，确认后才发起请求。关键词、Agent、当前 Chat 或菜单生命周期变化后，旧响应不得覆盖当前列表；失败显示独立错误与重试入口，不伪装为无匹配。点击仍创建原有 `type:"chat"` 引用。

## 连接器
目录、挂载读取与开关保存均通过统一请求路由：Platform 复用主 WS，Desktop 复用 Frame Port/Broker；Gateway 当前保留 HTTP。WS 失败直接上报，不回退 HTTP 或自动重放写入。目录保持无缓存，关联读取复用共享 Agent 详情缓存和请求合并，管理目录与认证仍走独立 HTTP 接口。

使用接口为 `/api/agent`、`GET /api/connectors?agentKey=...` 和 `PUT /api/agents/connectors`，不单独读取挂载或调用管理目录。Agent 的 tools/skills/connectors 均为 ID 数组，菜单开关复用共享 Agent 的 connectors；目录保留 id/name、可选 description/iconUrl/mutuallyExclusiveWith，并提供 readiness、Agent 当前发布版本的 MCP 同步快照和 reloadPending。平台预置不出现在菜单，普通 builtin 仍可切换。

Composer 的“+”菜单提供“连接器”，按当前 Agent 加载已安装目录和挂载配置，支持搜索；每行显示图标、名称、可用状态和开关。账号授权、CLI 准备和 Token 凭据由独立连接器中心提供。开关初始值来自 Agent 源配置，切换后立即保存并触发平台重载；不随聊天草稿保存，也不进入 Query 请求。窄窗口在原弹层内展示列表和返回入口。具体接口和授权边界见 [连接器](53-Worker管理-连接器.md)。

连接器菜单每次打开时优先展示当前 Agent 已挂载的连接器，两组内保留目录原顺序。排序依据在本次打开期间保持稳定，切换开关、保存、搜索和清空搜索均不会因挂载状态变化移动行；开关和互斥校验继续使用最新挂载状态，重新打开后按最新配置排序。挂载选择不代表账号已授权、客户端在线或运行中实际调用，不使用授权或调用状态排序。

## 手动压缩与模型阈值

输入 `/compact` 后发送，直接请求一次摘要，无需选择层级。也可输入 `/compact 保留接口变更和回滚步骤`。命令后全部文字都是本次的 `focus`，包括 `tools` 和 `summary`。从不完整的 slash 命令选择压缩时，先补齐命令和空格，再确认发送。运行中的压缩走原生安全点，不走 query 或 steer。

顶部用量的压缩弹窗允许先写保留重点，再点 L1 或 L2。L1 按字面保留匹配工具名、参数或结果的整轮记录，不调用模型。L2 通过模型按自然语言重点整理摘要。留空沿用普通压缩。

自动压缩设置独立保存，覆盖当前 Platform 上相同模型的所有对话。通过 `/api/compact/settings` 的 get、set、reset 读取、设置和恢复默认，写入带服务端刚确认的 `modelKey`。模型默认值、当前有效窗口、实际触发量和保护轮数来自 Platform。百分比按有效窗口计算，`400k` 表示 400,000 tokens。固定数量须低于模型上限，达到或超过 Agent 较小窗口时该对话回退到 90%。保存设置不会触发手动压缩。

自动压缩只有一个可编辑的启动阈值。Platform 按 90∶60 的比例换算，按输入单位四舍五入，返回 `summaryTargetTokens`。设为 `50%` 时，L1 后仍超过窗口的 `33%` 才继续 L2。设为 `400k` 时，判断线为 266,667 tokens。弹窗展示服务端当前生效值，手动选择层级不受此限制。

## 边界与非目标
- Composer 负责收集用户意图，不直接处理流式事件。
- 快捷命令的后端副作用通过 data client 调用，不在 UI 组件里手写 fetch。
- 附件上传细节、运行参数、消息路由分别有独立专题说明。

## 相关文件
- `../src/features/composer/components/ComposerArea.tsx`
- `../src/features/composer/components/ComposerInput.tsx`
- `../src/features/composer/components/ComposerActions.tsx`
- `../src/features/composer/components/SlashPalette.tsx`
- `../src/features/composer/hooks/useComposerKeyboard.ts`
- `../src/features/composer/hooks/useComposerSlash.ts`
- `../src/features/btw/components/BtwTab.tsx`
- `../src/features/btw/components/BtwProvider.tsx`

技能中心管理列表与 Composer 使用相同的技能置顶偏好，但各自使用管理端与使用端接口和独立查询状态。管理端写入不主动触发 Composer 请求，Composer 下次打开菜单等既有刷新时机重新读取。名称右侧的置顶按钮使用 14px 图标、透明背景和绝对定位，不独占列表列宽；未置顶时仅悬停或键盘聚焦显示灰色图标，已置顶时始终显示主题正文色（浅色近黑、深色浅色）。取消置顶恢复目录默认相对顺序，描述继续使用完整行宽。

## New Chat 项目上下文与 Git 分支

仅主界面 New Chat 的 `ComposerContextBar` 显示上方半框；已有会话及 Copilot（含新会话）不显示。半框上下内边距保持一致（各 2px），底边直接贴在输入框上边缘：布局容器 `.composer-stack` 的 `gap`（移动端 6px、Copilot 8px，桌面为 0）以 `--composer-stack-gap` 暴露，半框用等量负下外边距抵消这段空隙，不再依赖“把底边压进输入框”的固定负外边距，因此半框可见高度不随布局变化。智能体菜单复用 `AgentSwitcherPopover`，当前不显示环境标识；系统大类图标与智能体自定义图标独立，上框图标保持 16×16 并跟随主题。

`useProjectGit` 在半框挂载后先检查有效 `workspaceDir`（空值和 `@chat` 不请求），再通过独立 `/api/project/git` 异步读取；Platform 使用 WebSocket，Gateway 保留 HTTP GET，不阻塞 `/api/agents` 或 `/api/agent`。是否有 Git 仓库由 Platform 按实际 Workspace 判定，不按 CODER/KBASE 筛选，也不使用 `projectConfig.git.expectedBranch` 作为当前分支。

- `branch` 显示真实 `branch`；空仓库也可有分支，`commit` 可省略。
- `detached` 显示“游离 HEAD · 短 SHA”；完整 SHA 保留在 title。
- `not_repository`、`no_workspace`、请求加载中、`unavailable`、请求失败或不合法响应均隐藏整个分支项（图标与文字），不显示占位或错误提示。

挂载、切换智能体、Workspace 路径变化、窗口聚焦或页面重新可见时按需刷新；不轮询。快照按后端模式、origin、Agent 和 Workspace 隔离并合并在途请求，实际分支/游离 HEAD 缓存 30 秒，非仓库/无 Workspace 缓存 5 分钟，临时失败退避 10 秒；刷新保留已有分支显示。切换时立即隐藏旧分支，取消旧请求，并校验响应身份与 effect 生命周期，防止迟到响应串线。没有智能体（例如 Team）不请求。点击有效分支项打开本地分支菜单，按需加载后可切换已有分支或输入名称“新建并切换”。

分支菜单通过 `/api/project/git/branches` 按需加载本地分支；Platform WS 读取 payload 为 `{agentKey}`，写入使用同路径并携带 operation；Gateway 保留 GET/POST。提交 payload 为 `{agentKey,operation:"switch"|"create",branch,expectedRevision}`。revision 来自菜单打开时的 Git 快照，不使用配置期望分支代替。创建从当前 HEAD 开始并立即切换；不处理远端分支、重命名或删除。

菜单打开和操作期间暂停该分支项的自动读取；操作期间禁用重复提交。列表响应自带的 Git 快照直接更新缓存；成功后关闭菜单并复用 mutation 返回快照，不额外查询，失败保留菜单与 Git 原因并重新读取列表，不自动重试写入或因 WS 失败回退 HTTP。切换智能体会卸载旧菜单，旧读取请求取消、旧 mutation 响应只更新原缓存键，不影响当前 Agent；已发出的写操作不会因 UI 卸载被前端中止。`canChange:false` 时展示后端边界原因并禁用写操作：仓库子目录、包含 ChatsRoot 的 Workspace 或无工作树只读。CODER 配置 `expectedBranch` 时提示其运行约束，分支切换不会修改 Agent 配置。

新会话通过 `useAgentWelcome` 共享 `/api/agent` 查询：`greetings` 随机选一条作为主标题，缺失或仅空白时回退“与 <agentName> 对话”；`introductions` 独立随机选一条作为输入框 placeholder，缺失时保留默认输入提示。标题与 Composer 复用查询缓存及并发去重，切换智能体按 key 隔离，普通重渲染保持文案稳定。

`greetings` 支持固定占位符 `${agent}`：前端按字面标记拆分并嵌入现有智能体切换按钮；没有其他智能体可切换时显示名称文本。无标记时保留普通问候语，未知标记保持原文，不执行表达式或 HTML。`introductions` 不解析此占位符。

## 当前 Agent 不可用

Composer 按当前 Chat 的持久化 owner 独立请求 `/api/agent`；不依赖当前 Agent 出现在导航目录，也不构造占位的可执行 Agent。进入会话、显式重试、收到 `catalog.updated` 或重连时会检查当前详情；窗口聚焦仅在状态为 `unavailable` / `forbidden` / `error`（或 Gateway 模式下 `available`）且无在途检查时触发复查（详见下方“Composer 目录同步”）。请求超时为 15 秒，旧请求在切换、重试或超时后不得覆盖新状态。

- 检查中：首次检查或切换 Agent/Chat 时保留输入框，在原有操作栏内提示“正在检查 Agent 状态…”，暂不开放发送。同一 Agent/Chat 的后台复查保留上次已确认状态，不临时禁用操作、不卸载输入框或配置按钮、不改变输入区高度；新结果到达后再更新执行状态。聚焦发生在鼠标按下之前，不能让检查引发聊天视口变化而吞掉首次点击。
- 404：composer 显示“当前 Agent 不可用，点击查看配置”，链接到 `/agents/:agentKey`，不在页面顶部另加提示。现有接口不能区分配置无效和已删除，使用统一文案；配置页按管理接口显示诊断或不存在错误。
- 401/403：分别展示登录失效/无权访问，不能伪装成配置异常。
- 网络、其他服务错误或超时：显示检查失败及重试入口。
- 成功：恢复普通 composer；不自动重发草稿、旧消息或审批。

不可用期间保留输入框与草稿，禁用输入和继续执行，在原操作栏内显示原因、配置或重试入口；不增加聊天遮罩，也不触发历史重载。发送/重发、steer 与 awaiting 提交函数仍检查同一执行状态；已有 Run 的停止入口继续可用。历史阅读、复制和搜索继续可用。此状态是 UI 准入提示，服务端仍在每次 query/续聊时检查真实配置和权限。Team 仍使用其原有执行路径。

`authMode: none` 的连接器（包括 Desktop）在“+”菜单挂载后无需认证检查，不显示连接或检查中；挂载开关不代表客户端在线。六种认证模式见 [连接器](53-Worker管理-连接器.md#六种-authmode)。

### 运行中 steer 快捷键

非运行状态下，Cmd+Enter 与普通 Enter 行为一致，沿用输入建议选择和普通 query 发送流程。

Enter 将当前文字或有效引用加入本地等待区；输入框为空时 Cmd+Enter 提交当前 Run 的第一条等待项。输入框有文字或有效引用时 Cmd+Enter 直接提交该内容到服务端 steer 队列，已有等待项保留。两条路径共享受理确认、失败恢复与防重复提交逻辑；输入框及等待区均为空时不执行操作。BOT 聊天例外：直连时 Enter 和 Cmd+Enter 都直接走 `/api/send`，由 Platform 排队，不创建本地等待项。Shift+Enter 保持换行，输入法确认、上传中、附件失败和交互阻塞继续按原规则处理。手机版壳层（`/mobile`）例外：普通 Enter 只插入换行，既不发送也不确认 slash／mention 建议（建议以点选为准），发送用发送按钮；硬件键盘的 Cmd/Ctrl+Enter 仍按上述 steer 规则生效，BOT 主聊天同样由按钮走 `/api/send`。

手机版壳层不自动聚焦 Composer：进入 `/mobile`、切换或重新加载会话、新建会话、完成历史回放都不会弹出软键盘；只有用户点按输入框，或搜索、命令面板、宿主桥等显式聚焦请求才聚焦。Composer 的“+”菜单和已选连接器堆叠入口在移动端使用共享底部面板（BottomSheet），“+”菜单的二级面板可右滑返回一级；打开面板时不会自动聚焦搜索框（连接器、知识库等二级面板同样不聚焦）。桌面端继续使用原 Popover 并在同类时机自动聚焦。

主 Run 运行中，右侧发送按钮与中断按钮互斥占用同一个位置：当前真的能引导（`sendDisabled` 为 false，即输入区存在可引导的正文或有效引用，且没有上传中、附件失败、交互阻塞等拦截）时显示发送按钮，否则显示中断按钮，两者不会同时出现；语音模式始终保留中断。点击运行中的发送按钮等于 Cmd/Ctrl+Enter，走 direct steer 直接提交到当前 Run，而不是只压入本地等待区；非运行状态的发送按钮仍是无参普通发送，由 `useComposerSend` 按运行态路由。

空 query 的资格由 `/api/chat` 和 `/api/chats` 的 `canContinue` 提供，实时主 Run 的异常或取消终态更新为可继续，正常完成、新 query、Run 启动或等待人工交互时关闭。子任务、隐藏旁聊、旧快照和未知终态不授予资格；后端始终按持久化状态再次校验。仅附件续聊仍按已有历史校验。

## Composer 目录同步

Platform 正常聚焦不再刷新 `/api/agent` 和 `/api/skills`。Agent 根据 `catalog.updated`、重连和显式重试刷新；仅 unavailable/forbidden/error 且无在途检查时允许 focus 强制恢复。checking 与 authentication_required 不响应 focus，认证凭证更新另行触发检查。界面和发送拦截统一读取全局 agentAvailability；同 Agent 的 Chat 切换沿用确认状态，后台刷新不替换输入区。

Composer 技能候选及已选技能订阅 skills/agents/config/connectors 目录通知和重连。菜单打开与重新检查仍强制刷新，多个消费者共享请求；技能置顶由同一目录响应提供，跨窗口改置顶在下次打开菜单时同步。目录明确缺少的手动技能仍提示移除；服务端拒绝技能时保留错误提示、配置入口和重新检查，有 skillId 才展示精确 ID。


## 规划与编辑入口状态

规划、编辑和终端入口只读取 Platform 解析后的三个 show 字段。Agent 详情尚未返回时入口隐藏，但保留已有选择；只有配置已经确定且入口隐藏时才清除相应选择。编辑开关初始关闭，入口显示时普通和语音 query 均显式发送其布尔值（包括 false），入口隐藏时省略 editingMode。

刷新后只从当前 Chat 的 activeRun.editingMode 采纳运行中 Run 的状态。详情和 Run 哪个先到都能恢复；同一会话中的每个 Run 只采纳一次，之后用户为下一次 query 修改开关不会被覆盖，离开并重新进入 Chat 会重新采纳。request.query 仍保留为历史和调试事件，但不再解析编辑状态，Run Session、事件缓存及通知不再复制编辑标志，run.start 不重置开关。

技能、知识库、对话、站点、文件和选区使用同一引用栏及统一列表。宿主指定技能是预置不可移除标签；对话悬停提示正文通过工具读取。旧提交草稿和已选知识库形状丢弃，失败恢复仅接受 references 形状的 schemaVersion 2 草稿。入口读取后端 attachment.*；远端运行中的定位引用选择置灰。

技能、知识库菜单的选中列表只是统一附件集合的派生展示；菜单修改调用同一个引用更新入口，不另存技能或知识库选择。发送钩子从 references 直接读取类型与 ID，事件命令和时间线节点只保留原引用快照，不再复制独立的技能或知识库 ID 数组。

宿主固定 Copilot 引用独立于手动选择入口：入口关闭仍展示和发送固定引用，由服务端核验后端能力与权限。绑定 ACP/PROXY/CHANNEL 时本地资源引用被明确拒绝，客户端不能静默丢弃应用声明。
