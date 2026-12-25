# 连接器管理台

## 页面与接口
设置菜单统一显示“连接器”，主路由为 `/connectors` 和 `/connectors/:connectorId`，旧 `/mcp-servers` 路由保留为页面入口别名。详情使用安装包 id；页面壳负责路由与查询参数适配，领域实现归 `src/features/connectors/`。

- `GET /api/admin/connectors` 读取 `data.connectors[]` 中的清单、CLI/MCP/bin/skills 标识和各 MCP 组件同步状态。
- 连接器工具摘要由 `GET /api/admin/connectors` 的 `tools` 字段一并返回（包含原生连接器固定所属工具和各已挂载 MCP 实例快照），不再请求 `/api/admin/tools`；MCP 工具按每个组件的完整 `serverKey` 精确归属，工具名称优先使用 `mcpToolName`，不重复展示内部调用 key，超过 8 个工具时提供名称与描述搜索（详见文末「管理工具归属」）。
- `GET /api/admin/connectors/detail?id=...&file=...` 读取已存在的 connector.json、mcp.json、cli.json。
- `GET /api/admin/connectors/skills?id=...` 读取指定原包的技能名称、描述、版本、触发词、文档相对路径、大小和更新时间。
- `GET /api/admin/connectors/skills/detail?id=...&skillId=...` 读取包内指定技能的上述元数据及完整 SKILL.md、sha256；不使用技能中心或运行时的 Skill 接口。
- `PUT /api/admin/connectors/detail` 提交 id、file、content 和必填 baseSha256，完整包校验和 reload 由后端负责。
- `POST /api/admin/connectors/import` 使用 multipart 的 `file` 上传 ZIP，需要覆盖时额外提交 `overwrite=true`；成功读取 `data.id/name/version/installed/authMode`。
- `GET /api/admin/connectors/auth?id=...` 恢复或轮询当前授权状态；`POST` 同地址异步开始登录，`DELETE` 同地址退出并清除此部署的连接器凭据。
- `POST /api/admin/connectors/auth/cancel?id=...` 仅取消当前登录，不等同于退出账号。
- `PUT /api/admin/connectors/auth?id=...` 仅以 `{credentials}` 提交 `token-schema.json` 声明的私有字段；不修改连接器包定义。
- `GET /api/connectors/connection?id=...` 读取独立的配置完成、认证、CLI 准备与就绪状态。`POST /api/admin/connectors/prepare?id=...` 明确准备 CLI；GET 不执行安装、登录或远端探测。
- `POST /api/connectors/connect?id=...` 明确确认 delegated 或 oneid 连接；`POST /api/connectors/check?id=...` 手工验证当前连接及待验证候选。
- `POST /api/admin/connectors/check?id=...` 按已保存的连接器包检查各组件，返回 `connectorId`、`authMode` 和 `checks[]`。仅在用户点击详情页的「检查」时调用。

旧 MCP Registry YAML 接口与前端实现已移除。页面支持外部连接器 ZIP 导入与删除确认；`builtin` 或 `readOnly` 标记的内置包仅可查看和复制配置，不能保存或通过 ZIP 覆盖。

## 展示与编辑
列表按名称、id、技能和组件 serverKey 搜索。搜索框复用 /registries 的 SearchFilterBar，输入框右侧筛选菜单提供全部、MCP、CLI、VIEW；非全部筛选时高亮入口。组件筛选依据 hasMcp/hasCli/hasView，同一混合包可以出现在多种筛选结果中。管理列表和详情页签旁使用目录返回的 iconUrl 展示品牌图标；缺失、HTTP 失败或图片解码失败时回退 hub。图标通过带鉴权的 HTTP Blob 请求读取 /api/connectors/icon，不把凭据放在 URL，也不把 SVG 插入 DOM；URL 随版本变化后重新加载，切换或卸载时取消请求并释放 Blob URL。connector.json 的 icon 包内路径由表单编辑保留，也可在 JSON 源码中修改。

