# Agent管理台

## 当前状态
Agent 管理台由 `/agents` 路由进入，页面壳层为 `src/app/pages/agents/index.tsx`，主体由 `src/features/agents` 对外提供。它面向 agent 定义查看、创建、编辑、排序、删除、ZIP 导入、专属 Skill 和源码编辑等管理操作；`features/workers` 不再包含管理台实现。

## 核心职责
- 展示 agent 列表、状态、来源路径、诊断信息和可编辑详情。
- 支持 admin agent 详情、创建、更新、删除和排序。
- 为 CODER agent 提供 workspace、runtimeConfig、模型配置等编辑入口。
- 与左侧 worker 数据保持一致，写操作后刷新相关缓存。

## 核心流程
进入 `/agents` 后，路由参数决定选中 agent。`AgentConsole` 使用 data client 拉取 admin agents、详情和 editor options。排序继续向 `/api/admin/agents/order` 提交包含 invalid Agent 的完整管理 catalog；普通客户端使用的 `/api/agents/order` 不替代管理接口。保存或删除后调用对应 admin API，并失效 agents/model options 缓存。

`AgentConsole` 只编排页面状态、请求生命周期、脏状态保护和各编辑 surface；`AgentListPane` 负责筛选、选择与拖拽排序，`AgentEditor` 负责结构化表单，`AgentCapabilitiesEditor` 负责 Context/Tool/Skill，`AgentSourceEditor` 负责源码，`AgentCreateModal` 与 `useAgentImport` 负责直接创建和 ZIP 导入。表单与后端 definition 的归一化、校验和双向映射集中在 React-free 的 `lib/agentDefinition.ts`。

列表项不再用悬浮 Popover 展示名称、Key、模型、模式、工具与技能数量摘要，列表只保留紧凑信息，完整内容以右侧详情为准。功能入口收进列表项右侧的「更多操作」（Agent、技能、连接器与归档列表共用 `shared/ui/RowMoreMenu`，按钮样式与点击/右键交互保持一致）：与侧栏 `WorkNavigation` 的更多按钮一致，只在行 hover、键盘聚焦或菜单展开时显现，点击打开下拉菜单，含「通过对话编辑」和「删除」（删除为危险项并有分隔线）；右键列表项直接打开同一套菜单，菜单定位在指针处且不改变当前选中项；排序保存或删除进行中菜单项禁用。按钮不常驻占位、也不挤压文字：列表项内容位置始终不变，按钮叠加在行右端，并让被覆盖的右侧 Key 与模式徽标淡出，鼠标移开或菜单关闭后淡入恢复；没有可执行操作时不渲染按钮，也不触发淡出。invalid Agent 的“无效”标签保留，诊断信息挂在标签提示上。

## 移动端呈现

`/mobile/agents` 与桌面 `/agents` 共用同一个 `AgentsPage` 和 `AgentConsole`，页面层只按 `isMobilePath(pathname)` 传入 `mobile`，不复制页面、请求或表单逻辑。移动端不再渲染内嵌列表列和拖拽调宽手柄：详情独占整屏，列表收进左侧滑出抽屉；标题栏右侧通过 `shared/ui/MobilePageHeaderAction` 暴露当前 Agent 的头像、名称和一个小的切换图标（不再显示「切换」文案，颜色取次要文本色），点击或右滑打开抽屉，`aria-expanded` 跟随抽屉状态。抽屉占满页面宽度（`MobileSwipeDrawer` 的 `fullWidth`），复用同一个 `AgentListPane`，搜索、刷新、新建、行内更多操作与拖拽排序全部保留；列表工具栏保持单行，并在抽屉顶部留出间距，列表容器不再受窄屏 260px 高度上限约束，会撑满抽屉剩余高度。行内「更多操作」在移动端改用共享 `BottomSheet`：面板标题显示当前 Agent，下面是用图标＋文案的「通过对话编辑」「删除」行；`RowMoreMenu` 的 `onMoreClick` 把点击交给调用方，不再渲染 Dropdown。列表项还支持长按 500ms 打开同一个动作面板：移动超过 10px 或落到拖拽手柄／按钮上会取消，识别后吞掉松手产生的 click，避免误触选中或刚打开就被关掉。详情吸顶页签栏在移动端不再平铺功能按钮，只保留一枚「更多操作」图标按钮，点击用 `BottomSheet` 展示当前 Agent 的执行测试、源文件编辑、结构化编辑、保存和删除；每行沿用 `aria-label`/禁用态，执行/保存/删除后先收起面板。桌面仍保留平铺按钮和文案。窄屏下模式、可见性、交互入口和上下文的选择卡片改为撑满整行，不再固定 260px 留白。

