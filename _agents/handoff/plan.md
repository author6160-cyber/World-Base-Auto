# Task T-014: 第三期优化——工程防退化基建、单源共享与模块拆薄、桌面编辑器正式退役（v6.20.0）

> 完整方案见：`_docs/方案-v6.20.0-工程防退化基建与桌面端退役.md`（基于 `dev` `v6.19.0` 增量演进，严禁触碰 `main`）。

## 1. Goal（目标）
完成成熟期四期优化路线图**第三期（3/4）**，落地 **v6.20.0**（纯工程重构与基建，外部行为 100% 等价）：
1. **3A-1 单源共享纯函数（`ext/shared.js`）**：抽出 `stripWorldEdit` / `stripWorldEditForScan`、`scanInputTags` / `extractInputTags` / `stripInputTags` / `stripPlotDirectives` / `insertInputTagAtSelection` / `insertPlotTagAtSelection`、`normCatsMapWith` 到零依赖 ESM `ext/shared.js`；`index.js` 直接 `import` 并保持原公开导出，`ext/build-ext.mjs` 自动内联注入编辑器产物，彻底删除 `04-story-inject.js` 与 `01-schema.js` 的重复手抄实现。
2. **3A-2 巨型模块按域拆薄**：将 `script/src/10-subapi.js` 拆为 `09b-panel-actions.js` + `10-subapi-org.js` + `10a-subapi-mgr.js`；将 `script/src/11-sheets-export.js` 拆为 `11-sheets-export.js` + `11b-panel-events.js`（纯物理拆分，声明顺序与运行时行为 100% 等价）。
3. **3A-3 构建链路统一与版本联动**：`ext/build-ext.mjs` 导出 `buildRulesArtifacts()` 供 `books/build.mjs` 直接复用，消除重复构建逻辑；同步联动校验 `package.json` 版本号。
4. **3B 测试入口与 CI 门禁**：新增 `_test/run-all.mjs`（支持 `--strict` 禁 SKIP）、极简 `package.json`（含 `jsdom` devDependency 与标准 npm scripts）及 `.github/workflows/ci.yml`（push `dev` / PR 自动跑 `npm run check && npm run test:strict`）。
5. **4B 桌面编辑器正式退役**：按用户拍板删除 `桌面编辑器.html` 与 `_test/test-desktop.mjs`，更新 `_test/test-drift.mjs` 反回潮与工程化守卫，并在 `经验库/废案.md` 归档退役决定。

## 2. Architecture & Key Contracts（硬性契约与红线）
- **严禁修改的文件（Out of Scope）**：
  - `books/frag/*.md`、`books/sub/*.md`、`books/skeleton.json`、`books/entries.json`
  - `README.md`、`style.css`
  - `script/src/02-store.js`、`03-render-player.js`、`05-ui-core.js`、`07-ui-pages.js`、`08-maint.js`、`08b-graph-export.js`、`09-panel.css`、`10b-assist.js`、`12-we-engine.js`、`13-templates-boot.js`
  - 严禁触碰 `main` 分支；严禁 `git push --force`；严禁提交 `node_modules/`；全仓保持纯 LF。
