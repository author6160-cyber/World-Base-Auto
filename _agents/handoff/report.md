# T-008 Execution Report（v6.14.0 · Round 2）

- **Status**: `READY_FOR_REVIEW`
- **Round**: 2（按 Round 1 `review.md` 全部 5 项修复完成）
- **Branch**: `dev`（未触碰 `main`）

## Review 5 项修复明细
1. **[P0] 开局拆解「返回助手」死按钮**（`script/src/10b-assist.js`）：`openDecomposeSheet` 底栏按钮由 `data-sjda-assistopen="1"` 修正为实际委托键 `data-sjda-assist="1"`。
2. **[P0] 漏层补录运行中动态切换「停止补录」**（`script/src/10-subapi.js`）：抽离 `catchupFootBtnHtml()` 并用 `<span data-sjda-catchupfoot="1">…</span>` 包裹底栏主按钮，在 `paintCatchupSheet()` 中随 `mgrCatchupState.running` 实时切换 `data-sjda-catchrun` 与 `data-sjda-catchstop`。
3. **[P1] 体检浮层点「定位」先关浮层**（`script/src/11-sheets-export.js`）：`'data-sjda-gotoitem'` 处理中先 `if (sheetEl()) closeSheet()` 再调 `gotoItem(v)`，避免体检浮层遮挡目标编辑页。
4. **[P1] 双条目合并关系边改为两遍迁移 + `perPair`/`about` 判重**（`script/src/02-store.js`）：第一遍先登记全部未触及 `srcId` 的既有边（优先保留 `dst` 原边），第二遍再迁触及 `srcId` 的边（自环/重复/`addr`/`own`/`master` 单值/`affil`/`about` 同对冲突均移入回收站）。
5. **[P1] 补齐 `_test/test-ops-tools.mjs` 回归断言**（纯 Node、0 `jsdom`、0 SKIP）：新增 `src` 边排在 `dst` 原边之前时优先保留 `dst` 的 `addr` 与 `affil(perPair)` 且冲突边入回收站、`mgrStopCatchup()` 中止后续楼层、`CHAT_CHANGED` 中止后续楼层不跨聊。

## 验证结果
- `node ext/build-ext.mjs && node ext/build-ext.mjs --check`：通过（`manifest.json` = `6.14.0`，产物 = 源）。
- `node books/build.mjs --check`：通过（3 条，正文 **3043 字**）。
- `node _test/test-drift.mjs`：通过（0 失败，纯 LF，CSS 闭合且无反引号/反斜杠）。
- `node _test/test-ops-tools.mjs`：**36 通过 / 0 失败（纯 Node，0 SKIP）**。
- 全量 `_test/test-*.mjs`：全部 exit 0，0 失败。

## 禁改核查
- `books/*`、`桌面编辑器.html`、`index.js`、`style.css`、`01-schema.js`、`03-render-player.js`、`12-we-engine.js`、`13-templates-boot.js` 均零改动；未向聊天区挂任何微胶囊。
- 偏差：无。
