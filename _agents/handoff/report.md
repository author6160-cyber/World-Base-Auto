# Task T-006 执行汇报（Worker · Round 2）

- **任务**：剧情分卷大总结（L1/L2 森林）与事件流水优化（`v6.12.0`）——按 Round 1 `review.md` 修复全部 5 项缺陷
- **状态**：`READY_FOR_REVIEW`（Round 2）
- **分支 / 基线**：`dev`（严禁触碰 `main`）

## Round 2 修复清单（逐条对应 `review.md`）
1. **`script/src/04-story-inject.js`（P1 · 过时 L2 静默复活）**：`storyIsSumIntact` 的 `level === 2` 分支补充双重守卫——① `node.eventIds` 非空时须全部存活且与子 L1 事件集合一致；② 任一子 L1 若 `child.at > node.at` 则判该 L2 过时（`false`），注入保持降级为已更新的完好子 L1，直到用户重生成或删除该 L2。
2. **`script/src/07-ui-pages.js`（P1 · 受损 L2 无子卷修复入口 & 直接重生成死锁）**：`storyVolCardHtml` 在 `.sjda-volsub-item` 中检测子 L1 完好性，受损子 L1 显示 `已受损` 徽标与 `编辑`/`重生成` 按钮；`storyGenSummary({ regen: true })` 的 L2 分支拦截存在缺失或受损子卷的请求，提示先展开「查看原分卷」修复子卷，并返回 `{ ok: false, why: 'broken_children' }`。
3. **`script/src/07-ui-pages.js`（P1 · 自动封卷失败前提前推进 `autoSumAt`）**：移除 `storyMaybeAutoSummary()` 调用前提前写死 `st.autoSumAt = aiN`，改用内存态 `autoSumInFlightKey`（`chatKey + '|' + aiN`）防同轮并发/连触；仅在 `storyGenSummary` 成功时落盘 `autoSumAt`，单次失败下一轮可自然重试。
4. **`script/src/04-story-inject.js`（P2 · `storySortSums` 非传递性风险）**：`storySumSortKey` 新增 `tier: node.legacy ? 0 : 1`，`storySortSums` 改为严格全序字典序 `(tier, ev, fl, at, seq, sumIdx)` 比较。
5. **`script/src/07-ui-pages.js`（P2 · 卡片头部与最新卷重复「编辑」按钮）**：移除卡片头部 `编辑` 按钮（仅保留 `清空`）；最新根卷使用 `data-sjda-sumedit="1"`，其余分卷继续传 `s.id`。
6. **测试同步（`_test/test-story-volumes.mjs`）**：更新受损 L2 重生成链路断言（先拦 `broken_children` → 修子卷后 L2 仍降级不复活旧散文 → 再重生成 L2 恢复完好），新增第 30 轮失败不推进 `autoSumAt`、第 31 轮自动补触发封卷用例。
7. **构建同步**：`node ext/build-ext.mjs` 同步更新 `script/编辑器.src.js` 与 `ext/editor.js`。

## 验证摘要
- `node ext/build-ext.mjs --check` → PASS（`manifest.json` = `6.12.0`）。
- `node books/build.mjs --check` → PASS。
- `node _test/test-drift.mjs` → **57 通过 / 0 失败**（纯 LF、CSS 括号闭合、无反引号/反斜杠）。
- `node _test/test-story-volumes.mjs` → **13 通过 / 0 失败**。
- `node _test/test-v2.mjs` → **579 通过 / 0 失败**。
- 临时 `jsdom` 运行 `node _test/test-ui-v2.mjs`：`5u` 与 `5aa`（P0 sumedit）全部 **0 失败**。

## 备注
- 禁改文件清单 `git diff` 仍为零；未向仓库引入任何第三方依赖。
- 临时 `jsdom` 校验后已清理符号链接；`_test/test-ui-v2.mjs:2652`（既有 `openP()` 未定义）属任务外问题，未越权修改。
