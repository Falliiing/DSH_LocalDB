# DSH 本地数据库插件（@dsh-external/localdb）

面向 DSH Desktop 的本地知识库与数据库插件。核心能力对标阿里云百炼的“知识库 / 数据集 / 检索问答 / 表格问数 / 数据库 MCP 接手”闭环，但不复制百炼的界面配色，也不包含任何内容审查流程。所有数据保存在本机 SQLite 与本地文件中，不依赖云端服务；从数据库 MCP 接手后，源端断开或重启 DSH 仍可离线查询与检索。

- 插件包：`@dsh-external/localdb` v1.2.2
- 宿主入口：`release/host/index.js`（单文件 ESM，仅依赖 DSH 自带 Node 与内置 `node:sqlite`，无第三方运行时依赖）
- 客户端：`release/client.js`（单文件 React 模块，按 DSH 模块加载契约注册）
- 数据目录：默认 `%LOCALAPPDATA%\DSH-LocalDB`，可用环境变量 `DSH_LOCALDB_DATA` 或配置 `dataDir` 覆盖
- 本机实测宿主：DSH Desktop `0.3.0-rc.4`（以 `C:\User\AI\DSH\resources\app.asar\package.json` 为准；Electron 44.11.5 / Node 24.22.3 / SQLite 3.54.1）

## 安装

本版已优化大列表、文档详情和任务状态查询。第一次启动时 SQLite 会按需建立查询索引，原有数据格式与存储目录保持不变。内嵌页面跟随皮肤的字体和减少动效设置。离开页面后暂停界面轮询，宿主的索引与同步任务继续运行。

本地构建先在临时目录完成，再更新 `release` 中有变化的文件。可通过 `LOCALDB_BUILD_DIR` 指定独立构建目录。

DSH Desktop 的外部插件通过 profile 依赖 link 本地发布目录并登记到 `dsh.profile.bundles`。以本机 `0.3.0-rc.4` 的默认 profile 为例：

1. 等正在运行的任务结束，再正常退出 DSH Desktop。
2. 备份 `C:\Users\Falling\.dsh\profiles\desktop\package.json`。
3. 在 `package.json` 的 `dependencies` 中加入：

   ```json
   "@dsh-external/localdb": "link:../../../Desktop/DSH_数据库/release"
   ```

4. 在 `dsh.profile.bundles` 数组末尾加入 `"@dsh-external/localdb"`（保留原有条目，不要改动 `@dsh-external/claude-code` 等现有插件）。
5. 重新启动 DSH Desktop。左侧导航出现“数据库”即安装成功，点开后通过工作台左侧导航切换 **知识库 / 数据集 / MCP / 任务**；若 DSH 提示安装/启用插件，按提示确认。

无需构建即可直接使用 `release/`；修改源码后重新执行构建与安装步骤。卸载时移除上述两处条目并重启 DSH，本地数据目录可按需保留或手动备份。

本机当前 profile 已按上述方式安装，`node_modules/@dsh-external/localdb` Junction 指向 `C:\Users\Falling\Desktop\DSH_数据库\release`。若同时启用了 Claude 桌面皮肤插件，左侧栏显示“工作台 → 知识库 / 数据集 / MCP / 任务”，见下节。

## 界面与功能

### 与 Claude 桌面皮肤插件联动（1.1.0 新增，1.2.0 改为左侧栏切换）

当 DSH 同时启用 Claude 桌面皮肤 `@dsh-external/claude-code` 的联动构建时，可在同一个窗口管理数据库。本机桌面配置直接加载 `DSH_Claudedesktop/release`。

