# Task T-013: 第二期优化——Token 预算分级压缩、动态规则瘦身与高频体验打磨（v6.19.0）

> 完整方案见：`_docs/方案-v6.19.0-Token预算分级压缩与高频体验打磨.md`（基于 `dev` `v6.18.0` 增量演进，严禁触碰 `main`）。

## 1. Goal（目标）
完成成熟期四期优化路线图**第二期（2/4）**，落地 **v6.19.0**：
1. **1A `<world_auto>` 零配置分级软预算（静默 LOD）+ 本地体检常驻大户转触发**：
   - `03-render-player.js` & `04-story-inject.js`：软上限 `WORLD_BUDGET_SOFT = 5000` 字（零配置，不增调参开关）；常规 `< 5000` 字输出 100% 不变；超限时对非核心保真条目静默分级降级（L1 折叠次要字段，L2 截断超长正文至 80 字），始终保真玩家/强注/在场/法则类/近期 Top 6 触发条目及全部关系行与秘密边界；
   - `08-maint.js` & `11-sheets-export.js`：`auditBaseLocal()` 新增 `perm_heavy`（`info`）常驻大户巡检（排除规则/律法/力量三类），体检弹窗支持一键「转标题触发」（`auditConvertToTitleTrigger`，带快照可撤销）。
2. **1B 主 API 动态规则 `recordBlock()` 去重瘦身**：
   - `07-ui-pages.js`：不动 `books/frag/*.md`，仅对 `recordBlock(hasBody, opts)` 去除与常驻世界书 `03-写入格式.md` 重复的规则文本，将 `【设定：…】` 提醒改为按需拼接（仅本轮用户输入含该标签时注入），常规无方向动态规则由 730 字压降至 **≤ 460 字**（压缩 ≥ 35%），同时 100% 保留全部防线与既有测试断言。
3. **4C 高频体验微打磨**：
   - `05-ui-core.js` / `09-panel.css` / `10-subapi.js` / `11-sheets-export.js` / `04-story-inject.js`：搜索栏下方新增快捷筛选胶囊（`本轮注入` / `已锁定` / `有秘密` / `已停用`），支持与搜索词 AND 组合筛选；
   - `11-sheets-export.js` / `13-templates-boot.js`：诊断日志弹窗新增「复制脱敏报告」按钮（`diagSanitizedReport()`，严格零隐私正文/角色名/秘密泄漏）。