移动端 /mobile/connectors 复用同一页面，但列表收进左侧全宽抽屉：页面标题栏右侧显示当前连接器（或未归属工具）图标、名称与切换图标，点它或从非输入区域右滑打开，左滑关闭；选中连接器或未归属工具后抽屉自动收起。长按列表行或点行尾「更多」用底部动作面板展示置顶、通过对话编辑、删除；底部面板与列表抽屉互不影响，Esc/遮罩先关面板。触屏下行尾「更多」常驻，列表行预留按钮宽度，避免遮挡版本号和类型标签；移动端详情页签栏只保留保存按钮（图标），刷新和检查收进行尾「更多操作」按钮，点击用底部动作面板展示；页签文字保留并压缩间距保持同排。文件树不涉及。桌面端保留内嵌可调宽列表与 hover 才显现的「更多」按钮。

列表不显示 ID：首行名称与版本两端对齐，底行左侧显示授权状态或同步失败，右侧显示 CLI/MCP 类型。行尾提供与其它列表一致的「更多操作」：按钮只在 hover、键盘聚焦或菜单展开时叠加显现，点击或右键行内任意位置打开同一份菜单（置顶、通过对话编辑、删除），按钮显现时淡出被覆盖的版本号与类型标签，行内文字位置保持不变。目录加载完成后对需要查询授权的模式逐项异步检查，首次显示“检查中”；no_auth 直接显示“无需配置”，不请求认证接口；检查失败时明确提示并保留上次已知状态。布局参考技能管理台，以标题和间距分组，减少嵌套边框。

详情分为“概览 / 配置 / 技能（数量）”。概览保留基本信息与账号授权，配置展示 CLI/bin 说明、MCP 组件、工具及同步状态；CLI 的 init/versionCheck/登录声明不会由配置编辑页面执行，包内可执行文件可以随 ZIP 导入。

MCP 组件分别展示 unmounted/pending/syncing/ready/unavailable/disabled、工具数、同步时间和诊断。未挂载组件提示挂载到 Agent 后同步；unavailable 且存在工具时标记上次成功快照；ready 且 toolCount 为零时明确表示远端返回零工具。serverKey 使用后端返回的完整值，不根据 id 前缀猜测归属。

详情不再重复渲染名称、ID、描述头部。“概览”的基本信息是 connector.json 的唯一编辑入口，支持名称、版本、描述表单和完整 JSON 源码；主类型、ID 与认证声明也在这里展示。“配置”只展示包实际包含的 cli.json、mcp.json 或 view.json。仅有一个组件文件时不重复展示文件选择按钮。原生工具由 Platform 按连接器 ID 注册。电脑控制等纯原生连接器直接在概览展示工具，保留技能入口，不显示空配置页或请求 native.json。概览与配置由当前文件统一驱动，切换被未保存确认阻止时不会产生标签与编辑文件错位。

基本信息顶部按 ID、主类型、认证方式排列三个只读 Input；下一行展示名称和版本，描述独占一行。内置或只读连接器的全部字段保持只读，外部连接器保留名称、版本和描述的编辑与保存能力。

MCP 支持每个组件的完整 HTTP URL、stdio 命令与参数、毫秒超时。HTTP URL 不追加隐式 /mcp。JSON 源码可编辑完整定义，包括 CLI、认证声明、环境变量、请求头和 platform 高级字段；表单修改保留其他组件及未展示字段。

所有 JSON 配置源码统一复用 Monaco CodeEditor，包括 connector.json、cli.json、mcp.json 与 view.json。支持 JSON 高亮、行号、折叠和查找，跟随页面主题；内置配置及保存期间只读，仍可查看和复制。编辑器模型按连接器 ID 和配置文件隔离。

表单与源码共用一份草稿。切换文件、离开页面和重新加载时保护未保存修改；保存冲突（409）保留草稿与原始哈希，提示用户复制修改后重新加载并合并。校验或保存失败同样保留草稿。后端是包配置合法性的最终校验方。

## Composer 中的 Agent 挂载

目录读取、挂载读取和开关写入统一经 `routedClient` 选择传输。Platform 复用现有主 WebSocket（Desktop 经 Frame Port/Broker），Gateway 未支持这些 WS 路由时静态使用 HTTP。WS 失败不回退 HTTP、不自动重放写入。目录不进入 server-state 缓存，打开菜单、收到目录更新、窗口重新聚焦及恢复可见时重新读取。挂载状态复用独立的当前智能体详情 `currentAgent` 和详情缓存，不新增挂载 GET。开启前通过 HTTP `GET /api/connectors/connection?id=...` 重查单项配置。管理目录、认证和图标沿用各自 HTTP 路径。

