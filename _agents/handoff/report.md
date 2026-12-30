# Task T-004 Report（Worker 执行汇报 · Round 2 修复）

- **状态**：`READY_FOR_REVIEW`（Round 2 全部 7 项 review 缺陷已修复并同步构建，未触碰 `main`）
- **版本**：`6.10.0`（`ext/build-ext.mjs --check` 与 `books/build.mjs --check` 全部一致）

## Round 2 修复清单（逐项对应 `review.md`）
1. **修复 `normSticky` 崩溃与 `sticky === 0` 丢失**（`script/src/11-sheets-export.js:701, 829`）：
   - `playerFromPortable` 改用 `Math.floor(Number(obj.粘性))` 并钳位 `0..9`；
   - `playerToPortable` 改为 `pl.sticky != null && pl.sticky !== ''` 保留 `0`。
2. **补齐 `weRelDelV2` 锁定端点拦截**（`script/src/12-we-engine.js:1225`）：
   - 非 `replay` 时拦截 `A.item.lock === true || B.item.lock === true`，禁止 AI 用 `- =` 删除锁定条目关系。
3. **修正 `assistSystemPrompt` 非法示例**（`script/src/10b-assist.js:245`）：
   - 示例改为合法的 `+ 势力组织｜青云宗｜类型:宗门帮派｜介绍:隐世剑派｜触发:青云宗` 与 `= 青云宗｜云顶峰｜位置｜甲称:山门`。
4. **修复 `mgrRunFloor(force)` 提示词基线与本轮用户标题**（`script/src/10-subapi.js:1824, 1907, 2188`）：
   - `mgrUserPrompt(task, floorIdx, baseOverride)` 支持传入 `forcedBase`；`mgrRunFloor` 调用 `mgrUserPrompt('floor', id, forcedBase || null)`；
   - `mgrFloorDialogueParts` 对本轮 `targetText` 用户消息标注 `【用户输入（行动意图 / 可选【剧情】引导，最终结果以 AI 正文为准）】`。
5. **修复导出丢失停用地理 `place` 边**（`script/src/11-sheets-export.js:913-931`）：
   - `portableOfBase` 将 `activeOnly` 拆为启用目标地理（经 `foldPlaceEdges` 折叠）与停用目标地理（绕过折叠直接保留导出）。
6. **补齐 3 处遗漏修复**：
   - `script/src/07-ui-pages.js:473, 521`：`weRescan` 与 `fbRetry` 写入生效（`r.done.length > 0`）后调用 `weMarkBasis()` 推进基线；
   - `script/src/02-store.js:335`：`mergeBase` 在 `merged === true` 时无条件执行 `report.addedItems++`（保留冲突标记）；
   - `script/src/10b-assist.js:100, 301, 418, 676, 936`：`assistParseDirLine`（用 `origCat` 保原串）与 `assistFilterDirOp` 改用 `weResolveCat` 防复合停用分类绕过；新增 `assistStateSig(base, goals)` 写入 `data-sig` 并在 `assistApplyProposal` 兼容比对 `assistStateSig`/`assistBaseSig`/`weStable`。
7. **补齐 Round 2 回归测试**：
   - `_test/test-v2.mjs` 新增 `§39.13`–`§39.22`：玩家触发词/粘性(`0`与`2`)往返、`weRelDelV2` 锁定拦截、停用地理 `place` 边导出、`mgrUserPrompt` `baseOverride` 与标题、`weDelV2` 带 ≥6 条关系同组防挤出、`assistParseDirLine`/`assistFilterDirOp` 复合停用分类拦截、`assistPreviewProposal` 先 `=` 后 `+` 跨行批量预演、`assistSend` 失败撤回孤儿 user 消息、纯方向提案撤销不覆写 `base`、`mergeBase` 补入玩家空字段递增 `addedItems`；
   - `_test/test-extension.mjs` 补 `#sjda-plot-qr-bar` DOM 挂载/选区包裹/开关隐显/卸载测试；
   - `_test/test-ui-v2.mjs` 补条目表单输入草稿保持测试；
   - 实跑 `_test/check-world.mjs` 校验含 `长期规划`/`规划进展`/`触发词`/`粘性` 的导出 JSON（0 错误 / 0 提醒）。

## 验证结果摘要
- `node ext/build-ext.mjs --check`：通过（全部产物 = 源，`manifest.json` = `6.10.0`）
- `node books/build.mjs --check`：通过（3 条常驻规则一致）
- `node _test/test-drift.mjs`：**55 通过 / 0 失败**（纯 LF、CSS 括号闭合、无漂移）
- `node _test/check-world.mjs`（含新字段示例 JSON）：**0 个错误 / 0 个提醒**
- `node _test/test-v2.mjs`：**579 通过 / 0 失败**（含 `§39.1`–`§39.22` 全部通过）
- `node _test/audit-injection.mjs`：通过（exit 0）
- `test-extension.mjs` / `test-ui-v2.mjs`：`node --check` 语法通过（当前 VM 未安装 `jsdom`，DOM 断言需在有 `jsdom` 环境运行）。
