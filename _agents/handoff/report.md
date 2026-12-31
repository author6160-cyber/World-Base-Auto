# Task T-011 执行汇报（Worker · Round 2）

- **状态**：`READY_FOR_REVIEW`
- **版本**：`6.17.0`（分支 `dev`，按 `review.md` Round 1 逐项修复）

## Round 2 修复清单
1. **P0 · `script/src/02-store.js`**：`migrateGeoToOrg` 自动补建缺失的 `势力组织` 分类时，由未定义的 `uid('c')` 改为既有工厂 `newId('cat|势力组织')`。
2. **P1 · `script/src/07-ui-pages.js`**：`fbGeoToOrgTarget` 改为优先复用 `weRelResolve(b, tok)`（兼容地理路径 `霍金斯镇 > 霍金斯中学` 与分类前缀写法），并针对玩家已改名导致 `titleHitsItem` 拒绝 `<user>` 的情况补充 `isUserMacroName(tok)` / `PLAYER_LEGACY_NAME` → `playerOf(b)` 兜底。
3. **P2 · `script/src/07-ui-pages.js` & `script/src/08-maint.js`**：`fbGeoToOrgAndRetry` 与 `auditMigrateGeoToOrg` 调用 `migrateGeoToOrg` 前先深拷贝 `JSON.parse(JSON.stringify(readBase()))`，防止异常路径污染 `readBase()` 缓存引用。
4. **回归断言 · `_test/test-v2.mjs` `§41`**：
   - `41.7`：验证 `base.cats` 缺少 `势力组织` 分类时 `migrateGeoToOrg` 自动补建并成功迁移；
   - `41.8`：验证玩家改名后 `= <user>｜霍金斯镇 > 霍金斯中学｜隶属｜甲称:学生` 准确命中 `fbGeoToOrgTarget`。

## 验证摘要
- `node ext/build-ext.mjs` / `node books/build.mjs --check` / `node ext/build-ext.mjs --check`：通过（`6.17.0`，产物 = 源）。
- `node _test/test-drift.mjs`：**58 通过 / 0 失败**。
- `node _test/test-ops-tools.mjs`：**38 通过 / 0 失败**。
- `node _test/test-v2.mjs`：**598 通过 / 0 失败**（含 `set -o pipefail`）。
- 禁止清单文件未触碰；`REL_DEFS.affil` 未放宽；`main` 分支未触碰。