WS `/api/agent` 返回 tools/skills/connectors ID 数组；WS `/api/connectors` 使用可选 `{agentKey}` 读取目录和状态；WS `/api/agents/connectors` 使用 `{agentKey,connectorId,enabled}` 更新单项。Platform 保留旧挂载 GET/WS 读取兼容，WebClient 不再调用。只要出现 connectorId 或 enabled 就按写请求校验，包括 `enabled:false`、null 和不完整写入；响应仍为原有精简 DTO。

“+ → 连接器”使用 `GET /api/connectors?agentKey=<key>` 读取精简候选目录，条目返回 `id`、`name`、`availability`、指定 Agent 时的 `active`，以及可选的 `description`、`iconUrl`、`mutuallyExclusiveWith` 和 `mcp[]`。`availability.state` 为 `ready`、`pending`、`unavailable` 或 `unknown`，`reason` 提供具体原因。`mcp[]` 保留 agentKey/serverKey/status/toolCount，只含当前发布版本中启用的组件，每个组件最多一条。禁用组件与旧 Run 保留的版本可在管理目录查看。搜索仅匹配 ID、名称和说明。默认预置由 Platform 的全局与 mode 配置决定，并从候选和普通挂载 ID 中排除。非预置 builtin 仍可选择，包只读不限制普通挂载开关。

开关只读取 `/api/agent.connectors` 的已保存非预置 ID。`PUT /api/agents/connectors` 提交 `{agentKey,connectorId,enabled}`，响应为 `{agentKey,connectorIds,reloadPending}`。连接器已勾选但 `active:false` 时显示挂载待生效。账号断开或授权失效时保留已保存挂载和图标入口，并在弹层中用红字提示重新连接。关闭开关只修改当前 Agent 的挂载，共享账号授权由连接器中心管理。Composer 不请求管理端目录或认证详情。

开启前按 ID 读取最新连接快照。OneID 首次挂载复用宿主身份，Platform 返回已授权且用户未主动断开时可直接开启。其他需配置账号的连接器继续检查 `configured`，并兼容旧内置委托认证。关闭已有挂载可直接提交。排序与互斥检查继续使用完整的已保存挂载。目录状态来自本地授权、准备及 MCP 同步快照，读取不会执行 CLI 或探测上游，状态未确认单独显示。

保存期间使 Agent 详情缓存与在途可用性检查失效，显示加载并禁止重复切换，成功后使用响应中的配置；失败保留诊断并重新读取源配置，避免网络中断后误报状态。初始配置加载失败时不假设所有连接器关闭，提供重试。切换 Agent 或关闭面板后忽略旧响应。

`/agents/:agentKey` 的能力区复用 `/api/admin/agent` 的 connectorBindings，再读取 `/api/admin/connectors` 展示预置、声明及当前生效挂载；后台目录更新、窗口重新聚焦和恢复可见时重读管理详情以校准运行快照。连接器默认折叠，展开查看其工具和 CLI/VIEW/技能能力，原生工具用 nativeTools 归属、MCP 服务按当前 agentKey 隔离；不重复出现在自身工具区。“管理连接器”和卡片移除只编辑 `definition.connectorConfig.connectors` 对应的表单草稿，统一随 Agent 创建／保存提交，不调用单项挂载 PUT。预置带锁；builtin/readOnly 包的普通挂载仍可选择。待保存增删与后端等待重载分开展示，后台刷新不覆盖草稿；安装、卸载及账号连接通过新窗口进入连接器中心。管理“发起对话”仍使用管理详情投影的完整 activeConnectorIds，确认生效后导航。两套挂载 PUT 均拒绝预置修改（403 preset_connector_readonly），预置运行时工具和技能仍正常挂载。

## 账号授权
现有详情页概览中的“账号授权”区域按目录返回的 `authMode` 决定交互：`none` 直接显示“无需配置”，不请求认证接口；`self/oauth/mcp` 查询统一状态 API；`self` 表示由连接器处理认证，受管 CLI 沿用统一登录流程，服务端返回 `delegated` 时显示“由连接器管理”，引导按技能说明操作，不提供登录或退出按钮。`oneid` 查询并展示 Desktop SSO 状态，提供 Desktop 登录说明并自动更新状态，不调用连接器登录、取消或退出接口。`token` 使用独立私有凭据弹窗，字段仅来自目录返回的 `tokenSchema`（包内 `token-schema.json`）；实际值不进入 connector.json、cli.json、mcp.json 或对话草稿。前端不根据连接器 id 分支，不执行 CLI 或安装命令；实际认证声明、依赖准备、OAuth 发现及凭据保管均由后端从 cli.json/mcp.json 和清单解释。

