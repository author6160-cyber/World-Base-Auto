# T-008 Review（v6.14.0 · Round 1）

- **Verdict**: `CHANGES_REQUESTED`
- **Round**: 1 → 2
- **Commit Reviewed**: `34a9fcb`
- **禁改文件核查**：通过（`books/*`、`桌面编辑器.html`、`index.js`、`style.css`、`01-schema.js`、`03-render-player.js`、`12-we-engine.js`、`13-templates-boot.js` 均零改动；未向聊天区挂任何微胶囊）。

## 问题与修复要求（共 5 项）

### 1. [P0] 开局拆解弹窗「返回助手」是死按钮
- **位置**：`script/src/10b-assist.js:1174`（`openDecomposeSheet`）
- **原因**：底栏按钮写了 `data-sjda-assistopen="1"`，而 `script/src/11-sheets-export.js:2390` 注册的实际委托键是 `data-sjda-assist`，导致点击「返回助手」毫无反应。
- **修复指令**：将 `script/src/10b-assist.js:1174` 的 `data-sjda-assistopen="1"` 改为 `data-sjda-assist="1"`。

### 2. [P0] 漏层补录运行中「停止补录」按钮永远不会显示
- **位置**：`script/src/10-subapi.js:2673-2690`（`paintCatchupSheet` / `openCatchupSheet`）
- **原因**：`openCatchupSheet()` 在打开浮层（`running === false`）时渲染了 `foot` 的「开始按序补录」按钮；开始运行 `mgrRunCatchup` 后只调用 `paintCatchupSheet()` 更新了 `[data-sjda-catchupwrap="1"]`，从未更新底栏 `foot`，导致运行期间用户完全点不到 `data-sjda-catchstop="1"` 停止按钮。
- **修复指令**：给 `openCatchupSheet()` 底栏主操作按钮包一层容器（如 `<span data-sjda-catchupfoot="1">…</span>`），在 `paintCatchupSheet()` 中根据 `mgrCatchupState.running` 同步重绘该容器在「开始按序补录（`data-sjda-catchrun="1"`）」与「停止补录（`data-sjda-catchstop="1"`）」之间实时切换。

### 3. [P1] 本地体检浮层点击「定位」后浮层未关闭遮住编辑页
- **位置**：`script/src/11-sheets-export.js:2557`（`'data-sjda-gotoitem'`）及 `script/src/08-maint.js:821`
- **原因**：`gotoItem(itemId)`（`07-ui-pages.js:813-826`）原用于注入页直接跳转，内部不关浮层；现在从「零 LLM 本地体检」浮层内点击「定位」后，背景已切到条目编辑页但体检浮层仍盖在最上层。
- **修复指令**：在 `script/src/11-sheets-export.js:2557` 的 `'data-sjda-gotoitem'` 处理中先执行 `closeSheet()` 再调 `gotoItem(v)`（或仅在 `sheetEl()` 存在时关闭），确保点击定位后立即可编辑目标条目。

### 4. [P1] 双条目合并关系边迁移顺序反了（可能删掉 `dst` 原边）且漏判 `perPair` 冲突
- **位置**：`script/src/02-store.js:678-715`（`runMergeItemsInPlace` Step 6）
- **原因**：
  1. 当前单遍遍历 `relCat.items` 按数组顺序先到先得：若 `src` 的 `addr` / `own` / `master` 等单值边排在 `dst` 原边前面，迁移后的 `src` 边会先占位，反而把目标保留条目 `dst` 的原边丢进回收站（违背「保留 `dst` 原边、重复边进回收站」契约）；
  2. `mergeItemRelSig` 拼接了 `ab` 且未校验 `perPair: 1`（`affil` / `place`）与 `about` 同对去重：若 `src` 与 `dst` 隶属同一势力但职位（`ab`）不同，合并后会产出两条重复 `affil` 边，违反 `REL_DEFS.affil.perPair === 1`。
- **修复指令**：
  1. 分两遍处理 `relCat.items`：第一遍先保留并登记所有**未触及 `srcId`** 的既有边（写入 `seenSigs` / `singleUsed` / `pairUsed`），第二遍再处理 `touched` 边（端点重写为 `dstId` 后若自环或与已有边冲突则进回收站，否则迁移并刷新 `relTitle`），保证永远优先保留 `dst` 原边；
  2. 对 `REL_DEFS[nr.kind].perPair`（`affil`、`place`）及 `about`（同对去重）增加 `pairKey = nr.kind + '|' + nr.a + '|' + nr.b` 判重（`place` 若带不同标签仍交由后续 `placeNormalize` 决定，或仅对 `affil` / `about` 严格按 `(kind, a, b)` 判重）。

### 5. [P1] 补齐 `_test/test-ops-tools.mjs` 回归断言
- **位置**：`_test/test-ops-tools.mjs`
- **修复指令**：补充以下纯 Node 断言（保持 0 `jsdom`、0 SKIP）：
  1. `mergeItems` 场景：当 `src` 的 `addr` / `affil` 边在 `relCat.items` 中**排在 `dst` 原边之前**时，合并后必须保留 `dst` 原地址与 `dst` 原职位 `affil`（不留双边，且冲突边进回收站）；
  2. `mgrRunCatchup` 场景：运行第 1 层回调内触发 `mgrStopCatchup()` 后立即中止不再执行第 2 层（`stopped === true`、`done === 1`）；以及触发 `CHAT_CHANGED` 后中止后续补录不跨聊执行。

## 修复后验证
重新运行 `node ext/build-ext.mjs`、`node ext/build-ext.mjs --check`、`node books/build.mjs --check`、`node _test/test-drift.mjs`、`node _test/test-ops-tools.mjs` 及全量 `_test/test-*.mjs`，确认 0 失败后更新 `report.md` 并推送 `checkpoint`。
