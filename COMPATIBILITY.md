# 兼容性与版本适配说明

本文件区分“已实测”“按接口契约设计兼容”“未实测/未确认”三类情况，不把静态推断写成实机通过。

> 2026-12-22 联动验证通过。当前桌面配置直接指向 `DSH_Claudedesktop/release`（皮肤 0.6.4）和 `DSH_数据库/release`（数据库 1.2.2）。历史记录中的 `DSH_Claude` 路径和旧版测试命令只适用于当时的环境。当前构建与离线验证命令见 README。

> 最新布局（1.2.2，2026-12-20）：数据库工作台改为左侧栏切换，移除顶部页签；皮肤左侧“工作台”导航与独立数据库视图 `.ldb-sidenav` 左侧导航栏顺序统一为 知识库 → 数据集 → MCP → 任务（1.2.1 按要求将 MCP 移到任务上方）。1.2.2 清理了引导步骤、说明副标题、空状态长文案、弹窗说明、只读提示横幅等静态界面提示。下文 1.1.x 记录中出现的“顶部第 4 个页签”等描述为历史版本行为，已由 1.2.0 起各版本取代。

## 1. 实测矩阵

| 宿主构建 | 平台 | 实测范围 | 结果 |
|---|---|---|---|
| DSH Desktop `0.3.0-rc.4`（本机安装 `C:\User\AI\DSH\DeepSeek Harness.exe`；以 `resources\app.asar\package.json` 为准；Electron 44.11.5 / Node 24.22.3 / SQLite 3.54.1） | win32 x64 | `scripts/verify-dsh.cjs` 在真实 DSH Electron Node 模式与 DSH Cordis 服务中：加载发布包、校验清单/locale/icon/导出、挂载插件、注册并执行 5 个工具（`assertObjectJsonSchema` / `assertSupportedJsonSchema` 均通过）、HTTP 路由 `/api/localdb` 的 health、JSON action、raw 上传、`asset.file` 下载与安全头、文档索引/检索/回答、表格上传与自然语言问数、只读 SQL 越权拦截、卸载清理；使用 DSH 自带 `@deepseek-ai/dsh-client-ui-react/client`（React 19.3.1）与 chunks 加载 `release/client.js` 并取得模块导出 | 通过（1.1.0 在 `rc.4` 重跑） |
| DSH Desktop `0.3.0-rc.4` | win32 x64 | `tests/run.mjs` 直接挂载 `release/host/index.js`：空间、文件/类目/版本、DOCX/PPTX/PDF/HTML/MD/XLSX 解析、知识库/切片/混合检索/回答、表格导入与问数、10,003 行 MCP 接手、资源接手建库、暂停/一键同步/断源离线查询、自定义 stdio MCP、源表变化重同步、失败保留旧快照并重试、取消任务后断点续传、连接删除保留数据集、`dataset.pull`、备份恢复与重开持久化 | 通过（10 组） |
| DSH Desktop `0.3.0-rc.4` | win32 x64 | 用户 profile 安装：`package.json` 依赖 `link:../../../Desktop/DSH_数据库/release`、`dsh.profile.bundles` 追加 `@dsh-external/localdb`、`node_modules/@dsh-external/localdb` Junction 指向 release（备份为 `package.json.bak-localdb-20261219`）。上一轮在运行中的 DSH Desktop 原生界面实测：左侧导航显示“数据库”与紧邻其下的“MCP”；两个面板均可打开渲染；MCP“检测连接”返回“检测通过：4 个工具、2 个资源，协议 2025-06-18”，接手计划展示 orders（9 列、10,003 行、主键 order_id）、products（5 列、12 行、主键 product_id）与 2 个资源。本轮保持 profile 安装不变并重建了发布包 | 通过（原生入口） |
| DSH Desktop `0.3.0-rc.4` + Claude 桌面皮肤 `@dsh-external/claude-code`（`C:\Users\Falling\Desktop\DSH_Claudedesktop`；profile 实际加载 `C:\Users\Falling\Desktop\DSH_Claude\release\client.js`） | win32 x64 | 1.1.1 皮肤联动与导航修正：`tests/skin-integration.mjs` 编译真实皮肤 TypeScript 源码并加载真实 `release/client.js` 做 Node SSR；`tests/ui-integration.mjs` 用 Edge headless 真实浏览器 + mock `/api/localdb` 跑完 8 个场景：Chat/Code 两模式侧栏“工作台 → 知识库 → 数据集”（无 MCP 单项）、内容区顶部页签“知识库 / 数据集 / 任务 / MCP”（MCP 为第 4 项）、知识库/数据集/MCP/任务页签渲染与高亮、Code 模式 MCP 页签可打开、MCP“去数据集”在皮肤内切到数据集页且侧栏数据集高亮、知识库详情再点侧栏“知识库”回到列表、跨插件宿主导航桥接生效 | 通过（真实组件/真实浏览器联调）。运行中的真实 DSH 窗口本轮未做皮肤侧栏 GUI 截图复核（桌面自动化会话被取消），且未强行重启用户 DSH |
| 历史候选版本（0.0.1 至 0.2.3 各 alpha/rc，共 57 个候选编号，见技术方案第七节） | 未逐一取得可安装分发包 | 仅核对公开文档/接口演进线索；未逐版安装，未核实各构建的服务器连通性 | 未测，不声明通过 |

