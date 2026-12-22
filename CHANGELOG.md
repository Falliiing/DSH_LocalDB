# 变更记录

## 2026-12-22 下拉菜单

- 空间、分页、版本、数据集、表格、分类、分段策略与元数据菜单统一使用主题色和选中标记。可输入的元数据键保留自由填写及筛选。
- 在支持自定义选择框的客户端使用原生弹层。菜单可通过方向键、回车和 Esc 操作，长标题在收起时省略、展开后换行。弹窗内按一次 Esc 仅关闭已展开的菜单。

## 2026-12-22 本地性能更新

- 数据集分页一次返回各类型数量，知识库和数据集按页统计，文档详情按行读取。新增 SQLite 查询索引，保留现有数据格式。
- 任务列表可按 ID 查询。MCP 页签只读取所需数量，隐藏界面暂停轮询，索引与同步调度保持运行。
- 在 Claude 桌面皮肤内跟随字体、主题和减少动效。重复构建保留发布目录和未变化文件。

## 1.2.2 — 2026-12-20

界面文案清理：移除各页面的引导步骤条、顶部说明副标题、侧栏底部空间/版本文字、空状态的长篇说明、搜索占位长句、弹窗说明副标题、备份恢复教程、数据格式版本标注以及 MCP 页的只读提示横幅等静态提示，保留功能按钮、字段标签、状态与错误信息。

### 变更

- `packages/client/src/db-data.tsx`、`db-kb.tsx`、`mcp-page.tsx`、`kb-parts.tsx`、`index.tsx`：删除无用提示与说明文案；空状态仅保留标题与操作按钮；空间列表仅显示知识库与数据集数量；备份弹窗仅保留实际数据。
- `packages/host/src/db.ts`：默认业务空间不再写入说明文字（已有本地数据中的旧说明在界面中不再显示）。
- 版本号：`@dsh-external/localdb` 1.2.2，皮肤保持 0.6.3。

## 1.2.1 — 2026-12-20

左侧导航顺序微调：按用户要求将 MCP 移到任务上方。皮肤左侧“工作台”与独立数据库视图内部左侧栏顺序统一为 知识库 → 数据集 → MCP → 任务；点击切换、高亮、MCP 二级页签与数据格式不变。

### 变更

- `packages/client/src/db-data.tsx`：`mainNav` 顺序调整为 知识库 / 数据集 / MCP / 任务。
- Claude 桌面皮肤 `src/components/Sidebar.tsx`（0.6.3）：工作台分组按钮顺序调整为 知识库 / 数据集 / MCP / 任务，Chat 与 Code 两个模式一致。
- 版本号：`@dsh-external/localdb` 1.2.1，`@dsh-external/claude-code` 0.6.3。
- 测试：`tests/skin-integration.mjs` 与 `tests/ui-integration.mjs` 的顺序断言同步更新为 知识库 → 数据集 → MCP → 任务。

## 1.2.0 — 2026-12-20

数据库工作台改为左侧栏切换版本：移除顶部横向页签，皮肤左侧“工作台”加入 任务 与 MCP，独立打开数据库插件时使用插件内部左侧导航栏切换 知识库 / 数据集 / 任务 / MCP。数据格式仍为 `format_version=1`，本地数据无需迁移。

### 变更

- `packages/client/src/db-data.tsx`：
  - 删除 `.ldb-main-tabs` 顶部页签；新增 `mainNav`（知识库 → 数据集 → 任务 → MCP，任务带活动数量角标）。
  - 独立模式渲染 `.ldb-sidenav` 左侧导航栏，点击切换栏目并高亮当前项，底部显示当前业务空间与版本；皮肤内嵌模式不重复渲染内部左侧栏，由皮肤侧栏接管切换。
  - MCP 仍复用 `McpPanel`（已有连接 / 接手导入 / 同步记录三个二级页签），头部保留“去数据集”、空间切换、备份与信息、刷新。
