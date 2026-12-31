# Task T-009: 分视角关系图谱 + 编年史导出 MD + 标准 ST 世界书导出 + 续集继承与模板增量 Diff 回写（v6.15.0）

> 完整归档方案见：`_docs/方案-v6.15.0-关系图谱编年史导出世界书与续集模板同步.md`（三期演进路线图最后一期，纯可视化、导出与跨聊复用层，零修改注入/协议/世界书）。

## 1. Goal（目标）
在 `dev` 分支落地 **v6.15.0**，补齐 #5 与 #6 共五大资产化与可视化能力：
1. **分视角轻量关系图谱**（新建 `script/src/08b-graph-export.js`）：纯零依赖原生 SVG，严格拆分 **角色 / 势力 / 器物 / 地理树** 4 个独立视角（严守 `废案.md §10` 绝不 8 类混画），支持关键词高亮过滤、点选节点直达编辑（先关浮层再 `gotoItem`）与一键切换本轮强制注入（`toggleForce`）。
2. **编年史时间轴阅读 & 导出 Markdown**：利用 L1/L2 分卷森林与未归卷事件生成结构化阅读浮层与标准 Markdown 梗概，支持一键复制与保存 `.md` 文件。
3. **导出标准 SillyTavern 世界书（Lorebook JSON）**：把 8 类条目、触发词、粘性、关系悬挂与可选秘密信息边界/编年史无损导出为标准 ST Lorebook JSON（支持脱离本插件直接导入酒馆）。
4. **跨聊天「世界线续集继承」**：导出浮层新增可选「前传编年史（续集继承）」，导入新聊天后写入 `sjda_story.summaries` 并标 `legacy: true`（不因无旧楼层被误降级，开局即作为前传记忆注入）。
5. **模板库「增量 Diff 回写」**：基础模板支持对比当前聊天并分三区（新增条目 / 变更条目 / 新增关系）逐项勾选回写，绝不删除模板既有未改动条目。

## 2. Architecture & Key Contracts（硬性契约与红线）
- **严禁修改的文件（Out of Scope）**：
  - `books/frag/*.md`、`books/sub/*.md`、`books/skeleton.json`、`books/entries.json`
  - `桌面编辑器.html`、`index.js`、`style.css`
  - `script/src/01-schema.js`、`script/src/02-store.js`、`script/src/03-render-player.js`、`script/src/04-story-inject.js`、`script/src/05-ui-core.js`、`script/src/10-subapi.js`、`script/src/10b-assist.js`、`script/src/12-we-engine.js`
  - **严禁触碰 `main` 分支**；严禁 `git push --force`。