列表与详情共用页面内的授权观察器，进入目录后自动读取 `self/oauth/mcp/oneid` 的连接器状态，展示 no_auth/not_required/delegated/setup_required/unauthorized/preparing/pending/authorized/failed/canceled。`authMode: none` 不查询授权接口；状态里的 `no_auth` 是状态值，不是清单取值。`token` 读取真实凭据状态，但不调用交互登录接口；配置完成和认证可用性不能由认证模式推定。preparing/pending 每次响应后等待 2 秒再检查；网络错误退避至 5 秒，401/403/404/405 停止自动重试并展示身份、权限或版本诊断。请求 20 秒超时后可通过列表刷新重试。sessionId 为空及 expiresAt 的零时间不会误判过期；有效期限到达时禁止打开旧链接，显示过期和重试入口。重试仍活动的过期会话会先取消，再发起新登录。

MCP 点击登录后自动打开授权页面：普通浏览器在点击时预留空白页并断开 opener，授权地址就绪后导航；Desktop 直接将最终地址交给系统浏览器，内嵌授权沿用宿主桥。不因轮询或恢复已有会话重复打开。只接受无用户名密码的显式 HTTP(S) URL，保留“重新打开授权页面”入口供窗口关闭或浏览器拦截后使用；失败或离开页面时关闭尚未导航的空白页。页面仅在后端返回 authorized 后显示成功，扫码、打开链接或时间到达均不代表授权完成。

操作使用同步请求锁避免重复提交；取消或退出会使旧轮询结果失效。切换条目、筛选和页签时复用同一观察器，不清空已知状态，也不额外创建详情查询。离开整个管理台或连接器从目录移除时才取消排队及进行中的请求、清理定时器，不向后端发送取消或退出。所有授权请求使用现有 Platform API 身份客户端和 `{code,msg,data}`，设置 `cache: no-store`，仅在当前页面内保留会话，不进入通用查询缓存、localStorage、sessionStorage 或导出。

状态 API 保持现有同步 HTTP 请求/响应契约，异步调度由 WebClient 完成，目录加载不等待授权检查。后台最多并发 2 个状态请求，为当前选中连接器另预留 1 个名额；排队时间不计入网络超时。切换条目或点击列表刷新立即重查，同一连接器已有请求时合并，不重复发送。已有状态在重查期间保留。普通状态检查完成后间隔 30 秒刷新，隐藏页面暂停后台检查，重新可见时只刷新已过期结果；登录进行中沿用上述快速轮询与错误退避。首次观察已授权状态不会为每个连接器重复刷新目录。概览账号授权区不提供手动“重新检查状态”按钮，统一使用自动状态观察和列表刷新；私有凭据弹窗中的主动验证操作保留。

授权变化后刷新目录、详情中的 MCP 元数据和工具快照，不重载配置草稿。登录成功与 MCP tools/list 同步就绪分别展示。账号授权按部署共享，退出前需在页面内确认影响范围。OAuth/MCP 回调要求浏览器与 Platform 在同一台机器，当前不支持远程浏览器回调。联调需要运行带上述接口的 Platform 版本及有效平台身份，旧服务需要更新并重启；真实扫码或账号确认由用户完成。

## 技能详情
进入技能页时按连接器 ID 加载独立技能列表，自动选择第一项，也可切换技能查看描述、版本、触发词、文档相对路径和更新时间。SKILL.md 提供 Markdown 说明预览和完整源码，只读展示不执行脚本、不编辑包内容。页签数量来自连接器目录；无技能、加载失败和重试有独立状态。

技能页固定顶部页签，连接器列表、技能列表、技能详情各自独立滚动，滚动到底部不会带动外层页面。窄窗口按可用空间分区排列；切换技能时详情回到顶部。技能区不再保留自动导入说明和常驻刷新按钮，加载失败时仍提供重试。