- `packages/client/src/styles.ts`：新增 `.ldb-frame.has-sidenav`、`.ldb-sidenav`、`.ldb-sidenav-item`、`.ldb-sidenav-foot` 样式及窄屏横向折叠适配。
- Claude 桌面皮肤 `src/components/Sidebar.tsx`（0.6.2）：工作台分组改为 4 项 知识库 / 数据集 / 任务 / MCP，MCP 使用 `PlugsConnectedIcon`；Chat 与 Code 两个模式一致。
- 版本号：`@dsh-external/localdb` 1.2.0（`package.json` / `package-lock.json` / 宿主 `VERSION` / MCP `clientInfo.version`），`@dsh-external/claude-code` 0.6.2。

### 测试

- `tests/client-load.mjs`：原生侧栏仍只有“数据库”一个入口；MCP 由工作台内部左侧栏承载。
- `tests/skin-integration.mjs`：两模式侧栏工作台顺序为 知识库 → 数据集 → 任务 → MCP 且四项均可高亮；内嵌页不再包含 `ldb-main-tabs`；独立 `DatabaseView` 渲染 `.ldb-sidenav` 且默认高亮知识库。
- `tests/ui-integration.mjs`：8 个 Edge headless 场景改为点击左侧工作台导航切换，断言顶部页签为空、四个栏目高亮正确、MCP 内部三个二级页签、MCP“去数据集”与详情页重置正常，控制台无错误。

## 1.1.1 — 2026-12-19

导航位置修正版本：按用户澄清“MCP 在数据库顶部横向页签里”，把 MCP 从皮肤侧栏移回数据库工作台顶部页签，侧栏“工作台”只保留 知识库 / 数据集。数据格式仍为 `format_version=1`，本地数据无需迁移。

### 变更

- 数据库客户端（`packages/client/src`）：
  - `mcp-page.tsx`：新增导出 `McpPanel`（已有连接 / 接手导入 / 同步记录），`McpApp` 改为复用 `McpPanel` 的独立壳，用于兼容原生 `main:localdb.mcp` 或旧兜底；`SyncTab` 增加 `reloadKey` 支持父级刷新同步记录。
  - `db-data.tsx`：`DatabaseApp` 的 `tab` 扩展为 `kb | dataset | task | mcp`；无论原生还是内嵌模式都渲染顶部 `.ldb-main-tabs`：**知识库 → 数据集 → 任务 → MCP**（MCP 为第 4 项）；标题、图标、副标题随当前页签切换；内嵌模式去掉头部单独的“任务”按钮；MCP 页签渲染 `<McpPanel>` 并保留头部“去数据集”。
  - `db-data.tsx` / `routes.ts`：`applyRoute` 支持 `mcp-tab` 与 `{ view: 'db-tab', tab: 'mcp' }`，收到 `mcp-tab` 时延迟派发 `dsh-localdb:mcp-tab`；内嵌模式点击顶部页签与“去数据集”统一经 `navigateDatabase` 通知皮肤宿主同步页面与侧栏高亮（知识库 ↔ `localdb-kb`、数据集 ↔ `localdb-dataset`、任务 ↔ `localdb-task`、MCP ↔ `localdb-mcp`）。
  - `index.tsx`：移除 `sidebar.panellist` 的 `localdb.mcp` 注册，原生 DSH 侧栏只保留“数据库”（`localdb.home`，order 55）；`main:localdb.mcp` 保留兼容；`embeddedView` 支持 `mcp`。
- Claude 桌面皮肤（`C:\Users\Falling\Desktop\DSH_Claudedesktop`）：
  - `Sidebar.tsx`：Chat / Code 两模式侧栏“工作台”分组只保留 **知识库 → 数据集**，移除 MCP 项与对应图标导入。
  - `LocalDb.tsx`：`LocalDbView` 增加 `mcp`，`localdb-mcp` 页面与其它 `localdb-*` 页面统一渲染 `<DatabaseView embeddedView=... />`，不再单独渲染 `McpView`。
- 构建与同步：localdb 重新构建 `release/`；皮肤重新 `node build-plugin.mjs` + `node scripts/bundle.mjs`，并把 `DSH_Claudedesktop\release\client.js` 复制到 profile 实际加载目录 `C:\Users\Falling\Desktop\DSH_Claude\release\client.js`，三份 `client.js` SHA256 一致。

### 测试