- **关键契约（务必逐条遵守）**：
  1. **DOM 稳定锚点**：
     - `[data-sjda-story] > .sjda-pfcard` 保持 4 个直接子元素（`阅读/导出` 按钮放进 `storySummaryCardHtml()` 卡头内）；
     - 所有浮层内跳转编辑按钮（`data-sjda-gotoitem`）复用既有先关浮层再 `gotoItem` 逻辑；所有底栏按钮必须对应 `11-sheets-export.js` 已注册的委托键，杜绝死按钮！
  2. **关系图谱分视角铁律（`废案.md §10`）**：
     - `role` / `org` / `relic` / `geo` 四视角严格隔离，绝不提供「8 类全混画」视图；
     - 确定性几何布局（零随机抖动、零第三方依赖），点选节点后可直达编辑或切换强注。
  3. **标准 ST 世界书格式契约**：
     - `entries` 为 `"0".."N"` 字典对象，每条包含完整 ST 字段（`uid / key / keysecondary / comment / content / constant / selective / order / position / disable / probability / useProbability / depth / sticky / displayIndex` 等）；
     - 有触发词 → `constant: false, key: trigger`；无触发词 → `constant: true, key: []`；有秘密且勾选 `includeSecrets` 时追加 1 条常驻 `【信息边界】` 条目。
  4. **续集前传继承契约**：
     - 导出默认 `exportInc.chronicle = false`（不改变现有常规导出 JSON 结构与测试断言）；勾选后顶层附 `前传编年史` 数组；
     - 导入新聊天后每条前传卷强制设 `legacy: true`、`childIds: []`、`eventIds: []`，保证 `storyIsSumIntact()` 恒为 `true`，删楼/空楼不误失效。
  5. **模板增量 Diff 回写契约**：
     - `diffBaseToTemplate(chatBase, tplBase)` 只产出新增/变更条目与新增关系，**绝不删除**模板中已有条目；
     - 回写更新已有条目时保留模板原 `id`（不断开模板既有关系边），重映射新条目 `parent` 与 `secrets[].knowIds`，新增关系按语义键对齐两端 ID 后写入；保留模板名称、默认状态与用户绑定。
  6. `script/src/09-panel.css`：**严禁反引号（`` ` ``）或反斜杠（`\`）**，所有 `{}` 与 `@media` 闭合；全仓纯 LF。

## 3. Ordered Steps（执行步骤）

1. **版本递增与新模块注册（`00-header.js`、`ext/build-ext.mjs`）**
   - `script/src/00-header.js`：`VERSION` 升至 `'6.15.0'`。
   - `ext/build-ext.mjs`：`EDITOR_MODULES` 在 `'08-maint.js'` 后加入 `'08b-graph-export.js'`。

2. **新建 `script/src/08b-graph-export.js`（图谱 + 编年史阅读/导出 MD + 标准 ST 世界书导出 + 前传序列化）**
   - **分视角关系图谱**：实现 `buildGraphData(base, view, query)`、`renderGraphSvg(data, selId)`、`renderGeoTreeGraphHtml(base, query, selId)`、`openGraphSheet(view)`、`paintGraphSheet()`；支持 4 视角切换、搜索筛选、节点详情卡（定位编辑 + 切换本轮强注 `toggleForce`）。
   - **编年史阅读与导出 MD**：实现 `storyChronicleToMarkdown(story, base, opts)`、`openChronicleSheet()`、`paintChronicleSheet()`（切换阅读时间轴 / Markdown 原文、复制、保存 `.md`）。
   - **标准 ST 世界书导出**：实现 `baseToStLorebook(base, opts)`、`openLorebookExportSheet()`、`paintLorebookExportSheet()`（支持 4 个复选框实时重算条数与预览、复制、保存 `.json`）。
   - **前传编年史序列化与导入**：实现 `exportChroniclePortable(story)` 与 `importChronicleAsPrequel(rawList, merge)`。

3. **入口接入与续集导入导出（`08-maint.js`、`07-ui-pages.js`、`11-sheets-export.js`）**
   - `08-maint.js`：`curHeadHtml(base)` 在 `合并` 旁增 `图谱` 按钮（`data-sjda-graphopen="1"`）。
   - `07-ui-pages.js`：`storySummaryCardHtml()` 卡头在 `清空` 左侧增 `阅读/导出` 按钮（`data-sjda-chronicle="1"`）。
   - `11-sheets-export.js`：
     - `exportInc` 增 `chronicle: false`；`buildExportText(base)` 在 `exportInc.chronicle` 为真且有根卷时附顶层 `前传编年史`；
     - `doExport()` 附带勾选区增 `前传编年史（续集继承）`（`data-sjda-expinc="chronicle"`），底栏增 `导出 ST 世界书`（`data-sjda-explorebook="1"`）；
     - `openSettingsSheet()` 增加 `导出标准 ST 世界书` 入口行（`data-sjda-explorebook="1"`）；
     - `parseImportEx(text)` 解析可选 `前传编年史` 挂入 `extra.prequel`；`doImport()` 预览提示含前传卷数；`applyImportExtra(extra, merge)` 调用 `importChronicleAsPrequel(extra.prequel, merge)`；
     - 绑定全部新增事件委托（`graphopen`/`graphview`/`gnode`/`gforce`/图谱搜索框、`chronicle`/`chrnmode`/`chrncopy`/`chrnsave`、`explorebook`/`loreopt`/`lorecopy`/`loresave`、`tpldiff`/`tpldiffsel`/`tpldiffok`）。

4. **模板库增量 Diff 回写（`script/src/13-templates-boot.js`）**
   - 实现 `diffBaseToTemplate(chatBase, tplBase)`、`applyTemplateIncrementalSync(tplName, sel)`、`openTplDiffSheet(tplName)`。
   - 在 `doTemplates()` 每条 v2 基础模板的操作区增加 `增量同步…`（`data-sjda-tpldiff="${esc(t.name)}"`）按钮。

5. **样式、构建与专项测试（`09-panel.css`、`_test/test-assets-viz.mjs`）**
   - `09-panel.css`：新增图谱画布/节点详情卡/视角胶囊、地理树卡片、编年史时间轴阅读卡片、模板 Diff 三区勾选列表样式（**严禁反引号与反斜杠**）。
   - 运行 `node ext/build-ext.mjs` 同步产物与 `manifest.json`（`6.15.0`）。
   - 新增纯 Node 专项测试 `_test/test-assets-viz.mjs`（0 `jsdom`、0 SKIP）完整覆盖：
     - `buildGraphData` 4 视角隔离验证（`role` 不含地理/规则、`org` 含势力与成员/驻地、`relic` 含器物与持有者、`geo` 树层级与统计）、关键词过滤、确定性 SVG 渲染非空；
     - `storyChronicleToMarkdown` 输出 L2 总览 + 子 L1 展开 + 未归卷事件 + 当前场景；
     - `baseToStLorebook` 输出标准 ST Lorebook（`constant` / `key` / `sticky` / `disable`、默认跳停用与玩家、勾选包含秘密时追加 `【信息边界】`、勾选包含编年史时追加 `【前情编年史】`）；
     - 续集继承全链路：`exportChroniclePortable` → 便携 JSON 带 `前传编年史` → `parseImportEx` → `importChronicleAsPrequel` 落库为 `legacy: true` 且 `storyIsSumIntact()` 恒为 `true`、删楼不失效、合并模式去重；
     - 模板增量 Diff 回写：`diffBaseToTemplate` 检出新增/变更条目与新增关系、`applyTemplateIncrementalSync` 仅回写勾选项、保留模板原未改动条目与原 ID、重映射秘密 `knowIds` 与地理 `parent`、保留模板名与用户绑定。

## 4. Verification Commands（验证命令与预期输出）
- `node ext/build-ext.mjs --check` — 产物与源码一致，`manifest.json` = `6.15.0`，退出码 0。
- `node books/build.mjs --check` — 世界书产物一致，退出码 0。
- `node _test/test-drift.mjs` — 0 失败（纯 LF、CSS 闭合无反引号/反斜杠）。
- `node _test/test-assets-viz.mjs` — 新增专项回归全部通过，0 失败 0 SKIP。
- `for f in _test/test-*.mjs; do node "$f" || exit 1; done` — 全仓测试 **0 失败 0 SKIP**。

## 5. Acceptance Criteria（验收标准）
- [ ] 分视角关系图谱严格按 `role` / `org` / `relic` / `geo` 隔离（不混画 8 类），纯原生 SVG 零依赖，支持搜索高亮、点选节点查看关系并一键定位编辑或切换强注。
- [ ] 剧情页「阅读/导出」可浏览编年史时间轴并一键复制/保存标准 Markdown 故事梗概。
- [ ] 「导出 ST 世界书」输出合法标准 SillyTavern 世界书 JSON（正确映射 `key`/`constant`/`sticky`/`disable` 及可选信息边界/编年史），脱离本插件可用。
- [ ] 导出勾选「前传编年史（续集继承）」后在新聊天导入，前传卷宗以 `legacy: true` 无损落库、不随删楼/空楼失效并正常进入 `【剧情纪事】` 注入。
- [ ] 基础模板「增量同步…」精准展示新增/变更条目与新增关系，仅回写勾选项、绝不删除模板既有条目，并完整保留模板名称、默认状态与用户绑定。
- [ ] 严禁修改文件 `git diff` 为零；构建校验、漂移测试与全量测试全部 0 失败通过。

## 6. Escalation / Stop Conditions（熔断条件）
- 同一根因报错连续修复 2 次仍失败；
- 需要修改禁止清单内的文件或引入第三方依赖；
- 发现既有模板或导出测试存在与新增按钮/选项冲突的隐性断言且需架构裁决。
