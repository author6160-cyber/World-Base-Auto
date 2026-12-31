# Task T-011: 机构 vs 地理防误建四重防线 + 关系报错标明分类 + 反馈卡/体检一键无损迁移（v6.17.0）

> 完整归档方案见：`_docs/方案-v6.17.0-机构地理防误建与一键迁移纠偏.md`（基于 `dev` `v6.16.0` 增量演进，绝不放宽 `REL_DEFS.affil` 关系模型）。

## 1. Goal（目标）
针对真机第 29 楼实测反馈（`霍金斯中学` 被误建进 `地理环境`，导致 `= 克拉克老师｜霍金斯中学｜隶属｜甲称:科学老师` 被挡下），在 `dev` 落地 **v6.17.0** 四重防线：
1. **事前强防误建（全通道统一口径）**：在常驻写入协议（`books/frag/03-写入格式.md` + `01-schema.js` `CAT_DEFAULT_PROMPTS`）、主 API 动态块（`07-ui-pages.js` `recordBlock`）与副 API 共用模板（`10-subapi.js` `mgrSchemaText` & `mgrSystemPrompt`，同步覆盖副 API 管理员 / 设定方向 / 设定助手 / 开局拆解）明确「有师生/职员/成员编制的机构（学校/医院/警局/公司/教会/宗门等）一律建入 `势力组织` 再用 `位置` 挂地理，不要只建进 `地理环境`」。
2. **事中报错一眼看懂**：`12-we-engine.js` `weRelKindFor` 与 `04-story-inject.js` `relUpsert` 报错附带双方实际分类（如 `（角色·人物）` / `（地理环境）`），并对 `隶属` 撞 `地理环境`、`位置` 撞双 `地理环境` 追加直击根因的提示。
3. **事后一键无损纠偏**：在 `02-store.js` 实现纯本地无损迁移 `migrateGeoToOrg`（带地理子节点上提、原上级自动升格为 `位置` 关系、合法关系保留、不兼容旧边入回收站、快照可撤销），并接入反馈卡 **`移至势力组织并重试`** 按钮（点 1 下即完成迁移 + 补建原被挡下的 `隶属` 关系）。
4. **存量误建零 LLM 扫描**：`08-maint.js` `auditBaseLocal` 新增 `geo_looks_like_org`（`warn`）巡检项，体检弹窗内直接提供 **`移至势力组织`** 一键清理存量误建。

## 2. Architecture & Key Contracts（硬性契约与红线）
- **严禁修改的文件（Out of Scope）**：
  - `books/frag/01-遵守法则.md`、`books/frag/02-最高铁律.md`、`books/sub/*.md`、`books/skeleton.json`、`books/entries.json`
  - `index.js`、`style.css`、`桌面编辑器.html`
  - `script/src/03-render-player.js`、`script/src/05-ui-core.js`、`script/src/08b-graph-export.js`、`script/src/09-panel.css`、`script/src/10b-assist.js`、`script/src/13-templates-boot.js`
  - **绝不放宽 `REL_DEFS.affil`**（仍严格为 `角色·人物 ↔ 势力组织`）；绝不对 `+ 地理环境` 做硬拦截。
  - **严禁触碰 `main` 分支**；严禁 `git push --force`。
