# Worker 执行报告 — Task T-014（v6.20.0 · Round 1）

- **状态**：`READY_FOR_REVIEW`
- **分支**：`dev`（严禁触碰 `main`）
- **版本**：`6.19.0` → **`6.20.0`**（`00-header.js` / `manifest.json` / `package.json` 三点同步一致）

## 改动文件清单（1 句话/项）
- `ext/shared.js`（新增）：零依赖 ESM 单源共享模块（含 `WE_*` 正则、`stripWorldEdit` / `stripWorldEditForScan`、`INPUT_TAG_OPEN_RE` / `scanInputTags` / `extractInputTags` / `stripInputTags` / `stripPlotDirectives` / `insertInputTagAtSelection` / `insertPlotTagAtSelection`、`normCatsMapWith`）。
- `index.js`：改为从 `./ext/shared.js` 导入并保持全部既有 `export`；删除重复实现与多余 regex（保留 `WE_INNER_CAPTURE_RE`）；`normCatsMap` 委托 `normCatsMapWith`。
- `script/src/00-header.js`：`VERSION` 由 `6.19.0` 升至 `6.20.0`。
- `script/src/01-schema.js`：`normCatsMapE` 委托 `normCatsMapWith`。
- `script/src/04-story-inject.js`：移除重复的 `WE_SCAN_*` / `stripWorldEditForScan` 与 `INPUT_TAG_OPEN_RE` / `scanInputTags` / `extractInputTags`。
- `script/src/09b-panel-actions.js` / `10-subapi-org.js` / `10a-subapi-mgr.js`（拆分自 `10-subapi.js`）：纯物理无损拆分为 284 / 1182 / 1416 行并删除原 `10-subapi.js`。
- `script/src/11-sheets-export.js` / `11b-panel-events.js`（拆分自 `11-sheets-export.js`）：纯物理无损拆分为 1953 / 1101 行。
- `ext/build-ext.mjs`：更新 `EDITOR_MODULES`、在 `00-header.js` 后自动内联 `ext/shared.js`、导出 `buildRulesArtifacts(rootDir)` 并返回 `entryCount`/`totalChars`/`bookName`、加 `isMain` 守卫、联动校验/同步 `package.json` 版本号。
- `books/build.mjs`：改为复用 `../ext/build-ext.mjs` 的 `buildRulesArtifacts`。
- `package.json` / `_test/run-all.mjs` / `.github/workflows/ci.yml`（新增）：极简 npm 配置（含 `jsdom` devDependency）、统一测试入口（支持 `--strict`）、Node 22 CI 门禁。
- `桌面编辑器.html` / `_test/test-desktop.mjs`（删除）：按用户拍板正式退役。
- `经验库/废案.md`：新增第 17 条退役归档记录。
- `_test/test-drift.mjs`：更新 LF 守卫与退役反回潮名单，新增第 7 节 `v6.20.0 工程化与单源共享守卫`。
- `_test/test-assets-viz.mjs` / `_test/test-v2.mjs`：适配拆分模块路径守卫；将 `43.4 diagSanitizedReport` 中的硬编码 `v6.19.0` 改为动态读取 `manifest.json` 版本号。
- `script/编辑器.src.js` / `ext/editor.js` / `manifest.json`：由 `node ext/build-ext.mjs` 自动同步生成。

## 验证摘要
- `node ext/build-ext.mjs && node ext/build-ext.mjs --check && node books/build.mjs --check`：**PASS**（产物 = 源，`manifest.json` / `package.json` = `6.20.0`，3 条 / 3113 字）。
- `node _test/test-drift.mjs`：**PASS（72/0）**。
- `node _test/run-all.mjs`：**19 PASS / 12 SKIP / 0 FAIL**，断言汇总 **1049 通过 / 0 失败**（38.1s；12 项 SKIP 均因当前沙盒未安装 `jsdom`）。
- `node _test/run-all.mjs --strict`：**符合预期返回 EXIT_CODE=1**（列出 12 项 SKIP，门禁有效）。
- `node _test/audit-injection.mjs`：**PASS**（已加载 `v6.20.0`；动态规则 397 字；玩家 1646 / 观察 1650 / 上帝 1301 / 副 API 1005，与 v6.19.0 一致 0 退化）。
- `index.js` 导出冒烟：**PASS**（8 个共享导出全部存在且行为正常）。
- 禁改范围核对：`git diff --stat` 对全部 Out of Scope 文件为空；无 `node_modules/`；纯 LF。

## 偏差说明
- `_test/test-v2.mjs` 原 43.4 断言硬编码检查 `rep.includes('v6.19.0')`，升至 `6.20.0` 后唯一失败（622/1）；已改为动态读取 `manifest.json` 版本号，复测 623/0 全绿，避免后续每次升版误报。