说明：

- 1.0.0 文档曾把本机安装包记为 `0.3.0-rc.1`，1.1.0 核实 `app.asar/package.json` 实际版本为 `0.3.0-rc.4`，本表已更正。
- 1.1.0 曾把 MCP 放进皮肤侧栏“工作台”第三项；1.1.1 按用户澄清改为：侧栏“工作台”只保留 知识库 / 数据集，MCP 位于数据库工作台顶部页签第 4 项（知识库 → 数据集 → 任务 → MCP），原生 DSH 侧栏也只保留“数据库”一个入口。
- 按技术方案，版本支持只排除“确认无法连接 DSH 服务器”的构建。本机无法离线验证其余版本的服务器连通性，因此本交付不声称“全部历史版本已验证”；`engines.dsh: ">=0.1.0"` 是兼容声明，不是逐版通过证明。
- 运行中的 DSH 通过内置 `@deepseek-ai/dsh-client-hmr` 每 500 ms 轮询已加载插件 bundle 的 mtime/ctime/size，发布文件更新后会自动发布 rebuilt 事件并通知前端；因此通常无需重启即可加载新 `client.js`。若界面未更新，重启一次 DSH 即可。

## 2. 接口依赖与兼容设计

### 宿主侧

- 插件导出：`name = '@dsh-external/localdb'`、`inject = ['tools']`、`apply(ctx, config)`，符合 Cordis 插件装载方式；`release/cordis.patch.yml` 声明入口与默认配置。
- 必需服务：`tools.register`（5 个对话工具的 schema 仅使用 DSH 工具注册表支持的子集：`type/oneOf/properties/required/additionalProperties/items/enum/const` 与 annotations，不使用 `minimum/maximum` 等不支持的校验关键字）。
- 可选服务（缺失时降级而不阻止加载）：
  - `connection.fetch.register({ path: '/api/localdb', methods: ['GET','POST'], requestBody: 'buffered', fetch })`：界面与宿主通信路由。缺少该服务的极旧版本仍可加载插件和调用对话工具，但数据库/MCP 图形界面无法连接宿主；本机 `0.3.0-rc.4` 已实测该接口。
  - `systemPrompt.context`：可选知识库使用引导，缺失时忽略。
  - `mcpManager` / `mcp` 服务：只读发现 DSH 已配置的 MCP 服务器；缺失时仍可使用内置演示连接和自定义 stdio / Streamable HTTP 连接。
  - `layout.selectPanel`：客户端通过 `ctx.get('layout') ?? ctx.layout` 防御式读取，失败时先写 pending 路由并派发 `dsh-localdb:open-panel` 事件由兼容入口接管。
- 运行时：必须存在内置 `node:sqlite`（Node >= 22.5，含 `DatabaseSync`）；DSH Desktop `0.3.0-rc.4` 实测 Node 24.22.3 / SQLite 3.54.1 / FTS5 可用。若历史版本的 DSH 内置 Node 低于 22.5，宿主初始化会记录错误并停用本插件；这类版本需升级桌面端或在有兼容 Node 的宿主中运行，本包不捆绑外部 SQLite 二进制。

### 客户端侧