- **左侧栏布局**：Chat 与 Code 两个模式的左侧栏都会在 Code 专属项之后、“最近会话”之前显示 **工作台** 分组，固定为 **知识库 → 数据集 → MCP → 任务** 四项（1.2.1 起 MCP 位于任务上方）；点击相应项即在皮肤壳内切换页面。
- **取消顶部页签**：皮肤内嵌模式不再显示数据库顶部横向页签，导航与高亮完全由左侧栏“工作台”承担；原生 DSH 的“数据库”面板则由插件内部左侧导航栏切换同样四个栏目。
- **内嵌渲染**：点击侧栏“知识库 / 数据集 / MCP / 任务”直接在皮肤壳内打开对应页面，不再切回 DSH 原生面板；原生入口与皮肤入口共用同一套宿主数据与任务队列。
- **跨页联动**：MCP 页“去数据集”会切到数据集页面并由侧栏“数据集”高亮；接手完成后的“去知识库 / 去任务页”留在数据库工作台内切换；在知识库详情页再次点击侧栏“知识库”会回到知识库列表；当前栏目在左侧栏保持高亮。
- **MCP 页结构**：左侧栏“MCP”项进入 MCP 页，页内保留“已有连接 / 接手导入 / 同步记录”三个二级页签，支持从外部深链到“接手导入”。
- **桥接协议（可选能力，不影响原生 DSH）**：数据库客户端在模块求值时暴露 `window.__DSH_LOCALDB__ = { version: 1, ensureStyles, DatabaseView, McpView }` 并派发 `dsh-localdb:ready`；皮肤在挂载内嵌页期间设置 `window.__DSH_LOCALDB_HOST__ = { navigate(route): true }` 接管数据库内部跳转（左侧栏/内部跳转在皮肤内同步为 `localdb-kb / localdb-dataset / localdb-task / localdb-mcp` 页面），离开页面时还原；另有 `dsh-localdb:route`、`dsh-localdb:mcp-tab`、`dsh-localdb:open-panel` 事件。
- **更新联动**。皮肤和数据库各自在自己的 `release` 目录发布。原地重新构建后，无需把客户端复制到其他工程。若更换安装来源，请确认 DSH 加载的皮肤仍有工作台入口。
- **热更新**：DSH 的 `dsh-client-hmr` 默认每 500 ms 轮询已加载插件 bundle 的 mtime/size，发布文件更新后通常会自动重建并通知前端刷新；若界面未变化，重启一次 DSH 即可加载最新客户端。

### 原生 DSH 界面：“数据库”工作台（左侧导航：知识库 / 数据集 / MCP / 任务）

- 业务空间：默认业务空间与自定义空间切换、创建、重命名、删除（删除空间会清理其知识库与数据集，默认空间不可删除）；数据按空间隔离。
- 知识库：文档 / 数据 / 图片 / 音视频四类计数与筛选、版本筛选、名称搜索、分页（每页 20）、多选批量删除、空状态与建库引导。
  - 创建弹窗：名称（必填，1–50 字，同空间唯一）、描述（必填，最多 500 字）、绑定数据集（必填，可在弹窗内就地新建）、类型/场景、分块配置、向量检索配置（TopK、阈值、融合权重 α、重排）、最多 5 个元数据字段（常量 / 文件名 / 类目 / 正则 / 关键词，支持参与检索与传给模型开关）、标签与存储位置提示。数据知识库必须绑定表格数据集。
  - 详情：文档列表与状态、上传/补充导入、索引与重建、失败重试、预览、删除；切片检索、手工新增、编辑、启停、批量启停/删除；检索测试显示原文证据、得分、耗时与调试信息；引用关系、设置保存（分段/元数据变更提示重建索引）、整库删除。
  - 数据知识库：表格导入或接手后自动重建“数据表摘要”切片（含数据集名称/说明、字段、数值概览、取值分布与样例），与精确 SQL 查询互补。
- 数据集：
  - 文件数据集：类目新建/重命名/删除、上传（单文件 ≤ 200 MB）、同名覆盖自动累加版本、标签/描述、即时文本预览、原文件读取、删除、单文件多知识库共享引用。
  - 表格数据集：CSV / TSV / XLSX 导入（替换导入与追加导入；追加校验列一致性）、多工作表取首表、表结构/行数与版本、分页预览、中文自然语言问数、结构化查询计划、只读 SQL、数据版本摘要；导入后自动刷新绑定数据知识库摘要。
  - 三步引导、类型筛选（全部/文件/表格）、搜索、创建、以及“从 MCP 拉取”多行批量入口（支持 `连接名/表名`、`连接名::资源URI`、连接名或裸表名；逐行回执）。
- 任务：索引/接手任务进度、结果、错误、取消、重试。
- 系统：数据目录、数据库/资产统计、完整备份（`localdb.sqlite` + `spaces/` + `manifest.json`）与备份列表。

### 数据库工作台“MCP”页（左侧导航最后一项）

- 已有连接：内置演示订单库（`conn_demo_orders`，10,003 行订单 + 12 行产品 + 2 份手册资源，真实 stdio MCP 协议）、自定义 stdio / Streamable HTTP 连接（含 header、环境变量、工作目录）、只读发现 DSH 已配置的 MCP 服务器（以 `dsh:<名称>` 显示）。支持检测、能力详情（工具、资源、模板、是否支持列举表/描述表/只读查询/可接手表）、编辑、启停、删除；DSH 内置连接只读展示，引导到 DSH 设置中管理。
- 接手导入：三步流程“选择连接 → 生成计划并勾选对象（数据表或资源一次只能选一类）→ 确认目标（新建/已有同类型数据集）、一次性或持续同步、全量快照或跳过已有表”。后台任务支持进度、取消、断点续传、核对源/目标行数、差异统计（新增/更新/未变/删除）与稳定摘要。
- 同步记录：来源、目标数据集、模式、状态、暂停/恢复、立即同步、失败/取消重试、断开保留本地数据集、删除记录保留数据集、事件时间线。
- 断源离线：一次性或持续同步完成后断开来，本地表、摘要与资料文件保持可查；可继续做检索、问数、编辑本地数据、重建索引与备份。

