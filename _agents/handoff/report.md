# Task T-011 执行汇报（Worker · Round 1）

- **状态**：`READY_FOR_REVIEW`
- **版本**：`6.16.0` → `6.17.0`（分支 `dev`）
- **归档方案**：`_docs/方案-v6.17.0-机构地理防误建与一键迁移纠偏.md`

## 改动文件清单
- `script/src/00-header.js`：`VERSION` 升至 `'6.17.0'`。
- `books/frag/03-写入格式.md` & `script/src/01-schema.js`：同步更新 `地理环境` / `势力组织` 键行与 `CAT_DEFAULT_PROMPTS`，明确学校/医院/警局/公司等有人员编制机构一律建入 `势力组织` 再用 `位置` 挂地理（无 ASCII 双引号）。
- `script/src/07-ui-pages.js`：
  - `recordBlock()` 追加 `机构归类` 防误建行（两类均启用时）。
  - 实现 `fbGeoToOrgTarget(x, base)` 与 `fbGeoToOrgAndRetry(id)`（修复 `weParseLine` 返回结构判断 `op.sym === '=' && !op.del`，并对无 DOM 场景 `try/catch` 包裹 `rerender()`）；在 `fbCardsHtml()` 渲染 `移至势力组织并重试`（`data-sjda-fbgeo2org`）。
- `script/src/10-subapi.js`：`mgrSchemaText()` 追加 `归类边界（防误建）` 说明（同步覆盖管理员/方向/助手/开局拆解）；`mgrSystemPrompt()` `【固定关系八种】` 末尾追加 `隶属` 写入前自查护栏。
- `script/src/04-story-inject.js` & `script/src/12-we-engine.js`：新增 `relEndLabel(loc)`；`relUpsert` 与 `weRelKindFor` 报错附带双方实际分类（角色带 `·人物`/`·动物`），并对 `affil` 撞 `地理环境`、`place` 撞双 `地理环境` 追加直击根因提示，保留原有 `不允许「X」关系` 与 `可用：` 锚点。
- `script/src/02-store.js`：新增 `guessOrgSubByTitle(title)` 与 `migrateGeoToOrg(base, itemId, opts)`（保留 id/title/trigger/sticky/follow/on/orgLock、地理子节点上提、原上级升格 `位置` 边、无上级保留方位至介绍、合法边保留、非法边 `pushTrash`、锁定与重名守卫）。
- `script/src/08-maint.js`：`auditBaseLocal()` 新增 `geo_looks_like_org`（`warn`，排除纯空间/房间/城镇尾缀）；`openLocalAuditSheet()` 渲染 `移至势力组织`（`data-sjda-auditgeo2org`）；实现 `auditMigrateGeoToOrg(itemId)`（留快照 + `try/catch rerender`）。
- `script/src/11-sheets-export.js`：注册 `data-sjda-fbgeo2org` 与 `data-sjda-auditgeo2org` 点击事件委托。
- 产物同步：经 `node books/build.mjs` 与 `node ext/build-ext.mjs` 同步 `books/世界基底-自动-世界书.json`、`ext/rules.js`、`ext/editor.js`、`script/编辑器.src.js`、`manifest.json`（`6.17.0`）。
- `_test/test-v2.mjs` & `_test/test-ops-tools.mjs`：新增 `§41`（全通道防误建、报错标分类、迁移全分支、霍金斯中学一键迁移+重试闭环）及 `geo_looks_like_org` 巡检/一键清理测试。

## 验证摘要
- `node books/build.mjs --check`：通过（3 条 / 3113 字，产物 = 源）。
- `node ext/build-ext.mjs --check`：通过（`manifest.json` = `6.17.0`，产物 = 源）。
- `node _test/test-worldbook.mjs`：**44 通过 / 0 失败**。
- `node _test/test-cats.mjs`：**24 通过 / 0 失败**。
- `node _test/test-drift.mjs`：**58 通过 / 0 失败**。
- `node _test/test-ops-tools.mjs`（`set -o pipefail`）：**38 通过 / 0 失败**。
- `node _test/test-v2.mjs`：**596 通过 / 0 失败**。
- `ST_JSDOM_URL=file:///tmp/st-jsdom/node_modules/jsdom/lib/api.js node _test/test-extension.mjs`：**113 通过 / 0 失败**。

## 约束核对
- `REL_DEFS.affil` 未放宽；禁止清单文件 `git diff` 为零；全仓纯 LF；`main` 未触碰。