- 模块注册：`window.__ModuleLoader__.load({ id: '@dsh-external/localdb', factory(require) { ... } })`；仅把 `react` 作为宿主外部依赖，由 DSH 的 `@deepseek-ai/dsh-client-ui-react` 提供（本机 `0.3.0-rc.4` 为 React 19.3.1，已实测加载）。
- 标准插槽：
  - `sidebar.panellist`（list slot）：仅 `localdb.home`（order 55，label“数据库”）；MCP 不再占左侧导航单项，而是数据库工作台顶部第 4 个页签。仅返回 SVG 图标组件，由宿主渲染行按钮。
  - `main`（keyed slot）：`localdb.home` 与 `localdb.mcp`。`localdb.home` 的 `DatabaseApp` 内置“知识库 / 数据集 / 任务 / MCP”四个顶部页签（`.ldb-main-tabs`），MCP 页签复用 `McpPanel`（已有连接 / 接手导入 / 同步记录三个二级页签）；`localdb.mcp` 独立面板保留用于兼容旧深链或兜底。
- 兼容入口：注册 `shell.overlay` 的 `localdb.compat-entry`（order 80）。延迟约 2.4 秒检测标准 `main` 插槽是否已注册；若未注册（旧版插槽名/字段差异或注册失败），显示“本地数据库”悬浮按钮与自渲染全屏面板，内部复用 `DatabaseApp` / `McpApp` 并处理 `dsh-localdb:open-panel` 事件；若标准入口正常则返回 `null`，不干扰标准界面。
- 如果未来 DSH 修改 `slots.entriesOfSlot` / `entries` 的条目结构、`shell.overlay` 或模块加载器协议，兼容入口可能需要随版本更新；数据层使用独立 SQLite 格式版本（`format_version=1`），不会因界面适配变化而迁移丢失数据。
- **跨插件 UI 桥接（1.1.0 引入，1.1.1 完善，向后兼容的可选能力）**：
  - 数据库客户端在模块求值时安装 `window.__DSH_LOCALDB__ = { version: 1, ensureStyles, DatabaseView, McpView }` 并派发 `dsh-localdb:ready`；`DatabaseView` 接受 `initialRoute` 与 `embeddedView: 'kb' | 'dataset' | 'task' | 'mcp'`，`McpView` 无参数（保留兼容，皮肤内嵌页统一用 `DatabaseView`）。没有其他插件消费时该全局对象不会影响原生面板。
  - `routes.ts` 的 `navigateDatabase(route)` / `navigateMcpTab(tab)` 在切换 DSH 原生面板前先询问 `window.__DSH_LOCALDB_HOST__.navigate(route)`；宿主返回 `true` 即视为已接管，不再调用 `layout.selectPanel`（皮肤壳 `hidden={!visible || !!panel}` 依赖这一点，否则整个皮肤会被隐藏）。
  - 皮肤在内嵌页挂载期间设置 `window.__DSH_LOCALDB_HOST__`，把数据库内部跳转映射到皮肤的 `localdb-kb` / `localdb-dataset` / `localdb-task` / `localdb-mcp` 页面，离开时清理或还原；皮肤侧还监听 `dsh-localdb:ready`、派发 `dsh-localdb:mcp-tab` 完成 MCP 二级页签深链。
  - 数据库工作台顶部页签点击时，内嵌模式下通过 `navigateDatabase` 同步切换皮肤页面：知识库 ↔ `localdb-kb`（侧栏知识库高亮）、数据集 ↔ `localdb-dataset`（侧栏数据集高亮）、任务 ↔ `localdb-task`、MCP ↔ `localdb-mcp`（后两者无侧栏单项，侧栏不高亮）。

### 与 Claude 桌面皮肤插件联动

