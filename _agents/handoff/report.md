# Worker Report — T-013（v6.19.0 第二期 Token 预算分级压缩、动态规则瘦身与高频体验打磨）

- **状态**：`READY_FOR_REVIEW`（Round 1）
- **分支**：`dev`（未触碰 `main`）
- **版本**：`6.18.0` → **`6.19.0`**（`script/src/00-header.js` + `manifest.json` 已同步）

## 改动文件清单（严禁清单文件 `git diff` 为零）
- `script/src/00-header.js`：`VERSION` 升至 `'6.19.0'`。
- `script/src/03-render-player.js`：新增 `WORLD_BUDGET_SOFT = 5000`、`LOD_DROP_L1`、`LOD_CLIP_L2_KEYS`、`LOD_CLIP_L2_LEN = 80`；扩展 `itemRenderLines` / `renderGeoLines` / `renderText` / `coreText` 支持可选两级静默 LOD（关系行与秘密行永不裁减；未传 `opts` 的副 API/导出路径 100% 全量不变）。
- `script/src/04-story-inject.js`：新增 `lastInjectLod` 与 `buildInjectProtectedIds(full, hits)`；`injectBody(baseOverride, budgetOverride)` 接入软预算；`injectCore()` 向 `recordBlock()` 传入 `{ hasUserSettingTag }`；`CHAT_CHANGED` 同步重置 `quickFilter = ''`。
- `script/src/08-maint.js`：`auditBaseLocal()` 新增 `perm_heavy`（`info`）常驻大户巡检（排除法则三类/关系/停用/玩家/已有触发词，锁定条目不给转触发按钮）；新增 `auditConvertToTitleTrigger(itemId)`（带快照可撤销、默认粘性 2）；`openLocalAuditSheet()` 渲染「转标题触发」按钮。
- `script/src/07-ui-pages.js`：`recordBlock(hasBody, opts)` 去重瘦身并按需拼接 `【设定：…】` 提醒，保留全部既有测试锚点与机构归类防误建提示；常规无方向动态规则由 **730 字 → 397 字（实降 45.6%）**。
- `script/src/05-ui-core.js` / `09-panel.css` / `10-subapi.js`：新增模块态 `quickFilter`、`QUICK_FILTERS`、`quickFilterCounts(base)`，更新 `viewOf()` / `searchBarHtml()` / `searchResultsHtml()` 支持 4 态胶囊与关键词 AND 组合；`09-panel.css` 新增 `.sjda-qfilters` / `.sjda-qchip` / `.sjda-qchip.on`（零反引号/反斜杠）；`closePanel()` 重置 `quickFilter`。
- `script/src/11-sheets-export.js`：新增 `diagSanitizedReport()` 与 `diagCopySanitized()`（纯统计 + 脱敏错误，使用真实函数 `readPlayMode()` 与 `readDiag()`，零标题/秘密/正文/原始日志泄漏）；`openDiagLogSheet()` 页脚增「复制脱敏报告」按钮；委托表注册 `data-sjda-logreport`、`data-sjda-audittotrig`、`data-sjda-qfilter`；切 tab / 清除搜索同步清空 `quickFilter`。
- `script/src/13-templates-boot.js`：挂载 `__sjdaDiagReport`、`__sjdaLastInjectLod`、`__sjdaAuditToTrig` 并在 `teardown()` 中置 `null`。
- `script/编辑器.src.js` / `ext/editor.js` / `manifest.json`：`node ext/build-ext.mjs` 同步生成。
- `_test/test-ops-tools.mjs`：新增 `perm_heavy` 与 `auditConvertToTitleTrigger` 回归用例。
- `_test/test-v2.mjs`：新增 `§43`（`43.1a–c` / `43.2a–b` / `43.3` / `43.4`）全覆盖 1A / 1B / 4C。

## 验证摘要（全部退出码 0）
- `node ext/build-ext.mjs --check`：PASS（全部产物 = 源，`manifest.json` = `6.19.0`）
- `node books/build.mjs --check`：PASS（产物 = 源）
- `node _test/test-drift.mjs`：PASS（纯 LF、`09-panel.css` 括号平衡）
- `node _test/test-worldbook.mjs`：PASS
- `node _test/test-cats.mjs`：PASS
- `node _test/test-ops-tools.mjs`：PASS（**41 通过 / 0 失败**）
- `node _test/test-v2.mjs`：PASS（**623 通过 / 0 失败**）
- `node _test/audit-injection.mjs`：PASS（动态规则 **730 → 397 字符，实降 45.6%**；玩家/观察/上帝总长各降 333 字符；`<world_auto>` 设定正文与副 API 模式零变化）

## 偏差说明
- 无架构/契约偏差；未触碰任何禁改文件与 `main`。