## 2. Architecture & Key Contracts（硬性契约与红线）
- **严禁修改的文件（Out of Scope）**：
  - `books/**`、`index.js`、`style.css`、`桌面编辑器.html`、`README.md`
  - `script/src/01-schema.js`、`02-store.js`、`08b-graph-export.js`、`10b-assist.js`、`12-we-engine.js`
  - 严禁触碰 `main` 分支；严禁 `git push --force`；全仓保持纯 LF。
  - `script/src/09-panel.css` **严禁出现反引号 `` ` `` 或反斜杠 `\`**，所有花括号与 `@media` 严格闭合。
  - 严守 `废案.md §12`：禁止增加面向普通玩家的 LOD 调参输入框或楼层状态条。
- **关键契约（务必逐条遵守）**：
  1. **静默 LOD 软预算契约（`03-render-player.js`、`04-story-inject.js`）**：
     - `WORLD_BUDGET_SOFT = 5000`、`LOD_DROP_L1 = ['补充', '习惯', '性癖', '爱好', '衣装', '特殊功能']`、`LOD_CLIP_L2_KEYS = ['外貌', '介绍', '历史内容', '技能']`、`LOD_CLIP_L2_LEN = 80`。
     - `coreText(base, full, withHowto, withStory, keepPlayerInGod, opts)` 仅当 `opts && Number(opts.budget) > 0` 时启用 LOD；未传 `opts` 时（如副 API 管理员上下文 `mgrTieredBaseContext` / `mgrUserPrompt`、`sizeReport`、导出）**100% 全量渲染不受影响**。
     - `buildInjectProtectedIds(full, hits)` 保真集合必须包含：`PLAYER_ID`、`activeForceIds(full)`、`activeSceneWakeIds(full)`、全部 `世界规则`/`律法制度`/`力量体系` 条目、以及按 `hits[id]` 降序的前 6 条触发命中条目。
     - `itemRenderLines(..., lodOpts)` 与 `renderGeoLines(..., stat, lodOpts)` 与 `renderText(..., stat, lodOpts)` 完整透传 `lodOpts`；无论 L1 还是 L2，**关系行（`hang`）与秘密行（`renderSecretLines`）及 `INFO_BOUNDARY_LINE` 绝不裁减**。
     - `injectBody(baseOverride, budgetOverride)` 传入 `{ budget: (budgetOverride != null ? budgetOverride : WORLD_BUDGET_SOFT), protectedIds, statOut }`，并写入模块态 `lastInjectLod`（`{ level, rawLen, finalLen, saved }`）。
  2. **常驻大户体检与一键转触发契约（`08-maint.js`、`11-sheets-export.js`）**：
     - `auditBaseLocal(base, story)` 巡检 `perm_heavy`（`level: 'info'`）：严格排除 `世界规则` / `律法制度` / `力量体系` / `REL_CAT_NAME` / 停用 / 玩家 / 已有触发词条目；非规则常驻总字数 `>= 800` 或存在单条 `>= 220` 时，按 `itemCharCount` 降序取 Top 5 中单条 `>= 180` 字者逐条报出；非锁定条目带 `toTitleTrig: true`。
     - `auditConvertToTitleTrigger(itemId)`：拒绝锁定/玩家/关系/空标题/已有触发词条目；执行前 `pushSnapshot('体检：常驻转标题触发前')`；设 `it.trigger = [title]` 且若 `it.sticky == null` 设 `it.sticky = 2`；执行 `writeBase` + `inject()` + `openLocalAuditSheet()` + `rerender()`。
     - `11-sheets-export.js` 委托表注册 `'data-sjda-audittotrig': (v) => auditConvertToTitleTrigger(v)`。
  3. **`recordBlock(hasBody, opts)` 去重瘦身契约（`07-ui-pages.js`、`04-story-inject.js`）**：
     - `injectCore()` 传 `recordBlock(..., { hasUserSettingTag })`；不传 `opts` 时由 `recordBlock` 内部兜底读取 `extractInputTags(latestUserMessageText(), 'setting').length > 0`。
     - 常规无方向、无 `【设定】` 标签时 `recordBlock(true).length` 必须 **`<= 460`**（原 730 字，实降 ≥ 35%）。
     - **必须保留以下既有断言锚点**：
       - `<world_edit_rule>` / `</world_edit_rule>`；
       - 无方向含 `本轮最多 3 条新增` 与 `放宽到 5 条`；有方向含 `本轮最多 5 条新增`；
       - 当 `!isCatOff('势力组织') && !isCatOff('地理环境')` 时，原样保留 `机构归类：学校/医院/警局/公司` 防误建提醒；
       - 保留 `+ 只新建`、`~` 改已有、不许用「不详」覆盖已有值、及精简版 `=` 关系示例（遵守 `isCatOff` 过滤）；
       - `hasUserSettingTag === true` 时动态附加 1 句 `【设定：…】` 必落库提醒。
  4. **快捷筛选胶囊契约（`05-ui-core.js`、`09-panel.css`、`10-subapi.js`、`11-sheets-export.js`、`04-story-inject.js`）**：
     - 模块态 `quickFilter`（`''` | `'active'` | `'lock'` | `'secret'` | `'off'`），不落盘；`closePanel()`、切 tab、`CHAT_CHANGED` 同步置 `''`。
     - `viewOf()` 当 `searchQuery.trim() || quickFilter` 返回 `'search'`；`searchResultsHtml(base, rawQ, filterKey)` 支持关键词与筛选胶囊 AND 组合。
     - `data-sjda-qfilter` 注册到 `11-sheets-export.js` 委托表；点击已激活胶囊即切回 `''`，更新列表不丢搜索框焦点（`rerenderBody()` + 同步胶囊 `.on` 类与清除按钮显隐）；`data-sjda-searchclear` 同时清空 `searchQuery` 与 `quickFilter`。
  5. **脱敏排障报告契约（`11-sheets-export.js`、`13-templates-boot.js`）**：
     - `diagSanitizedReport()` 输出纯文本结构化报告，涵盖：版本/模式/视角/楼层数、8 类条数/停用数/常驻数/触发数/关系数/锁定数/秘密数、最近注入字数与 LOD 档位、`sjda_ops` 概览（basis/patches/dirPatches/org/mgrQueue/mgrLast 脱敏摘要）、本地体检分级计数、最近 10 条脱敏日志摘要；
     - **严禁包含**任何设定条目标题、字段正文、秘密正文、玩家名/资料或原始 `e.d`/`e.s` 文本；`mgrLast.err` 如存在须剔除书名号/引号内可能含实体名的片段（如替换为 `「*」`）并截断 ≤ 100 字。
     - 在 `openDiagLogSheet()` 页脚挂 `data-sjda-logreport="1"` 按钮并注册委托；`13-templates-boot.js` 暴露 `__sjdaDiagReport` 与 `__sjdaLastInjectLod`（`teardown()` 置 `null`）。

## 3. Ordered Steps（执行步骤）

1. **版本递增（`script/src/00-header.js`）**
   - `VERSION` 由 `'6.18.0'` 升至 `'6.19.0'`。

2. **实现 1A 静默 LOD 软预算（`script/src/03-render-player.js`、`script/src/04-story-inject.js`）**
   - `03-render-player.js`：新增 `WORLD_BUDGET_SOFT` / `LOD_DROP_L1` / `LOD_CLIP_L2_KEYS` / `LOD_CLIP_L2_LEN`；扩展 `itemRenderLines`、`renderGeoLines`、`renderText`、`coreText` 支持可选 `lodOpts` / `opts.budget` 两级静默压缩。
   - `04-story-inject.js`：新增 `buildInjectProtectedIds(full, hits)` 与 `lastInjectLod`；在 `injectBody(baseOverride, budgetOverride)` 中接入软预算并记录 `lastInjectLod`。

3. **实现 1A 常驻大户体检与一键转标题触发（`script/src/08-maint.js`、`script/src/11-sheets-export.js`）**
   - `08-maint.js`：`auditBaseLocal()` 新增第 10 项 `perm_heavy`；实现 `auditConvertToTitleTrigger(itemId)`；`openLocalAuditSheet()` 渲染「转标题触发」按钮（`data-sjda-audittotrig`）。
   - `11-sheets-export.js`：委托表注册 `'data-sjda-audittotrig'`。

4. **实现 1B `recordBlock()` 去重瘦身（`script/src/07-ui-pages.js`、`script/src/04-story-inject.js`）**
   - `07-ui-pages.js`：重构 `recordBlock(hasBody, opts)` 去重瘦身，按需拼接 `【设定：…】` 提醒，保留全部测试锚点与机构归类防线；确保常规无方向 `recordBlock(true).length <= 460`。
   - `04-story-inject.js`：`injectCore()` 传 `{ hasUserSettingTag }` 给 `recordBlock`。

5. **实现 4C 快捷筛选胶囊与一键复制脱敏排障报告（`05-ui-core.js`、`09-panel.css`、`10-subapi.js`、`11-sheets-export.js`、`04-story-inject.js`、`13-templates-boot.js`）**
   - `05-ui-core.js`：新增 `quickFilter`、`QUICK_FILTERS`、`quickFilterCounts(base)`；更新 `viewOf()`、`searchBarHtml()`、`searchResultsHtml()` 支持胶囊筛选与搜索词 AND 组合。
   - `09-panel.css`：新增 `.sjda-qfilters` / `.sjda-qchip` / `.sjda-qchip.on` 紧凑样式（禁反引号/反斜杠，括号闭合）。
   - `10-subapi.js` / `04-story-inject.js` / `11-sheets-export.js`：在 `closePanel()`、`CHAT_CHANGED`、切 tab、`data-sjda-searchclear` 同步重置 `quickFilter = ''`；注册 `data-sjda-qfilter` 委托。
   - `11-sheets-export.js`：实现 `diagSanitizedReport()` 与 `diagCopySanitized()`，接入 `openDiagLogSheet()` 页脚与 `data-sjda-logreport` 委托。
   - `13-templates-boot.js`：挂载 `__sjdaDiagReport`、`__sjdaLastInjectLod`、`__sjdaAuditToTrig`（`teardown()` 全量置 `null`）。

6. **构建与回归测试（`ext/build-ext.mjs`、`_test/test-v2.mjs`、`_test/test-ops-tools.mjs`）**
   - 运行 `node ext/build-ext.mjs` 同步产物与 `manifest.json`（`6.19.0`）。
   - 在 `_test/test-v2.mjs` 新增 **`§43`（v6.19.0 Token 预算 LOD、规则瘦身与快捷筛选/脱敏报告）**，覆盖：
     - 1A：低于软预算时输出 100% 不变；超限时 L1 折叠非保真条目次要字段、L2 截断超长正文至 80 字；玩家/强注/在场/世界规则/近期触发保真不降级；关系行与秘密边界完整保留；副 API 管理员上下文 `coreText(..., undefined)` 不受 LOD 影响；
     - 1B：`recordBlock(true)` 常规无方向字数 `<= 460`（且 `< 730 * 0.65`），保留 `本轮最多 3 条新增` / `放宽到 5 条` / `机构归类` / `isCatOff` 过滤；无 `【设定】` 时不含 `【设定：…】` 提醒、有 `【设定】` 时自动出现；
     - 4C：`searchResultsHtml` 4 种快捷胶囊（`active`/`lock`/`secret`/`off`）单独与叠加搜索词筛选准确；`diagSanitizedReport()` 包含版本/模式/统计/LOD/体检计数且**严禁泄漏**测试中的角色名、秘密内容与字段正文。
   - 在 `_test/test-ops-tools.mjs` 新增用例覆盖 `auditBaseLocal` `perm_heavy`（命中常驻大户、不误报世界规则/已有触发词条目、锁定条目不给转触发按钮）及 `auditConvertToTitleTrigger` 一键转换 + 快照可撤销。

## 4. Verification Commands（验证命令与预期输出）
- `node ext/build-ext.mjs --check` — 预期：全部产物 = 源，`manifest.json` = `6.19.0`，退出码 0。
- `node books/build.mjs --check` — 预期：产物 = 源，退出码 0。
- `node _test/test-drift.mjs` — 预期：0 失败（纯 LF、`09-panel.css` 括号与 `@media` 平衡）。
- `node _test/test-worldbook.mjs` — 预期：0 失败。
- `node _test/test-cats.mjs` — 预期：0 失败。
- `node _test/test-ops-tools.mjs` — 预期：0 失败（含新增 `perm_heavy` & `auditConvertToTitleTrigger` 用例）。
- `node _test/test-v2.mjs` — 预期：0 失败（含新增 `§43` 全部断言）。
- `node _test/audit-injection.mjs` — 预期：正常 1/8 条设定正文不变，动态规则字符由 730 实降至 ≤ 460（下降 ≥ 35%）。

## 5. Acceptance Criteria（验收标准）
- [ ] `<world_auto>` 软预算（5000 字）在超限时自动两级降级非保真条目、保真核心条目与全部关系/秘密边界，且中小库零变化、副 API 管理员全量不受影响。
- [ ] 本地体检准确检出非规则类常驻大户并支持一键「转标题触发」（带快照，锁定条目受保护）。
- [ ] `recordBlock()` 常规无方向字符压降至 ≤ 460（`audit-injection.mjs` 量化验证），按需注入 `【设定：…】` 提醒，全部既有断言与防误建护栏通过。
- [ ] 面板快捷筛选胶囊（4 态 + 组合搜索）与诊断页「复制脱敏报告」（严格零隐私泄漏）功能完整且按钮委托全部注册。
- [ ] 严禁修改文件 `git diff` 为零；`09-panel.css` 无反引号/反斜杠且括号平衡；全仓纯 LF；`manifest.json` 与 `VERSION` 均为 `6.19.0`；`main` 未触碰。

## 6. Escalation / Stop Conditions（熔断条件）
- 同一根因报错连续修复 2 次仍失败；
- 发现 `recordBlock()` 瘦身与现有未预见的测试强断言冲突；
- 需要修改禁止清单内文件或引入外部依赖。