- `tests/client-load.mjs`：更新为断言 4 个注册项（`main:localdb.home`、`main:localdb.mcp`、`sidebar.panellist:localdb.home`、`shell.overlay:localdb.compat-entry`），且不存在 `sidebar.panellist:localdb.mcp`。
- `tests/skin-integration.mjs`：断言两模式侧栏为“工作台 → 知识库 → 数据集”且分组内无 MCP；内嵌页顶部含 知识库 / 数据集 / 任务 / MCP 四页签与正确高亮；MCP 页含三个二级页签。
- `tests/ui-integration.mjs`：更新为 8 个 Edge headless 场景（新增 Code 模式 MCP 页签），断言侧栏两项、顶部四页签、各页签激活态、MCP / 任务无侧栏高亮、MCP“去数据集”后侧栏高亮“数据集”、知识库详情再点侧栏回列表；`UI_SHOTS=1` 重新生成截图。
- 同步更新 `docs\screenshots\` 为更正后的布局截图（`tests\ui-integration.mjs` + `UI_SHOTS=1` 输出）。

### 修复 / 验证边界

- 修复内嵌模式下直接改内部 tab 导致点“去数据集”后侧栏仍高亮“知识库”的问题（改为统一走 `navigateDatabase`）。
- 真实 DSH Desktop 窗口的皮肤侧栏 GUI 截图复核本轮仍未完成（桌面自动化会话被取消，未强绕）；验证依据为真实皮肤源码 + 真实 localdb 发布包在 Edge headless 中的 8 场景联调与 Node SSR 测试。

## 1.1.0 — 2026-12-19

与 Claude 桌面皮肤插件 `@dsh-external/claude-code` 联动的版本。数据格式保持 `format_version=1`，1.0.0 的本地数据无需迁移。

### 新增

- 跨插件 UI 桥接（数据库客户端 `packages/client/src/index.tsx`、`routes.ts`）：
  - 模块求值时暴露 `window.__DSH_LOCALDB__ = { version: 1, ensureStyles, DatabaseView, McpView }` 并派发 `dsh-localdb:ready`；`DatabaseView` 支持 `initialRoute` 与 `embeddedView: 'kb' | 'dataset' | 'task'`。
  - 新增可选宿主导航接管 `window.__DSH_LOCALDB_HOST__.navigate(route)`：`navigateDatabase` / `navigateMcpTab` 在切换 DSH 原生面板前先询问宿主，返回 `true` 即不再调用 `layout.selectPanel`，避免皮肤壳被原生面板切换隐藏。
  - 补全 `initialRoute` 待处理路由清空与 `dsh-localdb:mcp-tab` 深链；内嵌视图隐藏重复的数据库总 Tab 栏，标题随栏目显示“知识库 / 数据集 / 任务”，头部保留空间选择、空间管理、备份与信息、刷新并增加“任务”入口；MCP 页文案改为中性描述，跨页按钮改为“去数据集”。
- Claude 桌面皮肤侧改造（`C:\Users\Falling\Desktop\DSH_Claudedesktop`）：
  - 新增 `src/components/LocalDb.tsx`：`LocalDbPane` 等待桥接、挂载内嵌视图、错误边界、接管内部跳转并映射为 `localdb-kb | localdb-dataset | localdb-task | localdb-mcp` 页面。
  - `Sidebar.tsx` 在 Chat / Code 两个模式的公共主导航末尾、“最近会话”之前新增“工作台”分组，固定顺序 **知识库 → 数据集 → MCP**，MCP 位于数据集正下方。
  - `App.tsx` 增加 `localdb-*` 页面渲染与 `openLocalDb` 同页重挂载（修复在知识库详情再点侧栏“知识库”无反应）；`onKeyDown` 对 `.ldb-root` 内事件直接返回且不拦截，保证数据库弹窗 Escape 正常关闭。
  - `desktop.ts` 新增 `LocalDbPage` 与 `isLocalDbPage`；`actions.ts` 新增 `openLocalDb`；`TitleBar.tsx` 与 `locale.ts`（中/英）补充知识库、数据集、任务、MCP 标题与桥接缺失/错误文案；`styles/app.css` 新增工作台分组与内嵌容器样式。
  - 构建产物 `DSH_Claudedesktop\release\client.js` 已覆盖同步到 profile 实际加载目录 `DSH_Claude\release\client.js`（两者 SHA256 一致）。修改前皮肤原文件备份在 `backups\skin-integration-20261219\`。
- 测试：
  - `tests/skin-integration.mjs`：编译真实皮肤源码 + 加载真实 `release/client.js` 做 Node SSR，覆盖两模式侧栏顺序、当前页高亮、路由映射、内嵌知识库/数据集/任务/MCP 页与缺失桥接占位。
  - `tests/ui-integration.mjs`：Edge headless 真实浏览器 + mock `/api/localdb`，覆盖 Chat/Code 两模式“工作台 → 知识库 → 数据集 → MCP”、MCP 紧跟数据集、内嵌隐藏 `.ldb-tabs`、MCP“去数据集”在皮肤内跳转、知识库详情再点侧栏回列表；`UI_SHOTS=1` 时输出截图。两个测试支持 `DSH_CLAUDE_SKIN` 覆盖皮肤源码目录。

### 修复

- 内嵌页面头部 `.ldb-header-actions` 在较窄内容区（皮肤侧栏占宽后）会把刷新按钮挤到第二行；增加 `flex-shrink: 0` 并允许左侧标题区收缩，刷新按钮恢复与“去数据集”同一行。
- 1.0.0 文档中的宿主版本误记为 `0.3.0-rc.1`；核实 `C:\User\AI\DSH\resources\app.asar\package.json` 实际为 `0.3.0-rc.4`，并在该安装上重跑 `scripts/verify-dsh.cjs` 通过。
- 发布版本号更新为 `1.1.0`（`package.json`、`package-lock.json`、宿主 `VERSION`、MCP `clientInfo.version`）。

### 已知限制 / 验证边界

- 运行中的 DSH Desktop 通过 `dsh-client-hmr`（默认 500 ms 轮询 bundle mtime/ctime/size）热加载已更新插件，通常无需重启；若界面未更新，重启 DSH 即可。
- 本轮未在真实 DSH 窗口内对皮肤侧栏做 GUI 截图复核（桌面自动化会话被取消，且未强行重启用户正在运行的 DSH）；验证依据为真实皮肤源码 + 真实 localdb 发布包在 Edge headless 中的 7 个场景联调与 Node SSR 测试。
- 若重新安装或升级原版 `@dsh-external/claude-code`，会覆盖 `DSH_Claude\release\client.js` 中的联动改造，需要重新应用 `DSH_Claudedesktop` 的源码改动并构建同步。
- 历史/未来 DSH 版本仍未逐版实机验证，详见 `COMPATIBILITY.md`。

## 1.0.0 — 2026-12-19

首个可安装、可运行的本地数据库插件版本。

### 新增

- 宿主（TypeScript + esbuild 单文件 ESM，依赖 DSH 内置 Node `node:sqlite`，无第三方运行时依赖）：
  - SQLite WAL 数据层与迁移：空间、数据集、类目、文件资产与版本、表快照与版本、知识库、切片与 FTS5 中文双字索引、384 维本地哈希 n-gram 向量、任务队列、MCP 来源、接手计划、同步记录与事件。
  - 文本解析：TXT/MD/HTML/DOCX/PPTX/文本型 PDF、CSV/TSV/XLSX（多工作表）。6 种分段策略。
  - 知识库：文档/数据/图片/音视频类型、元数据字段（常量/文件名/类目/正则/关键词）、混合检索（关键词 + 向量加权融合与轻量重排）、阈值/标签/元数据过滤、本地抽取式回答与引用、切片增删改/启停/批量处理。
  - 表格：替换/追加导入、XLSX 多表、表版本与摘要、结构化计划、自然语言问数（含中英文状态值同义映射、筛选参数绑定）、单条只读 SQL 白名单与数据集作用域校验（拦截写操作、多语句、`sqlite_master`、PRAGMA、ATTACH 等）。
  - 数据知识库：按表自动重建摘要切片（数据集名称/说明、字段、行数、数值概览、取值分布与样例）。
  - MCP：stdio 与 Streamable HTTP 客户端、能力推断与归一化、内置演示订单库（10,003 行订单 + 12 行产品 + 2 份手册资源）、自定义连接管理、DSH MCP 只读发现、计划生成、表/资源接手、持续同步调度、暂停/恢复/立即同步/一键同步全部默认数据集、断开保留本地数据集、失败保留旧快照、取消断点续传、源/目标计数与差异摘要、`dataset.pull` 多行批量拉取与逐行回执。
  - HTTP 路由 `/api/localdb`：health、JSON action、原始二进制上传（`asset.upload` / `table.upload`，≤ 200 MB）、`asset.file` 下载与安全头（`nosniff`、CSP sandbox、安全 Content-Disposition）。
  - 5 个 DSH 对话工具：`localdb_kb_list`、`localdb_search`、`localdb_evidence`、`localdb_dataset_list`、`localdb_query_table`，附可选系统提示引导。
  - 完整备份（`VACUUM INTO` + blob + manifest）与备份列表。
- 客户端（React 19，单文件 `release/client.js`）：
  - 侧栏“数据库”（order 55）与“MCP”（order 56，紧邻其下），标准 `sidebar.panellist`/`main` 插槽注册与 `shell.overlay` 兼容兜底入口。
  - 数据库工作台：空间切换、知识库列表/创建/详情/文档/切片/检索测试/引用/设置、数据集列表/创建/文件类目树与预览/表格预览与问数/SQL/接手与同步记录、任务队列、系统信息与备份、从 MCP 拉取弹窗。
  - MCP 工作台：已有连接（检测/能力/编辑/启停/删除）、接手导入三步向导（连接→计划勾选→目标与模式）、同步记录（暂停/恢复/立即同步/断开/删除/事件时间线）。
- 资源与文档：`icon.svg`、`locale/zh.json`、`locale/en.json`、`README.md`、`COMPATIBILITY.md`、`CHANGELOG.md`、`docs/验收清单.md`。
- 测试：`tests/run.mjs`（10 组集成测试）、`tests/smoke.mjs`、`tests/client-load.mjs`、`scripts/verify-dsh.cjs`（真实 DSH Electron Node 模式宿主与客户端加载验证）、`tests/fixtures/fixture-mcp.mjs`（可变慢分页 stdio MCP 夹具）。

### 修复（开发期发现）

- `tools.ts`：移除 DSH 工具 JSON Schema 不支持的 `minimum`/`maximum`，改为 `oneOf`、`additionalProperties: false` 与合法子集，真实 DSH 工具注册与执行通过。
- `kb.ts`：`deleteKbInternal` 中参数数组未展开传给 `ldb.run`，导致删除知识库/空间报 `Unknown named parameter '0'`；已改为单值参数并纳入测试。
- `mcp-ops.ts`：`datasetPull` 对 `连接名/表名` 的 `right` 切片错误（切掉表名前两个字符）；修正为从分隔符之后切片，并兼容连接名“（MCP）”后缀与裸表名目录匹配。
- `tables.ts`：问数规划支持中英文状态值同义映射（如问题“已完成订单”匹配数据值 `completed`）；数据知识库摘要补充数据集名称与说明。
- `core.ts`：`assetPreview` 对尚未索引的文件按需解析并缓存文本，上传后可立即预览。
- `locale`：改为 DSH 要求的 `meta.title` / `meta.description` 嵌套结构。
- `package.json`：`test:dsh` 脚本路径统一为 `scripts/verify-dsh.cjs`，补充 `test:client`、`test:smoke` 脚本与 `CHANGELOG.md` 发布文件项。

### 已知限制

- 本地向量为哈希 n-gram 向量而非神经 Embedding；回答为本地抽取式而非生成式大模型。
- 图片/音视频仅文件与元数据管理，无 OCR、ASR、图像/视频理解；PDF 仅基础文本层；不支持旧 `.doc/.xls/.ppt`。
- 无 Wiki、知识图谱、应用编排、模型微调、云端托管、百炼外部连接器与内容审查流程；不复制百炼外观配色。
- MCP 接手为全量快照替换/跳过已有表，无精细增量镜像或冲突合并；依赖源端只读分页工具且返回未截断。
- 除本机安装包（实际版本 `0.3.0-rc.4`，当时文档误记为 `0.3.0-rc.1`）外，其他历史/未来版本未逐版实机验证，详见 `COMPATIBILITY.md`。
