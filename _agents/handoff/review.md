# Review: T-001 (Round 2)

- **Verdict**: APPROVED

## Checked Criteria
- [x] **Fix 1（P0 关系上下文修复）**：`script/src/10-subapi.js:1811,1824` 已改为读取 `it.rel.a` / `it.rel.b`，恢复分层上下文 1 跳关联扩展与 `subBase` 关系保留；`_test/test-v2.mjs §37 H` 回归验证通过。
- [x] **Fix 2（P1 精简目录标签）**：`script/src/10-subapi.js:1841-1847` 已按 `orgCatalog` 同口径标注停用分类、`禁整`、`锁定`、`停用`（`x.item.on === false`）；`_test/test-v2.mjs §37 H` 回归验证通过。
- [x] **Fix 3（P1 场景回退边界）**：`script/src/04-story-inject.js:388-418` 中 `storyPruneDeadSceneLog` 与 `storyRollbackSceneForKeys` 均已改为仅当 `lastLog` 失效/命中时沿尾连续段回退 `st.scene`，保留 `userEdited` 守卫，编辑/删除历史中间楼层不再误覆盖末楼场景；`_test/test-v2.mjs §37 I` 验证通过。
- [x] **Fix 4（P1 重试与强制重跑并发保护）**：`script/src/10-subapi.js:2124-2144` 纠偏重试截断放宽至 1200 字并补齐 `floor_changed` 校验，`baseEditedWhileWaiting` 去掉 `!opts.force &&`；`_test/test-v2.mjs §37 J` 验证通过。
- [x] **Fix 5（P2 切聊天清状态 + 就地刷新）**：`script/src/04-story-inject.js:1464` `CHAT_CHANGED` 已清空 `UI.nextKeepDraft / nextPrev / mgrDetail`；`script/src/05-ui-core.js:1551-1581` 新增 `refreshNextDraftUi()` 并在 `11-sheets-export.js:1837,1868,1871` 接入，不整页重绘免失焦；`_test/test-ui-v2.mjs 5ae` 验证通过。
- [x] **独立复跑验证**：`ext/build-ext.mjs --check`、`books/build.mjs --check`、`test-drift.mjs`（54/0）、`test-v2.mjs`（533/0）、`audit-injection.mjs`（加载 `v6.8.0`）全部通过；Worker 全量 26 支 1565 项 0 失败 0 SKIP；`main` 未触碰。

## Summary
Round 1 发现的全部 5 项内部逻辑缺陷均已精确修复并补齐回归测试，所有构建守卫与核心用例复跑通过。T-001（v6.8.0）验收通过（APPROVED / DONE），可在 `dev` 上供酒馆体验或等待用户确认解禁后合入 `main`。