页面里的抽屉直接复用 `shared/ui/MobileSwipeDrawer` 与 `shared/ui/hooks/useMobileSwipeGestures`（它们与壳层左右抽屉同一套手势实现）：右滑打开、左滑关闭，面板 1:1 跟手并带弹簧落点，遮罩点击、Esc 和下拉方向反滑都能关闭；打开时详情区进入 `inert`，焦点回到触发按钮。手势只在 `agent-console` 内起手，文本框、横向滚动容器、`.ant-*` 弹层和已展开的其它面板不触发；手势根位于管理页自身的 `.ant-drawer` 内，手势 hook 会忽略祖先抽屉的遮挡判定，只拦与手势根平行的其它 open 抽屉和 Modal。

移动壳层的标题栏动作通过 `MobilePageHeaderActionProvider` 注册：页面在 `AgentConsole` 里用 `useMobilePageHeaderAction` 提供 label、aria-label、图标和 `expanded`，`MobileLayout` 在页面 Drawer 的 `extra` 槽位渲染，不反向导入 `app/layout`。顶部按钮与滑动共用同一个 `mobileListOpen` 状态，按钮的 `aria-expanded` 跟随抽屉；选中、新建或行内菜单会先收起抽屉，再沿用原有 `onSelectAgentKey` / `onClearSelection` 路由跳转。`MobileLayout` 不再对管理台强制上下分栏：智能体、技能、连接器、Registry、归档、自动化、知识库与记忆八个管理台均已统一使用 `MobileSwipeDrawer` 左侧全宽列表抽屉（详情独占整屏），不再保留旧的 28% 列表行布局。

## 连接器与工具分层

已有 Agent 在“上下文与能力”中通过 `/api/admin/agent` 的 `connectorBindings` 读取预置、声明和实际生效挂载的并集，使用 `/api/admin/connectors` 的 `tools` 展示连接器名称、说明、归属工具和能力。连接器默认收起，点击或键盘展开后显示工具名称、说明及搜索（超过 8 项），CLI、VIEW、技能和 MCP 同步状态分别解释。预置带锁且只读；未生效、等待重载、目录缺失和空列表有独立状态。切换 Agent、目录更新和页面重新可见时刷新，并忽略旧请求响应。MCP 服务按 agentKey 过滤，避免显示其他 Agent 的工具。

连接器标题提供“管理连接器”，从已安装目录搜索和选择；普通挂载卡片支持移除与撤销移除，目录缺失的自身声明仍可移除。选择仅修改表单草稿，与工具、技能一起由页面保存或创建；草稿从 `definition.connectorConfig.connectors` 初始化并写回，预置和运行中待卸载挂载不因展示进入源码。包的 builtin/readOnly/canDelete 不限制普通挂载选择，预置只读取 `connectorBindings.source=preset`。未保存增删分别标记“待保存添加／移除”，后端 active/pendingRemoval/reloadPending 独立展示；目录更新、窗口重新聚焦和恢复可见只刷新目录与运行快照，不覆盖草稿。配置账号及安装／卸载包通过面板中的连接器中心入口在新窗口打开，保留当前草稿。

自身工具区不重复展示连接器原生工具或 MCP 工具；原生归属来自目录 `nativeTools`，不按工具名前缀推断。平台预置和运行时依赖默认折叠，保留 excluded/active 与只读标识。显示分组不修改 `definition.toolConfig.tools`，保存仍仅使用自身声明，不把自动挂载写回源码。连接器包详情仍在 `/connectors` 查看；两套挂载 PUT 均由后端拒绝修改预置。

## 新建与 ZIP 导入

工具栏加号和空列表“创建智能体”统一打开专用新建弹窗。弹窗提供“ZIP 包导入”和“直接新增”两个页签，默认进入 ZIP 导入；直接新增确认后关闭弹窗并进入原有结构化创建表单，不改变 `/api/admin/agents/create` 契约。真正进入直接新增或提交 ZIP 前才执行现有未保存修改确认，取消后保留当前编辑状态。

ZIP 页签支持拖放、文件选择和更换，前端先校验 `.zip`、非空及 32 MiB 上限。页面不显示或发送 Agent ID；ID 固定由 Platform 从包内 `agent.yml` / `agent.yaml` 读取。说明区明确 ZIP 可以携带 prompt、专属 Skills、`.config`、知识文件和其他资源，且 `.config` 可能包含敏感内容，只应上传可信包。