### DSH 对话工具

插件向 DSH `tools` 服务注册 5 个只读工具，模型在回答内部资料/数据问题时可以自动调用：

| 工具 | 用途 |
|---|---|
| `localdb_kb_list` | 列出当前空间知识库（类型、状态、文件/切片数、绑定数据集） |
| `localdb_search` | 跨知识库混合/关键词/向量检索，支持库名/ID、标签、TopK（1–20）过滤，返回带分值与 `chunkId` 的证据切片 |
| `localdb_evidence` | 按 `chunkId` 打开完整切片、来源文件、元数据与前后相邻切片 |
| `localdb_dataset_list` | 列出数据集与表概览（行数、列类型、绑定知识库） |
| `localdb_query_table` | 对表格数据集执行只读查询：自然语言问题、结构化计划或单条只读 SELECT，返回 SQL、规划说明与结果行（上限 500 行） |

宿主同时注册可选系统提示引导（旧版本无 `systemPrompt` 时自动忽略）。

## 支持格式与解析能力

| 类别 | 支持 | 说明 |
|---|---|---|
| 文档 | TXT、Markdown、HTML（去脚本/样式）、DOCX、PPTX、文本型 PDF | PDF 为内置基础文本层抽取，不做 OCR/版面理解；扫描件/加密/纯 CID 字体 PDF 会明确报错 |
| 表格 | CSV、TSV、XLSX（多工作表导入为多表；文件数据集预览取首表摘要） | 旧版 `.xls/.doc/.ppt` 不支持，请另存为 OOXML；CSV 自动识别逗号/制表符/分号与引号转义 |
| 图片 | PNG、JPG/JPEG、BMP、GIF 上传、存储、预览与元数据（宽高解析） | 仅文件管理与元数据，不提供图像理解或 OCR |
| 音视频 | 常见音频/视频文件上传、存储、预览与原文件下载 | 仅文件管理与元数据，不提供语音转写、抽帧或视频理解 |
| 分段 | 智能、按长度、按页、按标题、正则、符号 6 种策略；最大段长与重叠可配；中文双字 FTS + 本地哈希 n-gram 向量（384 维，`localdb-hash-ngram-v1`） | 向量是确定性本地哈希向量，不是神经 Embedding 模型 |

## 数据存储、备份与恢复

- 数据目录默认 `%LOCALAPPDATA%\DSH-LocalDB`：
  - `localdb.sqlite`：空间、数据集、知识库、切片、FTS5 全文索引、表快照、同步记录、任务、迁移元数据（格式版本 `format_version=1`）。
  - `spaces/<spaceId>/blobs/<sha256>`：文件原件与版本。
  - `backups/backup-<时间戳>/`：完整备份（SQLite `VACUUM INTO` + `spaces/` + `manifest.json`）。
  - `tmp/`：MCP 接手分页暂存（用于断点续传与核对，切换快照后清理）。
- 恢复：退出 DSH 后，将备份目录中的 `localdb.sqlite` 与 `spaces/` 复制覆盖到数据目录即可；集成测试包含独立目录恢复校验。
- 修改数据目录：设置环境变量 `DSH_LOCALDB_DATA`，或在 Cordis 插件配置中提供 `dataDir`。

## 开发与构建

```powershell
Set-Location "$HOME\Desktop\DSH_数据库"
npm.cmd run build
npm.cmd run typecheck

# 真实 DSH 宿主/客户端加载验证（使用 DSH 自带 Electron 的 Node 模式）
$env:ELECTRON_RUN_AS_NODE='1'
$env:DSH_INSTALL_DIR='C:\User\AI\DSH\resources\app.asar\dsh'
& 'C:\User\AI\DSH\DeepSeek Harness.exe' "$PWD\scripts\verify-dsh.cjs"
Remove-Item Env:ELECTRON_RUN_AS_NODE, Env:DSH_INSTALL_DIR
```

源码结构：