- **关键契约（务必逐条遵守）**：
  1. **`ext/shared.js` 零依赖与可内联契约**：
     - 禁止任何 `import` 语句；所有导出必须用顶层 `export const ` / `export function ` 声明（禁止 `export default` 或末尾 `export { ... }`），确保 `ext/build-ext.mjs` 用正则 `/^export\s+(?=(?:const|let|var|function|async\s+function)\b)/gm` 即可无损剥离 `export ` 并缩进 2 空格内联到编辑器 IIFE 中（放在 `00-header.js` 之后、`01-schema.js` 之前）。
     - `stripWorldEditForScan(text)` 必须保留原 `04-story-inject.js:59-68` 的完整语义（围栏块替换 `\n`、正常块保留行内代码、未闭合尾兜底保留行内代码）；`stripWorldEdit(text, opts)` 必须与原 `index.js:76-88` 逐行等价；`scanInputTags` / `extractInputTags` / `stripInputTags` / `stripPlotDirectives` / `insertInputTagAtSelection` / `insertPlotTagAtSelection` 与原 `index.js:90-242` 逐行等价；`normCatsMapWith(raw, catNames, defaultPrompts)` 与原 `index.js:309-329` / `01-schema.js:50-70` 逐行等价。
     - `index.js` **必须保留**原有全部 `export` 名称（`stripWorldEdit`、`scanInputTags`、`extractInputTags`、`stripInputTags`、`stripPlotDirectives`、`insertInputTagAtSelection`、`insertPlotTagAtSelection`、`normCatsMap` 等），零破坏外部测试导入。
  2. **巨型模块纯物理拆分契约**：
     - `script/src/09b-panel-actions.js`：原 `10-subapi.js` 开头至 `deleteItemCascade` 结束（不含 `ORG_CFG_KEY`）；
     - `script/src/10-subapi-org.js`：原 `10-subapi.js` `ORG_CFG_KEY` 至 `orgSheetHtml` 结束；
     - `script/src/10a-subapi-mgr.js`：原 `10-subapi.js` `MGR_CFG_KEY` 至文件末尾；删除旧 `script/src/10-subapi.js`；
     - `script/src/11-sheets-export.js`：保留至 `doImportCommit` 结束；`script/src/11b-panel-events.js`：从 `function openPanel()` 至文件末尾；
     - `ext/build-ext.mjs` `EDITOR_MODULES` 顺序与原拼接顺序完全一致；
     - 同步更新 `_test/test-v2.mjs` 源码守卫路径（`10-subapi.js` → `10-subapi-org.js`）及 `_test/test-assets-viz.mjs`（同时检查 `11-sheets-export.js` 与 `11b-panel-events.js`）。
  3. **构建统一与版本联动契约（`ext/build-ext.mjs`、`books/build.mjs`、`package.json`）**：
     - `ext/build-ext.mjs` 导出 `export function buildRulesArtifacts(rootDir = ROOT)`，主入口加 `isMain` 守卫（被 `import` 时不跑构建）；并联动校验/同步 `package.json` 的 `version` 与 `VERSION`（`6.20.0`）一致。
     - `books/build.mjs` 改为 `import { buildRulesArtifacts } from '../ext/build-ext.mjs';` 复用世界书拼装，保持 `node books/build.mjs` 与 `node books/build.mjs --check` 行为不变。
  4. **统一测试与 CI 契约（`_test/run-all.mjs`、`package.json`、`.github/workflows/ci.yml`）**：
     - `_test/run-all.mjs` 依次跑 `ext/build-ext.mjs --check`、`books/build.mjs --check` 及全部 `_test/test-*.mjs`，输出每项状态（`PASS` / `SKIP` / `FAIL`）与耗时及总汇总；`--strict` 模式下任一 `SKIP` 返回退出码 1；任意 `FAIL` 均返回退出码 1。
     - `package.json` 含 `"type": "module"`, `"private": true`, `"version": "6.20.0"`, `scripts: { build, check, test, "test:strict", audit }`, `devDependencies: { "jsdom": "^25.0.0" }`。
     - `.github/workflows/ci.yml` 监听 `push` (`dev`) 与 `pull_request` (`dev`, `main`)，使用 Node 22 执行 `npm install --no-audit --no-fund`、`npm run check`、`npm run test:strict`。
  5. **桌面端退役与防回潮契约**：
     - 删除 `桌面编辑器.html` 与 `_test/test-desktop.mjs`；
     - `_test/test-drift.mjs`：LF 列表去掉 `桌面编辑器.html` 并补入 `ext/shared.js`、`package.json`、`_test/run-all.mjs`、`.github/workflows/ci.yml`；`retired` 反回潮名单加入 `'桌面编辑器.html'` 与 `'_test/test-desktop.mjs'`；新增第 7 节 `v6.20.0 工程化与单源共享守卫`；
     - `经验库/废案.md` 末尾新增 `## 17. 离线单文件桌面编辑器（桌面编辑器.html）（2027-01-01 废）` 归档。

## 3. Ordered Steps（执行步骤）

1. **版本递增（`script/src/00-header.js`）**
   - `VERSION` 由 `'6.19.0'` 升至 `'6.20.0'`。

2. **实现 3A-1 单源共享模块 `ext/shared.js`（`ext/shared.js`、`index.js`、`script/src/01-schema.js`、`script/src/04-story-inject.js`、`ext/build-ext.mjs`）**
   - 创建 `ext/shared.js` 托管全部 4 组纯函数与正则；
   - 更新 `index.js` 改为从 `./ext/shared.js` 导入并保持全部既有 `export`；
   - 更新 `script/src/01-schema.js`（`normCatsMapE` 委托 `normCatsMapWith`）与 `script/src/04-story-inject.js`（移除重复的 `WE_SCAN_*` / `stripWorldEditForScan` / `INPUT_TAG_OPEN_RE` / `scanInputTags` / `extractInputTags`）；
   - 更新 `ext/build-ext.mjs` 自动内联 `ext/shared.js` 至编辑器产物（`00-header.js` 后、`01-schema.js` 前）。

