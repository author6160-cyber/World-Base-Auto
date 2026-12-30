# Execution Report: T-001 (Round 1)

- **Mode**: planned
- **Status**: READY_FOR_REVIEW（等待 Planner 验收）
- **Branch / Version**: `dev` / `6.8.0`（`main` 未触碰）

## Changed Files
| File | Summary |
| :--- | :--- |
| `script/src/04-story-inject.js` | 扩展 `actor` / `keep` / `nextLast` / `sceneLog` 与 `restoreLastNextStory`；支持 `在场+` / `在场-` 与角色名容错；删楼/重跑/撤销回退场景（尊重手改）；事件截断放宽至 70 字 + 相似度去重；`STORY_AUTO_SUM_EVENTS = 12`；`nextStoryBlock` 支持角色主体、篇幅锚定与视角优先级说明（保留原顺序锚点）。 |
| `script/src/07-ui-pages.js` | `storySummaryCardHtml` 提示与 `storyMaybeAutoSummary` 同步支持「每 20 轮或未总结满 12 条」触发。 |
| `script/src/10-subapi.js` | 扩展 `mgrCfg`（`tidyWithFloor: false` / `autoWriteWorld` / `autoWriteStory` / `retryOnBadFormat`）；新增 `mgrRunning`、`mgrFloorDialogueParts`、`mgrTieredBaseContext`（含停用分类标注）、`mgrExtractSections`（`<world_edit>` + `<story_edit>` 双分区，向下兼容旧格式）；`mgrRunFloor` 接入单次格式纠偏重试、并发手改保护与细粒度 `mgrLast`；`mgrUndoFloor` 识别 `sceneLog`；`cfgPageHtml` 展示 4 项新开关。 |
| `script/src/12-we-engine.js` | `weApply` 上限判定改为 `done.length >= maxOps \|\| done.length + skip.length >= maxOps * 3`，防止跳过行挤占有效 `=` 关系配额。 |
| `script/src/05-ui-core.js` | 剧情页顶部新增 `.sjda-mgrbar`（非 `.sjda-pfcard`）及明细/重跑/撤销；下一步剧情新增角色主体下拉、行内 `＋` 插拍、恢复上次、保留直到手动清空、批量拆拍浮层、预览注入折叠与未保存徽标。 |
| `script/src/11-sheets-export.js` | 绑定 `beat-actor`、`beatinsert`、`nextrestore`、`nextsplit`/`nextsplitok`、`nextkeep`、`nextprev`、`mgrdetail` 及配置页 4 个新开关。 |
| `script/src/09-panel.css` | 补充 `.sjda-mgrbar` / `.sjda-mgrdetail` / `.sjda-nbactor` / `.sjda-nbstatus` / `.sjda-nbprev` 样式。 |
| `script/src/00-header.js` / `manifest.json` | 版本号升至 `6.8.0`，已重建 `script/编辑器.src.js` 与 `ext/editor.js`。 |
| `_test/test-v2.mjs` / `_test/test-ui-v2.mjs` | 更新因分层上下文 / 默认增量 / 重试 / 场景回退 / `mgrLast.skips` 有意变更的旧断言；新增 `§37`（12 项）与 `5ae`（10 项）。 |

## Verification Results
| Command | Result | Note |
| :--- | :--- | :--- |
| `node ext/build-ext.mjs --check` | PASS | `rules.js` / `editor.js` / `manifest.json` 全部对齐（`6.8.0`） |
| `node books/build.mjs --check` | PASS | 世界书 3 条 2803 字，与 `books/frag` 同步 |
| `node _test/test-drift.mjs` | PASS | 54 / 0（纯 LF、CSS 括号、`CAT_DEFS` 一致性全过） |
| `node _test/test-v2.mjs` | PASS | 527 / 0（含 `§36` 与新增 `§37`） |
| `node _test/test-ui-v2.mjs`（`ST_JSDOM_URL`） | PASS | 357 / 0（含 4 张 `.sjda-pfcard` 断言与新增 `5ae`） |
| 全量 26 支 `_test/test-*.mjs` | PASS | **26 支共 1557 项 0 失败 0 SKIP**（含 `test-cats` 24 / `test-desktop` 199 / `test-extension` 69 / `test-worldbook` 44 / `test-worldbook-sync` 43 / `test-world-edit` 13） |
| `node _test/audit-injection.mjs` | PASS | 正常输出，加载 `v6.8.0` |

## Deviations / Notes
- 除计划列明的 `test-v2.mjs` L1767 / L2518 外，同步更新了另外 3 处因默认启用分层上下文 / `retryOnBadFormat` / `mgrLast.skips` 而有意变化的旧断言（L1634 分层上下文标题、L1685 单次格式失败测试显式关重试、L1748 断言 `mgrLast.skips` 含 `禁止整理`、L1904 分层模式玩家块断言）；`mgrTieredBaseContext` 补上停用分类标注，使 `test-cats.mjs` 24/0 全过。
- `nextStoryBlock` 保留了「不要调换顺序或跳过关键节拍」原锚点句，避免破坏 `§36` 回归断言。
- `jsdom` 仅临时安装于 `/tmp/jsdom-test`（未修改仓库依赖或 `package.json`）。