打开技能页不丢弃概览或配置草稿，返回原文件无需再次加载。切换连接器、技能或重试时忽略旧响应，避免同名技能串包。技能版本或名称集合变化会刷新技能列表，也可重新进入技能页加载内容。

## ZIP 导入
目录工具栏使用“+”弹出菜单，选择「导入连接器」打开导入，选择「通过对话创建」打开创建对话，保留“导入”的悬停提示和无障碍名称，支持选择或拖入单个 ZIP 文件。前端检查 ZIP 扩展名、非空和 64 MiB 上传上限；完整包结构、解压大小、路径安全和 manifest 校验交由后端。ZIP 可以直接包含 connector.json，也可以使用与包 id 一致的单层目录，按需携带 cli.json、mcp.json、bin 和 skills。

首次上传不覆盖已安装包。仅当后端返回 `409 connector_exists` 时展示覆盖警告，用户再次点击“确认覆盖导入”后才发送 `overwrite=true`；更换文件清除覆盖状态。413 显示服务器大小限制提示，内置包覆盖错误显示只读说明，其他错误展示后端诊断并保留所选文件。

存在未保存配置时，导入前确认丢弃；取消或请求失败保留原草稿。上传期间禁止重复提交、关闭弹窗、切换连接器和保存配置。成功后刷新目录、清除搜索筛选并选中返回的 id；目录刷新失败单独展示加载错误，不把已完成安装报告为导入失败。

ZIP 和 MCP 地址导入只安装连接器。弹窗不查询智能体列表，导入成功后不发起挂载。需要挂载时使用智能体管理或对话中的连接器选择入口。

## MCP 地址导入

导入弹窗支持 ZIP 安装包与 MCP 地址切换。MCP 方式填写完整 HTTP(S) 地址，并显式选择 MCP 标准授权（默认）、企业 SSO（OneID）、Token/API Key/账号密码或无需认证；认证语义由 Platform 决定。标准授权仅支持 HTTPS 或本机 HTTP，导入后在概览中登录；无需认证用于不要求平台登录的服务。URL 保存在可查看的连接器配置中，输入只在弹窗内存中保留，关闭或成功后清空。

请求通过 direct HTTP `POST /api/admin/connectors/import-mcp` 发送 `{mcpUrl,name,id?,description?,iconPng?,iconPreset?,authMode,tokenAuth?,headerName?,requestModelProof?}`，不进入 WS/data-request 调试帧或查询缓存，不自动重放写入。地址在客户端做基本格式检查，完整校验归 Platform。导入支持 mcp、none、oneid 与 token，不提供 self；OneID 使用 Desktop 企业身份且仅允许 HTTPS 默认端口。tokenAuth 支持 bearer（缺省）、header（需 headerName）与 basic；Platform 生成凭据表单与请求头模板，导入后在概览配置 Token、API Key 或 HTTP Basic 账号密码，导入请求不含凭据值。名称必填（最多 128 字符），导入先填写 URL，优先从路径中的服务段（如 `/mcp/flowCenter`、`/flowCenter/mcp`，跳过版本号、通用端点名、纯数字与 UUID/长哈希，查询参数不参与）自动填充连接器名称，并归一化为小写连字符标识；无有效路径标识时回退到站点域名（本机与回环地址使用 local 加端口）及非默认端口。名称可以是中文，中文路径无法转为 ASCII 标识时标识回退至域名。用户手动修改名称或标识后，后续 URL 编辑不覆盖已手动修改的字段。界面仅保留字段与操作，移除标识规则、图标大小和底部常驻说明，输入无效或上传失败时显示错误；连接器标识格式无效时在输入框下标红报错，可归一化为合法小写标识时提供一键修复按钮。名称与目录标识在保存时去除首尾空白，描述选填（最多 2000 字符）。图标可选内置 hub/database/terminal/code/folder/search/bolt/build，或上传最多 32 KiB 的 PNG；两者互斥，随包保存至 assets/icon.svg 或 assets/icon.png，使用既有图标接口回读。同一 URL 可使用不同标识分别导入，目录标识相同则拒绝覆盖；已有目录不自动改名；`409 connector_exists` 提示编辑已有连接器，不出现 ZIP 的覆盖操作。成功、失败、草稿保护和刷新行为复用 ZIP 导入流程；导入成功不代表远端可用或已完成授权。

## 请求模型证明