- `packages/host/src/`：`db.ts`（SQLite 存储/迁移/blob）、`text.ts`（解析/分段/中文 FTS/本地向量）、`core.ts`（空间/数据集/资产/任务/备份）、`kb.ts`（知识库/切片/混合检索/抽取式回答）、`tables.ts`（表快照/导入/只读 SQL/问数规划/数据知识库摘要）、`mcp.ts`（stdio + Streamable HTTP MCP 客户端与能力推断）、`mcp-ops.ts`（连接发现/探测/计划/接手/同步调度/拉取）、`engine.ts`（动作路由）、`tools.ts`（5 个对话工具）、`index.ts`（DSH Cordis 入口、HTTP 路由 `/api/localdb`、定时同步）、`demo-server.mjs`。
- `packages/client/src/`：`index.tsx`（插槽注册、兼容兜底入口与 `__DSH_LOCALDB__` 跨插件桥接）、`db-kb.tsx`、`db-data.tsx`、`mcp-page.tsx`、`kb-parts.tsx`、`ui.tsx`、`api.ts`、`routes.ts`、`styles.ts`。
- 皮肤插件侧（`C:\Users\Falling\Desktop\DSH_Claudedesktop\src`）：`components\LocalDb.tsx`（内嵌数据库页、桥接等待、错误边界、宿主导航接管）、`components\Sidebar.tsx`（“工作台”分组）、`App.tsx`（`localdb-*` 页面路由与同页重置）、`desktop.ts`（`LocalDbPage` 类型）、`actions.ts`、`components\TitleBar.tsx`、`locale.ts`、`styles\app.css`。
- `scripts/` 包含构建与 DSH 离线验证脚本。

## 已知限制与未实现范围

以下限制会影响“与百炼 100% 一致”的宣称，使用前请确认是否符合你的场景：

1. **检索向量不是神经 Embedding**：使用本地确定性字符 n-gram 哈希向量（384 维）；语义泛化明显弱于百炼的云端向量模型，同义词/跨语言召回有限，主要依赖关键词 + 双字 FTS 通道。
2. **生成式回答为本地抽取式**：`kb.answer` 从检索命中的句子中抽取拼接并附引用，不调用大模型；需要生成式总结时在 DSH 对话中通过 `localdb_search` / `localdb_evidence` 由模型组织答案。
3. **多模态理解未实现**：图片、音频、视频只做文件管理、预览与元数据，无 OCR、版面理解、语音转写（ASR）、抽帧、图像描述与视频问答；文档视觉理解/极速问答场景不具备。
4. **文档解析边界**：不支持旧版 `.doc/.xls/.ppt`；PDF 仅基础文本层且无 OCR/PDFium；复杂排版、公式、扫描件无法还原；无页码级精确坐标引用（仅切片号与原文）。
5. **没有高级知识运营能力**：无 Wiki、知识图谱/本体、应用/服务编排、草稿发布与回滚、多轮规划 Agent、模型微调、多租户权限与云端托管、阿里云百炼 OSS/飞书/钉钉/语雀/SharePoint 连接器。
6. **没有内容审查功能**：按要求不包含审核流程、敏感词过滤或审查状态。
7. **MCP 接手策略**：`replace` 与 `upsert` 当前都写入完整新快照并原子切换；`skip` 会整表跳过已有非空数据的同名表；没有“按主键保留本地未变化行 + 删除本地多余行”的精细镜像/冲突合并，也没有双向同步；接手调用源端只读查询工具，依赖其提供稳定分页且不返回 `truncated=true`。
8. **大表默认分页暂存为 JSONL**：10,003 行已实测通过；极大表受安全分页上限、源端响应上限与本地磁盘空间约束，尚无独立后台进程。
9. **历史 DSH 版本未实测**：目前只在 DSH Desktop `0.3.0-rc.4` 完成真实 Electron Node 宿主/客户端加载与界面验证；其他版本通过标准插槽、`shell.overlay` 兼容入口、防御式服务读取与 `engines` 范围声明提供兼容路径，未逐版实机通过，详见 `COMPATIBILITY.md`。
10. **界面外观**：自有中性蓝灰配色与组件样式，不复刻百炼视觉；所有 DSH 面板都依赖宿主当前插槽契约，全屏兼容兜底入口用于标准插槽不可用时接管界面。
11. **皮肤联动覆盖范围**。本次以 `DSH_Claudedesktop/release` 和数据库发布包在独立 Edge 渲染器中测试。另用本机 DSH Desktop 0.3.0-rc.4 的 Electron Node 模式验证插件加载和工具调用，未操作实际桌面会话。更换皮肤版本时请检查工作台入口。

## 兼容性与变更记录

- 兼容性矩阵、接口依赖与后续版本适配策略见 `COMPATIBILITY.md`。
- 版本变更见 `CHANGELOG.md`。
- 按验收编号整理的实现状态见 `docs/验收清单.md`。
