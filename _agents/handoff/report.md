# Task T-016 Worker 执行汇报（v6.22.0 · Round 2）

- **状态**：`READY_FOR_REVIEW`（已按 Round 1 `review.md` 全部 4 项要求修复并通过全量校验）
- **分支**：`dev`（未触碰 `main`）
- **版本号**：`6.22.0`（三处一致，`CHANGELOG.md` 已同步）

## Round 2 修复清单（对应 `review.md`）
1. **UI 双开关漏绑事件**（`script/src/11b-panel-events.js`）：紧邻 `data-sjda-playcausal` 补齐 `data-sjda-playtrade`（`writePlayTrade` + `inject` + `rerender`）与 `data-sjda-autoage`（`writeAutoAge` + `rerender`）的 `change` 监听；在 `_test/test-ui-v2.mjs` 新增 6 条实际派发 `change` 事件的持久化回归断言（通过 `380/0`）。
   - 根因说明：Round 1 曾对同一文件并发编辑导致该段丢失，本次已单次串行写入并通过 jsdom 实测。
2. **主/副 API 漏扣审计 `skipN` 时序错位**（`script/src/10a-subapi-mgr.js` & `script/src/12-we-engine.js`）：将 `detectUnpaidTrade` 及 `r.skip.push(...)` 移到计算 `const nSkip = r.skip.length;` 之前，保证 `o.last.skipN`、`o.mgrLast.skipN`、诊断日志 `sk` 与 toast 计数准确；在 `_test/test-trade-age.mjs` 补齐主/副 API 双路径 `skipN >= 1` 与 `sjda_feedback` 落盘断言。
3. **`parseSceneDate` 纪年前缀过贪婪**（`ext/shared.js`）：新增 `ERA_PROSE_PREFIX_RE` 与 `ERA_SUFFIX_RE`，剥离常见前置语（`时间`/`到了`/`今年`/`转眼` 等），且 4 位公历年（`1000..2999`）除明确带 `历`/`纪`/`纪元`/`元` 尾字外统一归一为 `'AD'`；补测 `"时间到了1998年5月12日"` / `"今年2026年3月"` 与 `"1999年5月12日"` 跨年联动。
4. **`detectUnpaidTrade` 裸字误报**（`ext/shared.js`）：移除裸字 `元`/`块`，改为明确交易动词或「数字/中文数词 + 币种单位」组合正则；补测 `"捡起一块石头"`、`"朋友送了一块玉佩给你"`、`"他递给你一本元代古籍"` 均返回 `null`。

## 重建产物
- `script/编辑器.src.js`（23188 行）、`ext/editor.js`（23191 行）：已通过 `npm run build` 自动重新生成。

## 验证结果摘要
- `npm run build && npm run check`：**PASS**（全部产物 = 源，`6.22.0` 三处一致）
- `npm run test:strict`（含 `jsdom`）：**32 PASS / 0 SKIP / 0 FAIL**
- 断言汇总：**1730 通过 / 0 失败**（含 `test-trade-age.mjs` 45/0、`test-ui-v2.mjs` 380/0）