「导入连接器 → MCP 地址」和「配置 → mcp.json」均提供组件级「请求模型证明」开关。新导入默认关闭，开启后随地址提交 `requestModelProof: true`，写入 `mcpServers.main.requestModelProof`。配置页按组件分别读写，内置包只读。开关控制直接 MCP 工具的默认取证行为。未收到证明时仍可调用，服务端可独立拒绝。

需要为个别工具指定例外时，在「JSON 源码」中编辑组件的 `tools` 数组。下例默认请求证明，排除 `context_get`。也可以关闭组件开关，只为指定工具写入 `requestModelProof: true`。

```json
{
  "mcpServers": {
    "main": {
      "type": "streamableHttp",
      "url": "https://example.com/mcp",
      "requestModelProof": true,
      "tools": [{ "name": "context_get", "requestModelProof": false }]
    }
  }
}
```

表单切换开关保留工具覆盖、其他组件及原有的 `platform.tools`。单个工具如有 `requires_model_proof: true` 强制要求，缺证时平台始终拒绝出站。

## 删除连接器

错误展示保留 HTTP 响应中的业务错误码、原因和占用名单。已知错误码映射为具体处理建议；未知错误不默认建议稍后重试，详情展示脱敏后的后端原因。HTTP 兜底状态文本不得覆盖响应中的真实原因。


外部连接器的概览和配置页操作区提供“删除连接器”，内置、只读或 `canDelete:false` 的条目不显示。确认窗口列出名称与 id，说明会移除安装包、组件、技能，以及该连接器的全部本地授权和 CLI 依赖、配置、缓存与数据；重新导入后需重新准备和登录，原状态无法恢复。存在草稿时在同一次确认中提示丢弃未保存修改。清理由 Platform 统一执行，前端不另行退出登录或操作状态文件。

确认后调用 `DELETE /api/admin/connectors/detail?id=<id>`。操作期间禁止重复删除、配置保存、导入与切换目标。确认删除后后端自动解除 `agent.yml` 中的静态连接器挂载并删除包；仅当活动 Run、子任务、终端或运行租约仍占用时返回 409 `connector_in_use`，此时 `data.error.agentKeys` 用于提示相关 Agent 并等待对应 Run/Terminal 结束（详见文末「删除与自动解除挂载」）。取消或失败保留当前选择、配置草稿和原 hash。成功后移除列表项、清理草稿、返回连接器列表并刷新目录与置顶；删除最后一项显示空态。后续刷新失败单独报告，过期目录响应不能把已删除项加回。

`500 connector_cleanup_pending` 表示安装包已卸载但本地状态尚未清理完；页面顶层保留目标与脱敏诊断，即使目录已移除该连接器仍提供“重试清理”，直接重复同一 DELETE，不再次确认或发起登录。清理完成前禁用新的删除，重试失败保留入口，成功后刷新并显示原删除成功提示；其他连接器的配置草稿不受影响。

## 实时刷新
首次加载、手工刷新和保存后刷新目录与工具快照；订阅 `catalog.updated(reason=connectors|config)` 并在页面可见时每 5 秒轮询兜底。后台刷新不重载编辑内容；列表与详情均忽略过期请求结果，防止切换连接器后的迟到响应覆盖当前配置。

## 主要代码
- `src/app/pages/connectors/index.tsx`
- `src/features/connectors/components/ConnectorsConsole.tsx`
- `src/features/connectors/components/ConnectorConfigEditor.tsx`
- `src/features/connectors/components/ConnectorComponents.tsx`
- `src/features/connectors/components/ConnectorSkills.tsx`
- `src/features/connectors/components/ConnectorImportModal.tsx`
- `src/features/connectors/components/ConnectorAuthPanel.tsx`
- `src/features/connectors/components/ConnectorAuthObserver.tsx`
- `src/features/connectors/hooks/useConnectorsRuntime.ts`
- `src/features/connectors/hooks/useConnectorImport.ts`
- `src/features/connectors/hooks/useConnectorAuth.ts`
- `src/features/connectors/hooks/useConnectorSkills.ts`
- `src/features/connectors/lib/connectorAuth.ts`
- `src/features/connectors/lib/connectorAuthChecks.ts`
- `src/shared/data/api/dto/connectors.ts`
- `src/shared/data/api/requests/connectors.ts`

## VIEW

