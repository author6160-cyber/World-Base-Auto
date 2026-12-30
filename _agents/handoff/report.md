# Execution Report: T-001 (Round 2)

- **Mode**: planned
- **Status**: READY_FOR_REVIEW（Round 1 验收 5 项缺陷已全部修复，等待 Planner 复验）
- **Branch / Version**: `dev` / `6.8.0`（`main` 未触碰）

## Changed Files
| File | Summary |
| :--- | :--- |
| `script/src/10-subapi.js` | 修复 `mgrTieredBaseContext` 读取 `it.rel.a` / `it.rel.b`（恢复关系保留与 1 跳扩展）；精简目录按 `orgCatalog` 同口径标注停用分类、`禁整`、`锁定`、`停用`（`x.item.on === false`）；纠偏重试输入放宽至 `1200` 字并补 `floor_changed` 校验；`baseEditedWhileWaiting` 去掉 `!opts.force &&` 保护强制重跑期间手改。 |
| `script/src/04-story-inject.js` | `storyPruneDeadSceneLog` 与 `storyRollbackSceneForKeys` 改为仅当 `sceneLog` 尾部最新条目失效/命中时沿尾连续段回退 `st.scene`（保留 `userEdited` 守卫，删/编中间楼层不动当前场景）；`CHAT_CHANGED` 补清 `UI.nextKeepDraft` / `UI.nextPrev` / `UI.mgrDetail`。 |
| `script/src/05-ui-core.js` | 新增 `refreshNextDraftUi()`，就地更新未保存徽标 `[data-sjda-nbstatus]` 与 `[data-sjda-nextprevbox]` 预览（不整页 `rerender` 免失焦）。 |
| `script/src/11-sheets-export.js` | 在 `beat-text`（`input`）、`beat-type` / `beat-actor`（`change`）回调中调用 `refreshNextDraftUi()`。 |
| `_test/test-v2.mjs` / `_test/test-ui-v2.mjs` | 新增 `§37 H/I/J`（关系 1 跳、精简目录标签、中间楼层编辑不回退/末楼删除回退、重试 `floor_changed`、强制重跑手改保护）与 `5ae` 就地刷新/切聊天清状态断言；已重建 `script/编辑器.src.js` 与 `ext/editor.js`。 |

## Verification Results
| Command | Result | Note |
| :--- | :--- | :--- |
| `node ext/build-ext.mjs --check` | PASS | `rules.js` / `editor.js` / `manifest.json` 全部对齐（`6.8.0`） |
| `node books/build.mjs --check` | PASS | 世界书 3 条 2803 字，与 `books/frag` 同步 |
| `node _test/test-drift.mjs` | PASS | 54 / 0 |
| `node _test/test-v2.mjs` | PASS | 533 / 0（含 `§37 H/I/J`） |
| `node _test/test-ui-v2.mjs`（`ST_JSDOM_URL`） | PASS | 359 / 0（含 `5ae` 就地刷新与切聊天重置） |
| 全量 26 支 `_test/test-*.mjs` | PASS | **26 支共 1565 项 0 失败 0 SKIP** |
| `node _test/audit-injection.mjs` | PASS | 正常输出，加载 `v6.8.0` |

## Deviations / Notes
- 无偏差。Round 1 的 5 项缺陷均已按 `review.md` 精确落点修复并补齐回归用例。