- 皮肤源码目录：`C:\Users\Falling\Desktop\DSH_Claudedesktop`（包 `@dsh-external/claude-code` v0.6.0）。profile 中 `node_modules/@dsh-external/claude-code` 是 Junction，实际指向 `C:\Users\Falling\Desktop\DSH_Claude\release`，因此构建后必须同步覆盖该目录的 `client.js`（与 `DSH_Claudedesktop\release\client.js` SHA256 保持一致）。
- 侧栏：Chat、Code 两个模式均在 Code 专属项之后、“最近会话”之前渲染 `.nav-group`“工作台”，固定为 知识库 → 数据集 两项。点击调用 `openLocalDb('localdb-kb' | 'localdb-dataset')`；当前页再次点击会递增 `localDbNonce` 重新挂载，回到该栏目列表。
- 顶部页签：`DatabaseApp` 始终渲染 `.ldb-main-tabs`：知识库 → 数据集 → 任务 → MCP。内嵌模式不再隐藏页签；MCP 页签下由 `McpPanel` 渲染“已有连接 / 接手导入 / 同步记录”三个二级页签（`.ldb-sub-tabs`），头部保留空间选择、空间切换、“去数据集”、备份与信息、刷新。
- 内嵌视图：`LocalDbPane` 等待 `__DSH_LOCALDB__` 桥接（400 ms 轮询 + `dsh-localdb:ready`），用错误边界包裹，所有 `localdb-*` 页面统一渲染 `<DatabaseView embeddedView=... />`；MCP 页签的“去数据集”调用 `navigateDatabase({ view: 'db-tab', tab: 'dataset' })` 切回数据集页面。
- 键盘：皮肤全局 `onKeyDown` 对 `.ldb-root` 内事件直接返回且不调用 `stopPropagation`，避免阻断 localdb 弹窗挂在 `window` 上的 Escape 关闭监听。
- 覆盖风险：若通过 DSH 插件市场更新、重装或替换 `@dsh-external/claude-code`，`DSH_Claude\release\client.js` 会被原版覆盖，皮肤侧栏会回到原样而不再显示“工作台”；数据库插件的原生入口与桥接对象仍存在。重新把 `DSH_Claudedesktop` 的改动构建并同步到 profile 实际加载目录即可恢复。
- 修改前皮肤文件备份：`C:\Users\Falling\Desktop\DSH_数据库\backups\skin-integration-20261219\`（1.1.0 改动前）与 `backups\mcp-tab-20261219\`（1.1.1 导航修正前）。

### 数据与升级

- 数据默认位于 `%LOCALAPPDATA%\DSH-LocalDB`，与插件安装目录分离；重新安装、升级插件或回退插件版本不会删除数据。
- `meta.format_version=1` 记录数据格式；备份目录含 `localdb.sqlite`、`spaces/` 与 `manifest.json`，可在同版本或未来兼容版本恢复。
- 未来 DSH 发布时建议顺序：先在隔离 profile 运行 `scripts/verify-dsh.cjs` → 再运行 `tests/run.mjs` → 运行 `tests/skin-integration.mjs` 与 `tests/ui-integration.mjs` → 最后在真实 DSH 界面回归安装/侧栏/上传/检索/接手/断源查询。若公开扩展点不足以支持某项要求，应在发布说明中列明受影响版本与缺失项。

## 3. 已验证的兼容性修复

- DSH 工具 JSON Schema 校验不支持 `minimum`/`maximum` 与空 schema：已改为支持的子集（`oneOf`、`additionalProperties: false`、`enum` 等），并由真实 DSH `ctx.tools.execute` 验证 5 个工具全部通过。
- 客户端 locale 文件采用 DSH 的嵌套格式 `{ "meta": { "title", "description" } }`，已通过发布包导出解析。
- `deleteKbInternal` 参数未展开、`datasetPull` 斜杠分隔切片错误、中文问数与英文状态值映射、未索引文件即时预览等问题已修复并纳入 `tests/run.mjs` 回归。
- 1.1.0 皮肤联动：`navigateDatabase` 在皮肤接管时不再调用 `layout.selectPanel` 导致皮肤隐藏；知识库详情再点侧栏“知识库”通过 `localDbNonce` 重挂载回列表；`onKeyDown` 放行 `.ldb-root` 内事件保证弹窗 Escape 可用；内嵌头部 `.ldb-header-actions` 增加 `flex-shrink: 0`，修复按钮被挤换行。
- 1.1.1 导航修正：MCP 由侧栏第三项改为数据库工作台顶部第 4 个页签（知识库 → 数据集 → 任务 → MCP）；`McpApp` 拆出可复用的 `McpPanel` 供 `DatabaseApp` 的 MCP 页签渲染；原生 `sidebar.panellist` 移除 `localdb.mcp` 单项，只保留“数据库”；内嵌模式不再隐藏 `.ldb-tabs`；顶部页签点击与 MCP“去数据集”通过 `navigateDatabase` 同步皮肤页面与侧栏高亮；`SyncTab` 支持 `reloadKey` 以便刷新按钮同步刷新同步记录。
- 1.1.1 发布包版本号更新为 `1.1.1`（`package.json`、`package-lock.json`、宿主 `VERSION`、MCP `clientInfo.version` 同步），数据格式仍为 `format_version=1`，1.0.0 / 1.1.0 创建的本地数据可直接沿用。