# Task T-004 Review（Round 1 验收结论）

- **Verdict**：`CHANGES_REQUESTED`
- **Round**：`1 → 2`
- **核验基线**：`dev @ a93cddc`（`build-ext --check` / `books/build --check` / `test-drift` 55 通过 / `test-v2` 567 通过；`test-extension` / `test-ui-v2` 因沙盒无 `jsdom` 未实际运行 DOM 断言）

## 发现问题与明确修复要求（共 7 项）

### 1. [P0 崩溃] `script/src/11-sheets-export.js:829` 调用了未定义的 `normSticky`
- **问题**：`playerFromPortable` 写了 `const st = normSticky(obj.粘性);`，但全仓不存在 `normSticky` 函数！任何含 `玩家.粘性` 的 JSON 导入都会直接抛 `ReferenceError` 崩溃。同时 `L701` `pl.sticky > 0` 会丢弃合法的 `sticky === 0`。
- **修复要求**：
  - `script/src/11-sheets-export.js:828-831` 改为同文件 `L1012` 写法：`const st = Math.floor(Number(obj.粘性)); if (Number.isFinite(st) && st >= 0) pi.sticky = Math.min(st, 9);`。
  - `script/src/11-sheets-export.js:701` 改为 `if (pl.sticky != null && pl.sticky !== '') o.粘性 = pl.sticky;`。

### 2. [P0 硬锁漏网] `script/src/12-we-engine.js:1221-1228` `weRelDelV2` 漏加 `lock === true` 拦截
- **问题**：`weRelV2`（`L1180`）已拦截锁定端点，但 `weRelDelV2`（`L1224`）漏加，主 AI 仍可用 `- =` 删除已锁定条目的关系。
- **修复要求**：在 `weRelDelV2` `L1224` 后补上 `if (!ctx.replay && (A.item.lock === true || B.item.lock === true)) return { ok: false, why: '「' + (A.item.lock === true ? A.item.title : B.item.title) + '」已锁定，AI 不可增删关系' };`。

### 3. [P0 提示词自毁示例] `script/src/10b-assist.js:245` `assistSystemPrompt` 示例语法非法
- **问题**：示例中写了 `+ 势力组织｜青云宗｜简介:隐世剑派｜位置:不写在此｜触发:青云宗`——`势力组织` 必填键是 `介绍`（不是 `简介`），且 `位置` 是关系型字段不能写在 `+` 行里，模型照抄必然报错被挡。
- **修复要求**：改为合法示例：`+ 势力组织｜青云宗｜类型:宗门帮派｜介绍:隐世剑派｜触发:青云宗` 与 `= 青云宗｜云顶峰｜位置｜甲称:山门`。

### 4. [P0 逻辑缺陷] `script/src/10-subapi.js:1906, 2172-2187` `mgrRunFloor(force)` 未把 `forcedBase` 传入 `mgrUserPrompt`
- **问题**：`L2172-2183` 在内存重建了重跑前的 `forcedBase`，但 `L2187` 仍调用 `mgrUserPrompt('floor', id)`，其内部 `L1912` 读取的是仍含本层旧改动的 `readBase()`，导致重跑时模型误以为本层条目已存在。此外 `mgrFloorDialogueParts`（`L1817`）仍写 `【用户】`，未按计划标注本轮用户输入以 AI 正文落地为准。
- **修复要求**：
  - `mgrUserPrompt(task, floorIdx, baseOverride)` 支持传入 `baseOverride`（存在时用 `normBase(baseOverride)` 替代 `readBase()`），`mgrRunFloor` 调用 `mgrUserPrompt('floor', id, forcedBase || null)`；
  - `mgrFloorDialogueParts` 对本轮 `targetText` 中的用户消息使用标题 `【用户输入（行动意图 / 可选【剧情】引导，最终结果以 AI 正文为准）】`。

### 5. [P0 导出仍丢停用地理的 `place` 边] `script/src/11-sheets-export.js:918`
- **问题**：`portableOfBase` 对启用中的 `place` 边直接调用 `foldPlaceEdges(base, activeOnly)`，但 `foldPlaceEdges`（`02-store.js:207-210`）会过滤掉所有 `on === false` 的停用地理目标，导致指向已停用地理的 `位置` 关系导出时仍被静默丢弃。
- **修复要求**：在 `portableOfBase` 中将 `activeOnly` 拆分为「目标地理启用」（送 `foldPlaceEdges` 折叠）与「目标地理停用」（不经折叠直接保留导出），确保停用地理的 `位置` 边不丢失。

### 6. [P0 计划漏改 3 处]
- **`script/src/07-ui-pages.js:457, 516`（`weRescan` / `fbRetry`）**：Round 1 未改此文件，重试生效后仍因 `WE_AI_WRITING = true` 未推进基线，删楼回退会抹除重试结果。修复：在 `weRescan`（`r.done.length > 0`）与 `fbRetry`（`r.done.length > 0`）成功后调用 `weMarkBasis()`。
- **`script/src/02-store.js:325-340`（`mergeBase` 玩家空字段合并）**：当 `dstPlayer` 存在且合并补入了空字段（`merged === true`）时，未递增 `report.addedItems`，导致纯玩家字段合并被 `11-sheets-export.js:1731` 误判「无新内容」拒绝。修复：`if (merged) report.addedItems++;`（保持同字段不同值记冲突逻辑）。
- **`script/src/10b-assist.js:301, 409-415, 659-667`**：
  - `assistParseDirLine`（`L301`）与 `assistFilterDirOp`（`L413`）改用 `weResolveCat` 解析 `cat`，防止 `分类:角色·人物` 绕过停用分类拦截；
  - `assistApplyProposal` 同时防 `goals` 并发变化（或新增 `assistStateSig(base, goals)` 写入按钮 `data-sig`，`expectedRaw` 校验同时兼容 `assistStateSig` / `assistBaseSig` / `weStable`）。

### 7. [P1 回归测试补齐]
- **`_test/test-v2.mjs` `§39`**：补充以下关键路径断言：
  1. `玩家.触发词` + `玩家.粘性`（含 `0` 与 `2`）导出→导入往返不抛错；
  2. `weRelDelV2` 拦截删除锁定条目关系；
  3. `portableOfBase` 保留指向已停用地理的 `位置` 边；
  4. `mgrRunFloor(force)` 失败保留原补丁与原事件、且 prompt 看到 `forcedBase`；0 改动楼层写 `noop: true` 不重跑；切聊天 `catch` 不跨写 `sjda_ops`；
  5. `weDelV2` 删除带 ≥5 条关系条目时本体不被挤出回收站；
  6. `10b-assist` 批量预演跨行依赖（先子后父或先 `=` 后 `+`）、失败撤回孤儿 user 消息并保留草稿、纯方向提案撤销不覆盖 `base`；
  7. `08-maint` 修复模式跨分类迁移保留关系；模板备份含 `cats` 往返；`mergeBase` 补入玩家空字段递增 `addedItems`；`check-world.mjs` 实跑校验含 `长期规划`/`规划进展`/`触发词`/`粘性` 的导出 JSON（exit 0）。
- **`_test/test-extension.mjs` & `_test/test-ui-v2.mjs`**：补充 `#sjda-plot-qr-bar` DOM 挂载/点击/选区包裹/开关隐显/卸载测试，及条目编辑表单改字后后台 `rerender` 不丢草稿的 UI 测试。

> 修复完成后请重新运行 `node ext/build-ext.mjs` 同步全部产物，再跑全量验证命令并更新 `report.md` 推送至 `dev`。