- **关键契约（务必逐条遵守）**：
  1. **世界书与 `CAT_DEFAULT_PROMPTS` 严格同源**：
     - `books/frag/03-写入格式.md` **严禁出现 ASCII 双引号 `"`**（统一用中文引号或无引号），保留 `  地理环境（必填：介绍。可写 位置:方位`、`  势力组织（必填：介绍。可写 类型:...` 前缀及 13 个二级枚举、保留 `- 地理：需要上级时才建上级` 行；
     - `script/src/01-schema.js` `CAT_DEFAULT_PROMPTS['地理环境']` 与 `CAT_DEFAULT_PROMPTS['势力组织']` 必须与 `node ext/build-ext.mjs` 生成的 `ext/rules.js` 逐字一致；
     - 修改 `books/frag/03-写入格式.md` 后**必须先后运行 `node books/build.mjs` 和 `node ext/build-ext.mjs`**。
  2. **关系报错向后兼容**：
     - 辅助 `relEndLabel(loc)` 返回 `loc.cat + (loc.cat === '角色' && loc.item && loc.item.sub ? ('·' + loc.item.sub) : '')`；
     - `weRelKindFor` 与 `relUpsert` 报错保留 `不允许「X」关系` 与 `可用：...` 锚点（保证既有正则 `/不允许/`、`/不允许「位置」关系/`、`/不允许「归属」关系/` 100% 通过）；
     - 特化提示仅针对：`kind === 'affil'` 遇 `角色·人物` + `地理环境`；`kind === 'place'` 遇 `地理环境` + `地理环境`。
  3. **`migrateGeoToOrg(base, itemId, opts)` 无损契约（`02-store.js`）**：
     - 守卫检查：条目须在 `地理环境` 下、非关系/非玩家、`it.lock !== true`、`!isCatOff('势力组织')`、且 `势力组织` 下不存在同名条目（重名时返回 `{ ok: false, why: '势力组织下已存在同名条目「...」，请用合并功能处理' }`）；
     - 保留原 `id`、`title`、`trigger`、`sticky`、`follow`、`on`、`orgLock`；字段转为 `{ '介绍': String((it.fields && it.fields['介绍']) || '').trim() || '不详' }`；
     - 原 `oldParentId = String(it.parent || '')` 清空 `it.parent`；所有 `parent === it.id` 的地理子条目上提挂至 `oldParentId`（无有效上级则删 `parent`），零悬空 `parent`；
     - 移出 `地理环境.items`、加入 `势力组织.items`，`sub = opts.sub || guessOrgSubByTitle(it.title)`；
     - 遍历既有涉及 `it.id` 的关系边：仍满足 `relEndsOk`（如 `about`）原样保留；不再合法的边（如旧 `addr`/`place`）移出关系表并调用 `trashPush` 进回收站（可恢复）；
     - 若 `oldParentId` 指向有效地理条目，自动 `relUpsert(base, 'place', it.id, oldParentId, oldPosText, '', { dry: true })` 升格为 `位置` 关系；若无有效上级但 `oldPosText` 非空，追加至 `介绍`（`（位置：${oldPosText}）`）防丢信息。
  4. **反馈卡与体检联动契约（`07-ui-pages.js`、`08-maint.js`、`11-sheets-export.js`）**：
     - 反馈卡 `fbGeoToOrgTarget(fbItem, base)` 仅在 `fbItem.state === 'open'`、有 `raw`、解析为 `rel` 且意图为 `隶属`（明确 `隶属` 或无类型词带 `甲称`）、`A` 为 `角色·人物`、`B` 在 `地理环境` 且非锁定、且 `势力组织` 未停用且无同名时展示 `移至势力组织并重试`（`data-sjda-fbgeo2org`）；
     - 两种入口（`fbGeoToOrgAndRetry` 与 `auditMigrateGeoToOrg`）执行前均先调用 `pushSnapshot`（支持撤销），执行后 `writeBase` + `inject()` + `rerender()`；
     - 所有新增 `data-sjda-*` 按钮必须同步注册到 `11-sheets-export.js` 委托表（杜绝死按钮）。

## 3. Ordered Steps（执行步骤）

1. **版本递增与常驻协议/默认提示词防误建（`00-header.js`、`books/frag/03-写入格式.md`、`01-schema.js`）**
   - `script/src/00-header.js`：`VERSION` 升至 `'6.17.0'`。
   - `books/frag/03-写入格式.md`：更新第 14 行（`地理环境`）与第 16 行（`势力组织`）键行，明确机构 vs 地理归类边界（严禁 ASCII 双引号）。
   - `script/src/01-schema.js`：同步更新 `CAT_DEFAULT_PROMPTS['地理环境']` 与 `CAT_DEFAULT_PROMPTS['势力组织']`。

2. **主 / 副 API 提示词防误建（`07-ui-pages.js`、`10-subapi.js`）**
   - `script/src/07-ui-pages.js` `recordBlock()`：当 `!isCatOff('势力组织') && !isCatOff('地理环境')` 时，追加 1 行 `机构归类` 防误建提醒。
   - `script/src/10-subapi.js`：
     - `mgrSchemaText()` 末尾（当两类均未停用时）追加 `归类边界（防误建）` 说明（自动同步覆盖副 API 管理员、设定方向、设定共创助手 `10b-assist` 与开局冷启动拆解）；
     - `mgrSystemPrompt()` `【固定关系八种】` 末尾追加 1 句 `隶属` 写入前自查护栏。

3. **关系报错附带双方实际分类与特化指引（`04-story-inject.js`、`12-we-engine.js`）**
   - `script/src/04-story-inject.js` `relUpsert()` 与 `script/src/12-we-engine.js` `weRelKindFor()`：报错端点附带 `（分类）`（角色带 `·人物`/`·动物`），并对 `affil` 遇 `角色·人物`+`地理环境`、`place` 遇双 `地理环境` 追加直击根因提示。

4. **无损迁移引擎、反馈卡一键纠偏与本地体检巡检（`02-store.js`、`07-ui-pages.js`、`08-maint.js`、`11-sheets-export.js`）**
   - `script/src/02-store.js`：实现 `guessOrgSubByTitle(title)` 与 `migrateGeoToOrg(base, itemId, opts)`。
   - `script/src/07-ui-pages.js`：实现 `fbGeoToOrgTarget(x, base)`、`fbGeoToOrgAndRetry(id)`，并在 `fbCardsHtml()` 为命中项渲染 `移至势力组织并重试`（`data-sjda-fbgeo2org`）按钮。
   - `script/src/08-maint.js`：在 `auditBaseLocal()` 新增 `geo_looks_like_org`（`warn`）巡检（带纯空间/房间尾缀白名单排除误报），在 `openLocalAuditSheet()` 渲染 `移至势力组织`（`data-sjda-auditgeo2org`）按钮，并实现 `auditMigrateGeoToOrg(itemId)`。
   - `script/src/11-sheets-export.js`：注册 `'data-sjda-fbgeo2org'` 与 `'data-sjda-auditgeo2org'` 点击事件委托。