`importAdminAgent` 以 multipart `file` 和可选 `overwrite` 调用 `POST /api/admin/agents/import`。首次提交不发送 `overwrite`；收到 409 且 `data.error.overwriteRequired=true` 时，弹出二次危险确认，说明旧 `.config`、专属 Skills 和资源将被整目录替换。确认后复用同一个 `File` 并以 `overwrite=true` 重试，取消则保留原编辑状态和已选文件。422 的文件级 diagnostics 在弹窗内展示。

导入成功后刷新 admin 列表和全局 Agent 缓存，并选中导入 Agent。`status: ready` 显示成功提示；`status: invalid` 显示警告但仍关闭弹窗、切换并保留管理台诊断，方便继续修复。覆盖不会触碰既有 chat、archive 或已经启动的 session，这些运行时边界由 Platform 保证。

## 外部引擎项目

「创建项目 → 外部 ACP」统一展示 Platform 提供的外部引擎。下拉框显示完整引擎 ID 和状态。项目中的 `acp` 是外部引擎入口标识，具体通信协议由 Platform 按插件声明选择。以下是开发版 0.1.1 的对照，所有包要求 WebClient 引擎 API 1。

| 插件 | 项目引擎 ID | Platform 引擎 API | 协议 | 宿主依赖 |
| --- | --- | --- | --- | --- |
| Codex | `zenmind-agent-codex/codex` | 2 | `acp` | codex、受管 Node 24.19.0 |
| Codex (App Server) | `zenmind-agent-codex-app-server/codex-app-server` | 3 | `codex-app-server` | codex |
| Claude | `zenmind-agent-claude/claude` | 2 | `acp` | claude、受管 Node 24.19.0 |
| Claude (Agent SDK) | `zenmind-agent-claude-sdk/claude-sdk` | 3 | `claude-sdk-stdio` | claude、受管 Node 24.19.0 |
| Kimi | `zenmind-agent-kimi/kimi` | 2 | `acp` | kimi、受管 Node 24.19.0 |
| Antigravity | `zenmind-agent-antigravity/antigravity` | 3 | `acp` | agy |