连接器主类型增加 `view`，组件摘要提供 `hasView/views`，管理台可筛选 VIEW、查看 key/renderer/usage 并编辑 `view.json`。可与 MCP/CLI 同包，复用原 ZIP 导入与 hash 并发保存。渲染接入见 [VIEW连接器](46-交互容器-VIEW连接器.md)。

## 连接器中心置顶

设置入口与独立页面标题统一使用“连接器中心”。每个连接器名称右侧支持独立的置顶按钮，未置顶时悬停或键盘聚焦显示灰色小图标，已置顶时常显主题正文色。按钮透明、无独立列宽；置顶不切换选中项，不修改配置、授权或编辑草稿。内置只读连接器也可以置顶。

使用 `GET /api/connectors/order` 和 `PUT /api/connectors/order` 的 `{id,pinned}` 保存到平台 `runtime/connectors-center/order.json`；平台 WebSocket 同路径支持读取与单项更新。偏好按用户区分、跨 Agent 共享，与技能置顶彼此独立。前端仅保留内存缓存，打开页面、手工刷新和窗口重新聚焦时重新读取；保存成功后才排序，失败保留现有顺序并提供重试。

## 连接器内嵌授权

Platform 从 `connector.json.authBrowser` 固定会话展示策略，start/status 的 `authBrowser` 为唯一运行时事实源；省略保持 system。WebClient 不读取 CLI 配置。只有当前观察器发起或显式继续的授权会话展示弹窗，列表后台检查不自动弹窗。

Standalone 使用 sandbox 模态 iframe；Desktop 使用独立 v1 Connector Auth Browser bridge，通过 connectorId/sessionId 请求宿主重新校验会话并打开隔离 WebView。缺失 bridge 或嵌入失败不降级外部浏览器。授权成功只依据 Platform 状态。用户关闭弹窗通过带 sessionId 的取消接口取消当前会话；页面卸载只关闭展示与观察，不注销凭据。

## 对话辅助入口