5. **构建与回归测试（`books/build.mjs`、`ext/build-ext.mjs`、`_test/test-v2.mjs`、`_test/test-ops-tools.mjs`）**
   - 先运行 `node books/build.mjs`，再运行 `node ext/build-ext.mjs` 同步全部产物与 `manifest.json`（`6.17.0`）。
   - 在 `_test/test-v2.mjs` 新增 `§41`：
     - 覆盖 `mgrSchemaText()` / `mgrSystemPrompt()` / `recordBlock()` 含机构归类防误建提示；
     - 覆盖 `weRelKindFor` 与 `relUpsert` 报错附带双方分类及 `隶属` 撞 `地理环境` / `位置` 撞双 `地理环境` 特化提示；
     - 覆盖 `guessOrgSubByTitle`、`migrateGeoToOrg` 全分支（保留 ID/触发词、地理子节点上提、原上级转 `位置` 边、原无上级保留方位到介绍、`about` 保留、旧 `addr` 进回收站、锁定拒绝、同名拒绝）；
     - 覆盖真实复现场景：`克拉克老师（角色·人物）` + `霍金斯中学（地理环境，上级霍金斯镇）` 触发 `隶属` 被挡进反馈 → `fbGeoToOrgTarget` 命中 → `fbGeoToOrgAndRetry` 一键迁移至 `势力组织·学校` + 自动挂 `= 霍金斯中学｜霍金斯镇｜位置` + 补建 `= 克拉克老师｜霍金斯中学｜隶属｜甲称:科学老师` + 关闭反馈卡 + 留快照可撤销。
   - 在 `_test/test-ops-tools.mjs` 新增用例覆盖 `auditBaseLocal` `geo_looks_like_org`（命中 `霍金斯中学` / `圣玛丽医院`，不误报 `霍金斯镇` / `科学教室` / `中学操场`）及 `auditMigrateGeoToOrg` 一键清理。

## 4. Verification Commands（验证命令与预期输出）
- `node books/build.mjs --check` — 预期：世界书产物 = 源，退出码 0。
- `node ext/build-ext.mjs --check` — 预期：全部产物 = 源，`manifest.json` = `6.17.0`，退出码 0。
- `node _test/test-worldbook.mjs` — 预期：0 失败（无 ASCII 双引号、体量 ≤ 7000、13 枚举完整）。
- `node _test/test-cats.mjs` — 预期：0 失败。
- `node _test/test-drift.mjs` — 预期：0 失败（`CAT_DEFAULT_PROMPTS` 一致、纯 LF）。
- `node _test/test-ops-tools.mjs` — 预期：0 失败 0 SKIP。
- `node _test/test-v2.mjs` — 预期：0 失败 0 SKIP。
- `for f in _test/test-*.mjs; do node "$f" || exit 1; done` — 预期：全仓测试 **0 失败**（注：无 jsdom 环境或 `_test/test-ui-v2.mjs:2652` 既有 `openP` 夹具问题如实注明）。

## 5. Acceptance Criteria（验收标准）
- [ ] 主 API 写入协议（`books/frag/03-写入格式.md`、`01-schema.js`、`07-ui-pages.js`）与副 API 共享模板（`10-subapi.js`，同步覆盖管理员/方向/助手/开局拆解）均清晰写明机构 vs 地理归类边界，且 `test-worldbook` / `test-cats` / `test-drift` 全绿。
- [ ] `weRelKindFor` 与 `relUpsert` 报错准确附带双方实际分类，并对 `隶属` 撞 `地理环境`、`位置` 撞双 `地理环境` 输出直击根因提示，不破坏既有测试锚点。
- [ ] `migrateGeoToOrg` 实现纯本地无损迁移（地理子节点上提、原上级转 `位置` 边、不兼容旧边入回收站、锁定/重名守卫），反馈卡「移至势力组织并重试」一键闭环且留快照可撤销。
- [ ] 零 LLM 本地体检可精准检出 `霍金斯中学` 类存量误建（且不误报房间/操场/城镇）并提供一键「移至势力组织」。
- [ ] 严禁修改文件 `git diff` 为零；`REL_DEFS.affil` 未放宽；全仓纯 LF，`main` 未触碰。

## 6. Escalation / Stop Conditions（熔断条件）
- 同一根因报错连续修复 2 次仍失败；
- 发现修改 `books/frag/03-写入格式.md` 触发 `test-worldbook.mjs` / `test-cats.mjs` 无法协调的硬断言冲突；
- 需要修改禁止清单内文件或引入外部依赖。