同一 CLI 的两个插件分别创建项目。切换模型不会切换引擎。当前只有 Codex (App Server) 支持运行中追加文本。它与 Claude (Agent SDK) 可按已定位的历史回答派生。标准 ACP 的派生取决于协商能力，可能仅开放末轮或不可用。以[当前会话的权限与可选项](23-对话输入-运行参数模型与访问级别.md#acp-引擎会话)为准。表中 ID 供选包核对，客户端不维护固定的产品列表。

新建项目从创建选项中读取 `acp` 类型的 `engineDirectory`。收到 `agent_engines.changed` 或实时连接恢复时，重新读取 Platform 的创建默认值，只刷新外部引擎选项。提交前再次请求 `/api/agent-engines`，按统一的 `{code,msg,data}` 响应校验所选引擎。

预选、手选与提交使用同一规则。外部类型可用且目录已就绪时，才允许选择已启用、同步完成、依赖状态为 `ready` 或 `unknown` 的引擎。目录就绪和启用标志必须为布尔值 `true`。已选引擎失效时保留选择和草稿，阻止创建，等待恢复或由用户改选。

创建请求使用 `isProject: true`、`definition.engine: "acp"` 和 `definition.runtimeConfig` 下的 `workspaceRoot`、`engineId`。省略 Native 模式、模型、知识库和工具组。已有外部引擎项目保留源码编辑入口，会话选项由对话输入区管理。

## 结构化编辑布局
右侧详情采用面向个人配置的简化形态：无详情大头部，也不展示来源路径、Key 等技术信息；五个顶部页签直接位于详情顶部，每次只展示当前配置面板。页签使用标准 tab/tabpanel 语义，支持左右方向键、Home 和 End 切换；源码编辑或不可结构化编辑时页签栏只保留右侧操作区。新建 Agent 的稳定 Key 由前端内部生成，不暴露技术字段。
- 基本属性：名称、角色、图标、模式、可见性和描述。模式使用平铺单选，可见性使用平铺多选，不需要先打开下拉框；二者与描述各占完整一行。
- 模型配置：通过统一模型菜单选择 Model Key，并按模型能力展示可用的思考强度。
- 上下文与能力：上下文标签、连接器、自身工具、技能都属于同一个区域，并各占完整一行。上下文选项使用与运行方式、可见性及交互入口一致的 260px 定宽卡片，按容器宽度自动换行，不等分填满整行。
- 高级配置包含控制、运行时配置、记忆配置、预算，以及仅在 PROXY 模式显示的代理配置。当前统一使用 JSON 文本域承载，未引入结构化规则编辑器或额外调试 API。
- 提示词：Greetings、Introductions、Wonders、`SOUL.md`、`AGENTS.md`，均占完整一行。Greetings（主标题问候语）、Introductions（输入框自我介绍）与 Wonders（推荐问题）以逐条输入框编辑，按数组回写，不裁剪数组项或改变原有字段关系；`SOUL.md`、`AGENTS.md` 保留内嵌文本域，并提供“展开编辑”按钮打开大尺寸 Markdown 文本编辑对话框。对话框与当前表单实时同步，关闭后保留编辑内容，统一通过页面保存；切换 Agent 时关闭对话框。

基本属性按原型拆为“身份信息”和“运行方式”：身份区左侧为大图标预览与按需展开的图标设置，右侧为名称、角色和描述；运行方式包含平铺模式与可见性。两组卡片使用相同的 260px 固定宽度，按容器空间自动换行，不等分或拉伸填满整行，极窄容器下允许收缩以避免横向溢出。运行方式卡片直接显示图标、名称、简短说明及单选状态；可见性卡片显示图标、名称及多选状态，说明保留在 hover 或键盘聚焦提示中。导航与 Copilot 复用现有关闭左侧栏、关闭右侧栏图标，可被调用使用节点连接图标，内部使用保留锁图标；模式组直接关联“运行方式”标题，不重复显示“模式”字段标题。其余页签保留轻量分区和完整字段关系。桌面端普通短字段按三列排列，长文本保持完整行宽；工具和技能各占完整一行。窄屏下身份区和表单切换为单列，页签保持单行并支持横向滚动。六个配置板块各自成为一张独立卡片：12px 圆角，无描边也无投影，只靠表面明度差和 12px 间隙分区。卡片表面从 `--bg-base` 派生，不使用 `--surface-soft/strong`——Desktop 宿主下发的是同色半透明白，standalone 内置的是灰阶，直接取用会让两边观感不一致；浅色取 `color-mix(--bg-base 40%, #fff)`，深色按 9% 朝 `--ink-1` 提亮。详情面板不铺底色、不画分隔线，直接透出页面背景；吸顶页签栏为毛玻璃，取 `color-mix(--bg-base 74%, transparent)` 加 `backdrop-filter: blur(14px) saturate(1.4)`（含 `-webkit-` 前缀），不支持 `backdrop-filter` 时退回不透明底色，滚动时内容从页签栏下方经过并被模糊；列表列与详情列之间同样不画竖线，源码编辑保持原底色。卡片内不再重复上方页签的分组样式，平铺选项仍使用无边框浅底，仅为选中项提供强调描边。

编辑态的操作统一收进吸顶页签栏右侧（与 Automations 一致）：源码切换与删除为紧凑图标按钮（删除带二次确认），保存为「图标 + 文字」按钮——结构化编辑显示「保存」，源码编辑显示「保存源文件」，创建态显示「创建智能体」且表单底部不再重复出现创建按钮（编辑态表单底部仅保留「取消编辑」）。页签由独立横向滚动容器承载，栏位使用不透明背景和独立层级；窄屏中当前页签自动滚入可见范围。表单级错误（保存前校验、保存/加载/删除失败）渲染为吸附在页签栏正下方的错误条（与页签栏留 8px 间距，间距条用面板底色补满以免露出滚动内容），保存前的三项校验（源文件不可结构化保存、Key 为空、名称为空）另外弹出 `message.error`，错误条被视口边界挡住时也有反馈，`position: sticky` 跟随滚动始终可见；错误条实际占位会写回容器变量，分区锚点的 `scroll-margin-top` 据此让开，跳转后标题不会被错误条遮住。源码编辑的错误仍显示在代码编辑器下方。

结构化表单或源文件发生修改后，切换智能体、进入新建、切换编辑方式以及关闭 Agent 管理弹窗都会先确认是否放弃修改；保存、成功加载其他智能体或确认重置后清除脏状态。页面刷新或关闭时也会触发浏览器原生的未保存离开提醒。

## 专属技能

已保存的目录型 Agent 可在「技能」区导入 ZIP 形式的专属技能。导入弹窗在选择文件前后都提示存放位置：ZIP 解压后的技能文件直接保存到当前 Agent 的 `skills/` 目录，导入后自动挂载，技能中心不会收录。页面不要求手填 ID，后端从 ZIP 的 `SKILL.md` frontmatter 读取 `id`（兼容旧 `key`，都没有则使用 `name`）。同 ID 的技能中心版本不会阻止导入。

目录里的专属技能自动启用，管理台直接列出。点击其右侧的 × 并确认后，平台删除技能目录。YAML 中已有的同 ID 共享引用会继续生效；原来没有共享引用时，可在「管理技能」中另行选用。

Agent 目录中 `connectors/<id>/` 的连接器也会自动挂载，在能力页标为专属。移走该目录并重载后才会解除专属挂载。

## Execute 执行测试

详情页按已保存的有效工具判断入口。`result_submit` 必须有效且未排除。弹窗接受任务说明、JSON input、输出 Schema 和可选访问级别，示例会同时替换三个输入字段并清除旧附件、引用和结果。前端检查 JSON、根类型、64 KiB 上限与附件引用，完整 Schema 由 Platform 校验。

- multipart 方式使用 `file_1` 等字段，input 用 `{"$file":"file_1"}` 引用。附件和请求一起交给 Execute。
- 已上传引用方式可复用现有 Chat，或逐个上传后保留有效 `chatId` 与 `references`。失败时保留已成功上传项。两种附件方式互斥。

`ExecuteAgentModal` 通过 HTTP `POST /api/execute` 同步请求。无 multipart 附件时发 JSON。执行中可停止并关闭，取消或卸载会中止本次请求。结果区区分成功交卷、业务失败和平台错误，已返回 `chatId` 时提供打开链接。真实模型与目标代理的长连接验收见 [手工测试](92-质量验证-手工测试用例.md#execute-先上传再执行)。

## 边界与非目标
- Agent 管理台编辑的是后端 agent 定义，不负责运行中的 query stream。
- 专属 Skill 不属于技能中心，不在技能中心页面展示、编辑或删除。
- Registry 文件编辑不在 Agent 管理台内完成。
- 模型、reasoning 和 service tier 菜单由 `features/model-config` 唯一提供，Composer 与 Agent 管理台不得维护重复 presenter。
- 前端只展示后端诊断，不自行判定 YAML 或 agent 能力是否有效。
- 本次不提供 Agent ZIP 导出、自动改名或客户端填写导入 Key。

## 相关文件
- `../src/app/pages/agents/index.tsx`
- `../src/features/agents/components/AgentConsole.tsx`
- `../src/features/agents/components/AgentEditor.tsx`
- `../src/features/agents/components/AgentCapabilitiesEditor.tsx`
- `../src/features/agents/components/AgentSourceEditor.tsx`
- `../src/features/agents/components/AgentCreateModal.tsx`
- `../src/features/agents/hooks/useAgentImport.ts`
- `../src/features/agents/lib/agentDefinition.ts`
- `../src/features/agents/lib/agentOrdering.ts`
- `../src/features/model-config/components/ModelMenuPresenter.tsx`
- `../src/features/model-config/lib/modelOptions.ts`
- `../src/shared/data/api/http.ts`
- `../src/shared/data/api/routedClient.ts`

## 对话辅助入口

手工创建、编辑、保存与对话方式并存。独立的「通过对话创建／修改」入口使用默认 Chat 智能体，仅填写需求草稿，不预选技能，不自动发送。保留原有表单、源码编辑、ZIP 导入及只读边界；连接器手工新增沿用 ZIP 导入。详见[资源对话创建与修改](01-应用基础-应用入口路由与布局壳层.md#资源对话创建与修改)。

项目创建由客户端把选中功能展开为具体 definition JSON，复用 `/api/admin/agents/create` 并传请求级 `isProject:true`；用户目录写入 `definition.runtimeConfig.workspaceRoot`，由 Platform 在写盘前校验为具体、现存且非系统根的目录。标志不持久化，普通 Agent 创建表单保留原有契约。Platform 提供 creation-defaults 与普通资源目录。Standalone 从 public/agent-creation.json 分发品牌配置；Desktop 内嵌入口通过宿主桥复用环境配置，不回退到 standalone 分组。

管理工具目录 `/api/admin/tools` 仅提供独立工具；Agent 管理详情的 `toolBindings` 同样不包含连接器所属工具，`definition` 保留原始可编辑源码，不为展示分组改写。连接器及 MCP 工具名称、说明直接取连接器管理响应 `tools`，不再与独立工具目录拼接；工具缺少 description 时显示“暂无说明”。新旧服务需配套更新。

管理详情统一读取 `GET /api/admin/agent?agentKey=...`，`connectorBindings` 为逐项数组，每项包含 id、source（preset/agent）、active，以及仅待卸载时出现的 pendingRemoval；reloadPending 位于详情顶层；能力区复用此快照，仅额外读取连接器展示目录。旧详情和挂载 GET 路径由 Platform 保留兼容，前端不再调用；挂载 PUT 路径不变。无效源码无法解析挂载时connectorBindings 可为 null，仍保留诊断与源码编辑。

管理详情与管理端创建、修改、改名响应不再返回顶层 tools，工具展示使用 toolBindings，编辑与保存使用 definition.toolConfig；使用端 /api/agent.tools 保留运行时工具 ID 数组。


## 对话入口配置

结构化表单的“对话输入”以“交互入口”标题标记开关组，各开关采用与运行方式、可见性相同的 260px 定宽卡片，按容器宽度自动换行，卡片内保留名称和简短说明。支持规划入口、Workspace 编辑入口和终端入口，对应 interactionConfig.showPlanningMode/showEditingMode/showTerminal。它们只控制入口显示，不增加运行权限。默认预览与 Platform 模板一致：默认只有 CODER 显示规划和终端入口，只有 KBASE 显示编辑入口。保存只写用户显式覆盖的字段，false 必须保留；“恢复类型默认值”删除 interactionConfig 覆盖，不把预览默认值固化进 agent.yml。


### 智能体图标与颜色

`mode` 与 `icon` 独立。管理页内置图标只有 general、coder、kbase、team、executor、proxy 六款，使用各自确认的默认静态造型；颜色可选色板、自定义或清空以继承主题。动画只用于运行中的 activity，同样按 icon.name 与 icon.color 选择轮廓与颜色。

```yaml
mode: CODER
icon:
  name: proxy
  color: "#358E8A"
```

创建草稿在尚未手动选择图标时随类型给默认值；手动选择图标后保持选择。保存后修改 mode 不覆盖已有图标。Platform 的结构化创建在缺少 icon 时将默认 name 写入 agent.yml，显式 name、color 和外部图片地址保留。旧图标名称和别名映射已下线，仅接受六个标准内置名称；未知值展示时按 mode 兜底，不恢复旧图案。结构化编辑明确保存时使用规范名称，外部图片继续支持。

普通头像由 `shared/icons/agentAppearance.ts` 解析名称和颜色，`AgentDefaultPose.tsx` 使用 `currentColor` 绘制内联 SVG。导出快照保留可选 mode/iconColor 以及子任务对应字段，旧快照仍可读取。

智能体头像下方使用随 currentColor 着色的浅椭圆落地影子，不增加整块背景或边框。名称与图标共用 data-agent-identity 悬停/聚焦区域，触发轻微歪头和眨眼，影子随抬起动作轻微收缩；离开后恢复默认静态造型，减少动态效果设置下关闭动画。

Main Chat 空态标题的头像为独立的 40px 元素，不放进名称切换按钮；名称保留点击切换，头像与正文使用文本基线协调对齐。


通用、编程、知识库和团队四类默认头像支持鼠标视线跟随：只在鼠标进入所属 data-agent-identity 矩形区域或显式 data-agent-pointer-surface 体验区（New Chat 主界面、对话舞台）后响应，不再按距离唤醒相邻图标，靠近脸部时短暂眨眼并睁圆眼，上下左右及停留触发不同眼形。团队伙伴延迟响应，小尺寸减少头部动作。鼠标离开后精确恢复各自默认造型；键盘聚焦和触屏轻触也可回应。无需新增 agent.yml 字段，继续沿用 icon.name 与 icon.color。执行型、代理型维持既有 hover 动作；运行中的 activity 不接入此跟随逻辑。

共享运行时每个 document 只安装一组指针监听并共用单个 requestAnimationFrame；几何范围在布局变化后批量读取，静止、离开、离屏、页面隐藏或减少动态效果时暂停，最后一个头像卸载后移除监听。导航栏在 data-agent-pointer-idle 区域通过错开的 22～32 秒 CSS 周期偶尔眨眼、轻微转头，不使用常驻 RAF；跟随开始时立即暂停闲置动作，离开并恢复造型后继续。New Chat 的体验区覆盖中央整块区域，包含输入框；分享导出页面显式关闭该交互，保持静态阅读。
