# Review: T-006 (Round 2)

- **Verdict**: APPROVED

## Checked Criteria
- [x] **P1 · 过时 L2 静默复活守卫**（`script/src/04-story-inject.js:515-537`）：`storyIsSumIntact` 对 `level === 2` 已补齐 `child.at > node.at` 与 `eventIds` 全量存活及子卷集合一致性校验；重生成受损 `v1` 后 `l2` 保持降级不复活旧散文，仅在重生成 `l2` 后恢复完好。
- [x] **P1 · 受损 L2 子卷修复入口与受损拦截**（`script/src/07-ui-pages.js:76-89, 335-343`）：L2 展开子卷区为受损子 L1 补齐 `已受损` 徽标与 `编辑`/`重生成` 按钮；直接重生成含缺失或受损子卷的 L2 会拦截调用、提示修复子卷并返回 `{ ok: false, why: 'broken_children' }`。
- [x] **P1 · 自动封卷失败不提前推进 `autoSumAt`**（`script/src/07-ui-pages.js:589-613`）：已改为内存态 `autoSumInFlightKey`（`finally` 释放）+ 成功落盘后才写 `autoSumAt`；第 30 轮失败后第 31 轮可正常补触发封卷。
- [x] **P2 · `storySortSums` 严格全序**（`script/src/04-story-inject.js:458-473`）：按 `(tier, ev, fl, at, seq, sumIdx)` 字典序稳定排序，彻底消除非传递风险且旧版迁移卷恒排最前。
- [x] **P2 · 去重头部重复「编辑」按钮**（`script/src/07-ui-pages.js:100, 162`）：头部仅保留 `清空`，最新根卷携带 `data-sjda-sumedit="1"`（兼容既有测试）。
- [x] **构建、守卫、回归与红线**：`node ext/build-ext.mjs --check`（`6.12.0`）、`node books/build.mjs --check`、`test-drift.mjs`（57/0）、`test-story-volumes.mjs`（13/0）、`test-v2.mjs`（579/0）全部通过；禁改文件清单零改动；未触碰 `main`。

## Summary
Round 1 提出的全部 5 项缺陷均已精准修复并由专项自动化回归闭环验证。T-006（v6.12.0）复验通过，置为 `DONE`，可在酒馆 `dev` 分支真机实测。