手工创建、编辑、保存与对话方式并存。独立的「通过对话创建／修改」入口使用默认 Chat 智能体，仅填写需求草稿，不预选技能，不自动发送。保留原有表单、源码编辑、ZIP 导入及只读边界；连接器手工新增支持 ZIP 或 MCP 地址导入。详见[资源对话创建与修改](01-应用基础-应用入口路由与布局壳层.md#资源对话创建与修改)。


## 认证模式与主动检查

`connector.json.authMode` 必须显式声明。Platform 将 `oneid-token` 归一为 `oneid`，将 `oauth` 归一为 `mcp`。

| 模式 | 语义与界面行为 |
| --- | --- |
| none | 无需认证，显示“无需配置”，不轮询账号状态、不提供登录或断开认证按钮，可主动检查 MCP 服务 |
| self | 认证由连接器 Skill / CLI / SDK 管理；受管 CLI 支持登录，delegated 不显示登录退出 |
| token | 依据 `tokenSchema` 的私有凭据弹窗配置，读取 configured/authorized/pending_verification |
| oneid | 使用 Desktop SSO，连接器内不提供登录退出 |
| mcp | MCP OAuth 授权 |

私有凭据弹窗只读取 `tokenSchema` 的字段声明（key、label、type，默认 password）；仅 text 字段使用声明的默认值，password 不预填。值只留在当前弹窗内存，取消、成功、切换连接器、离开组件时清空或丢弃；schema 缺失不引导用户把凭据写入包 JSON。请求使用现有身份 HTTP 客户端、no-store 和禁止自动重放，不进入 data-request/WS 调试帧、server-state 缓存、浏览器存储或 URL。错误只显示本地化通用说明，不能保留或渲染可能回显凭据的后端原始原因；无法确认保存结果时清空输入并要求先检查服务端状态，再由用户决定新一次写入。CLI 类型保存前同样先确认准备就绪。

概览中的私有凭据入口采用“重新绑定”：先确认清单能够生成有效凭据表单，缺少字段定义时禁止清理；用户确认清理影响后，通过现有退出授权接口清除当前连接器的活动凭据、待验证凭据及验证状态，成功后才打开新的凭据表单。认证状态为未登录或失败时也不能推定旧凭据已不存在，因此仍执行同一清理步骤。清理保留连接器安装包和 Agent 挂载配置，但重新绑定完成前使用此账号的调用不可用。取消确认不发请求；清理失败或响应无法确认时停留在原面板，不打开表单、不自动重放清理。成功清理同步移除本页旧的待验证/结果未知标记，离页或切换连接器后迟到结果不能打开表单。该流程仅用于 token 模式，不改变 OAuth、受管 CLI、委托认证、无需认证或 Desktop SSO 的交互。

### 连接器详情的检查

桌面在页签栏点击「检查」，移动端从「更多操作」打开。页面通过 `POST /api/admin/connectors/check?id=…` 只提交包 ID，平台按已保存的配置检查，无需新建 Chat。草稿须保存后再检查。结果仅留在当前详情，切换包或离开详情时中止请求并丢弃迟到结果。页面按组件显示检查状态、失败阶段、HTTP 状态码和本地化原因，丢弃服务端原文。账号授权状态和后台工具同步快照不能代替本次协议检查。

- 启用的 Streamable HTTP 或 stdio MCP 组件分别检查服务连接或进程启动、当前认证、协议初始化与工具列表，显示本次获取的工具数，不调用业务工具。禁用组件显示「未检查」。OneID 由平台读取当前桌面身份，要求已确认连接或存在相同版本的有效挂载，用户主动断开后需重新连接。MCP OAuth 缺少授权时仅执行授权发现，发现通过后须先授权再检查。
- OneID、受管 self 和 Token CLI 按声明运行 `cli.json.status`，未声明时核对本地配置、准备状态和适用的凭据状态。检查不会执行安装、登录或 `versionCheck`。Token 仍沿用平台的候选凭据验证流程。禁用部分组件时可检查其他已启用的组件，部分结果不会替换原凭据。
- VIEW 校验定义、本地资源及远程模板请求头的凭据引用，不请求远程模板或执行动作。原生工具只核对本机注册信息。

页面核对包 ID、认证模式、能力类型和组件标识的唯一性，不按挂载数量推断组件数。WebClient 与 Platform 同批发布。详情检查只调用管理接口，任何失败（包括 404 和 405）均不重放。私有凭据弹窗使用 `/api/connectors/check` 复核 Token。纯本地检查在明细及汇总中显示「本地校验通过」，不代表远端服务可用。

### 管理工具归属

`GET /api/admin/connectors` 每项新增 `tools: ToolSummary[]`，包含原生连接器固定所属工具和该连接器各已挂载 MCP 实例的工具快照；MCP 工具保留 `serverKey/mcpToolName`，使用 `mcp[].agentKey` 隔离当前 Agent。`label/description` 从注册定义读取并按现有查看者语言规则解析，隐藏翻译表不回传。`catalogVisible:false` 不阻止所属连接器内展示，但不开放无归属的内部工具。前端连接器列表与详情不再请求 `/api/admin/tools`；该接口只用于独立工具配置，排除原生连接器工具与 MCP 工具。工具详情缺失不在前端硬编码补全。`bash/file_read` 等通用依赖不因被连接器使用而变成连接器所属工具。


### 删除与自动解除挂载

连接器目录的 `mountedAgentCount` 表示已保存挂载的智能体数量。删除确认框简短展示数量，确认后由 Platform 自动移除 agent.yml 中该连接器的挂载并删除包。活动 Run、子任务、终端或保留的运行租约仍占用时返回 409 `connector_in_use`；前端显示删除失败，不主动终止运行。确认期间新增运行同样由提交时校验拒绝。内置包与全局／mode 预置挂载继续受保护。删除完成或请求失败后使 Agent 详情缓存失效，避免继续使用旧挂载投影。

连接器目录列表仅展示图标、名称、版本、认证状态与组件类型，不展示 description；描述仍保留在详情。缺省图标使用随主题变色的细线连接符和浅色圆角底，包内图标沿用资源文件。

MCP 预选图标使用专门绘制的彩色 SVG（联结、数据晶格、执行脉冲、棱镜、知识花瓣、探索轨道、灵感星芒、服务矩阵），源码位于 features/connectors/assets/mcp-icons；选择器与 Platform 包内 SVG 保持一致。已有 preset ID 保持稳定，图稿更新不自动改写既有连接器包。

通过对话编辑使用 Desktop 提供的 Chat 默认配置，或独立 WebClient 中用户保存的普通 Agent 选择。
