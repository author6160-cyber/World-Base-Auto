# Task T-009 执行汇报（Round 1 · v6.15.0）

- **状态**：`READY_FOR_REVIEW`
- **版本**：`6.15.0`（`manifest.json` / `ext/editor.js` / `script/编辑器.src.js` 已同步构建）
- **基线**：`dev @ 69d2f1e`

## 改动文件清单
- `script/src/00-header.js`：`VERSION` 升至 `'6.15.0'`。
- `ext/build-ext.mjs`：`EDITOR_MODULES` 在 `'08-maint.js'` 后注册 `'08b-graph-export.js'`。
- `script/src/08b-graph-export.js`（新建）：
  - **分视角关系图谱**：`buildGraphData` / `renderGraphSvg` / `renderGeoTreeGraphHtml` / `openGraphSheet` / `paintGraphSheet`，严格按 `role` / `org` / `relic` / `geo` 四视角隔离（不混画 8 类），确定性单圈/双同心圆布局（≤48 核心节点），支持关键词筛选、点选节点摘要/定位编辑/切换强注。
  - **编年史阅读 & 导出 MD**：`storyChronicleToMarkdown` / `openChronicleSheet` / `paintChronicleSheet`，支持阅读视图与 Markdown 原文切换、附带当前场景与展开总览子卷、复制与保存 `.md`。
  - **标准 ST 世界书导出**：`baseToStLorebook` / `openLorebookExportSheet` / `paintLorebookExportSheet`，完整映射 ST 条目字段、`key`/`constant`/`sticky`/`disable` 及可选 `【信息边界】` / `【前情编年史】`。
  - **前传编年史序列化与导入**：`exportChroniclePortable` / `importChronicleAsPrequel`，导入强制 `legacy: true`、`childIds: []`、`eventIds: []`（不因空楼/删楼失效），合并模式按归一化正文去重。
- `script/src/08-maint.js`：`curHeadHtml` 在「合并」旁新增 `图谱`（`data-sjda-graphopen="1"`）。
- `script/src/07-ui-pages.js`：`storySummaryCardHtml` 卡头在「清空」左侧新增 `阅读/导出`（`data-sjda-chronicle="1"`），未新增 `.sjda-pfcard`。
- `script/src/11-sheets-export.js`：
  - `exportInc.chronicle = false`（默认关）；`buildExportText` 勾选时附顶层 `前传编年史`；`doExport` 增勾选框与 `导出 ST 世界书` 底栏按钮；`openSettingsSheet` 增 `导出标准 ST 世界书` 入口行。
  - `parseImportEx` 提取 `extra.prequel`；`applyImportExtra` 在替换/合并两模式均调用 `importChronicleAsPrequel`；`doImportCommit` 预览与提示补充前传卷数。
  - 注册全部新增 `input` / `change` / `SHEET_ACTIONS` / `PANEL_ACTIONS` 事件委托（`graphopen`/`graphview`/`gnode`/`gforce`/`graphq`、`chronicle`/`chrnmode`/`chrnopt`/`chrncopy`/`chrnsave`、`explorebook`/`loreopt`/`lorecopy`/`loresave`、`tpldiff`/`tpldiffsel`/`tpldiffok`），`chrncopy`/`lorecopy` 仅调用一次 `copyText`。
- `script/src/13-templates-boot.js`：实现 `diffBaseToTemplate` / `applyTemplateIncrementalSync` / `openTplDiffSheet` / `tplDiffToggleAll` / `tplDiffCommit`，并在 `doTemplates` 每套 v2 基础模板新增 `增量同步…`（绝不删除模板既有条目，更新保留原 ID，重映射 `parent` 与 `secrets[].knowIds`，保留模板名、默认状态与用户绑定）。
- `script/src/09-panel.css`：新增图谱画布/节点详情/地理树/编年史卡片/模板 Diff 样式（无反引号、无反斜杠，括号闭合）。
- `_test/test-assets-viz.mjs`（新建）：纯 Node 专项回归（0 `jsdom`、0 SKIP），覆盖五大能力全部核心契约。

## 验证摘要
- `node ext/build-ext.mjs && node ext/build-ext.mjs --check`：通过（`6.15.0` 产物一致）。
- `node books/build.mjs --check`：通过（3 条 · 3043 字）。
- `node _test/test-drift.mjs`：58 通过 / 0 失败（纯 LF、CSS 闭合无反引号/反斜杠）。
- `node _test/test-assets-viz.mjs`：**37 通过 / 0 失败**（0 SKIP）。
- 全量 `_test/test-*.mjs`：0 失败（`ALL_DONE`）。
- 禁改清单：`books/*`、`桌面编辑器.html`、`index.js`、`style.css`、`01/02/03/04/05/10/10b/12` 均未改动。

## 微小偏差说明
- `storySelectChronicle(st)` 源码实际返回字段为 `sums`（设计文档笔误写作 `nodes`），`08b-graph-export.js` 已按实际字段 `sel.sums` 实现。
- `13-templates-boot.js` 初稿误用 `uid()`，自测立即捕获并修正为仓库既有 `newId()`。