3. **实现 3A-2 巨型模块拆薄（`script/src/`、`ext/build-ext.mjs`、`_test/test-v2.mjs`、`_test/test-assets-viz.mjs`）**
   - 将 `script/src/10-subapi.js` 按域拆为 `09b-panel-actions.js`、`10-subapi-org.js`、`10a-subapi-mgr.js` 并删除旧 `10-subapi.js`；
   - 将 `script/src/11-sheets-export.js` 从 `function openPanel()` 起拆出 `11b-panel-events.js`；
   - 更新 `ext/build-ext.mjs` `EDITOR_MODULES`、`_test/test-v2.mjs` 源码路径守卫与 `_test/test-assets-viz.mjs`。

4. **实现 3A-3 构建统一与 3B 工程基建（`ext/build-ext.mjs`、`books/build.mjs`、`package.json`、`_test/run-all.mjs`、`.github/workflows/ci.yml`）**
   - `ext/build-ext.mjs` 导出 `buildRulesArtifacts` + `isMain` 守卫 + `package.json` 版本号联动校验/同步；
   - `books/build.mjs` 改为复用 `buildRulesArtifacts`；
   - 新增 `package.json`、`_test/run-all.mjs`、`.github/workflows/ci.yml`。

5. **实现 4B 桌面端正式退役与守卫升级（删除旧文件、`_test/test-drift.mjs`、`经验库/废案.md`）**
   - 删除 `桌面编辑器.html` 与 `_test/test-desktop.mjs`；
   - 更新 `_test/test-drift.mjs`（LF 列表、反回潮列表 + 第 7 节 `v6.20.0 工程化与单源共享守卫`）；
   - 在 `经验库/废案.md` 末尾新增第 17 条退役归档。

6. **构建与全量回归验证**
   - 运行 `node ext/build-ext.mjs` 同步产物、`manifest.json`（`6.20.0`）与 `package.json`（`6.20.0`）；
   - 运行 `node _test/run-all.mjs` 验证全仓构建守卫与全部测试 0 失败（并确认 `--strict` 在缺 `jsdom` 时按预期返回退出码 1）；
   - 运行 `node _test/audit-injection.mjs` 确认与 v6.19.0 基准逐字一致（0 退化）。

## 4. Verification Commands（验证命令与预期输出）
- `node ext/build-ext.mjs --check` — 预期：全部产物 = 源，`manifest.json` = `6.20.0`，`package.json` = `6.20.0`，退出码 0。
- `node books/build.mjs --check` — 预期：世界书产物 = 源，退出码 0。
- `node _test/test-drift.mjs` — 预期：0 失败（含退役反回潮、纯 LF、`ext/shared.js` 单源守卫、模块拆分守卫）。
- `node _test/run-all.mjs` — 预期：全仓测试 **0 失败**（并清晰打印 PASS/SKIP 汇总与耗时）。
- `node _test/run-all.mjs --strict` — 预期：若当前沙盒缺 `jsdom` 应明确报错 SKIP 并返回非 0（验证 `--strict` 门禁有效）；若有 `jsdom` 则 0 FAIL 0 SKIP 退出码 0。
- `node _test/audit-injection.mjs` — 预期：所有字符账单与 v6.19.0 完全一致（动态规则 397 字，0 退化）。

## 5. Acceptance Criteria（验收标准）
- [ ] `ext/shared.js` 零依赖可被 `index.js` 直接 import 且由 `ext/build-ext.mjs` 自动内联至编辑器产物；`04-story-inject.js` 与 `01-schema.js` 不再手抄重复实现；`index.js` 原有公开导出 100% 保持不变。
- [ ] `10-subapi.js` 已干净拆分为 `09b-panel-actions.js` / `10-subapi-org.js` / `10a-subapi-mgr.js`，`11-sheets-export.js` 已拆出 `11b-panel-events.js`，全量测试 0 回归。
- [ ] `books/build.mjs` 复用 `ext/build-ext.mjs` 的 `buildRulesArtifacts`；`package.json` 版本号纳入构建联动校验。
- [ ] `_test/run-all.mjs`、`package.json`、`.github/workflows/ci.yml` 完整落地且 `--strict` 门禁有效。
- [ ] `桌面编辑器.html` 与 `_test/test-desktop.mjs` 已移除并在 `test-drift.mjs` 加防回潮守卫、`经验库/废案.md` 完成归档。
- [ ] 严禁修改文件 `git diff` 为零；无 `node_modules/` 入仓；全仓纯 LF；`VERSION`/`manifest.json`/`package.json` 均为 `6.20.0`；`main` 未触碰。

## 6. Escalation / Stop Conditions（熔断条件）
- 同一根因报错连续修复 2 次仍失败；
- 发现 `package.json` 加入 `"type": "module"` 引发仓库内任何脚本/测试不兼容；
- 发现模块拆分引发某测试对固定文件名的未预见硬编码失败且无法局部适配；
- 需要修改禁止清单内文件。
