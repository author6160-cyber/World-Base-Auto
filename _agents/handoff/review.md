# Review: T-011 (Round 1)

- **Verdict**: CHANGES_REQUESTED

## Checked Criteria
- [x] Layer 1 全通道防误建：`books/frag/03-写入格式.md`、`01-schema.js` `CAT_DEFAULT_PROMPTS`、`07-ui-pages.js` `recordBlock`、`10-subapi.js` `mgrSchemaText` & `mgrSystemPrompt` 全部到位且同源；`test-worldbook`（44/0）、`test-cats`（24/0）、`test-drift`（58/0）全绿。
- [x] Layer 2 报错可读性：`04-story-inject.js` `relUpsert` 与 `12-we-engine.js` `weRelKindFor` 准确附带双方分类并输出 `affil`/`place` 特化指引，兼容全部既有测试正则。
- [x] Layer 4 本地体检：`08-maint.js` `geo_looks_like_org` 精准命中机构误建且白名单排除房间/操场/城镇；按钮委托已在 `11-sheets-export.js` 注册；`REL_DEFS.affil` 未放宽，禁止清单零改动。
- [ ] **Layer 3 `migrateGeoToOrg` 与 `fbGeoToOrgTarget` 存在 3 项需修复缺陷（1 P0 崩溃 + 1 P1 玩家/路径漏匹配 + 1 P2 缓存安全）**。

## Issues & Required Fixes

1. **`script/src/02-store.js:1296`（P0 · 未定义函数崩溃）** — 当 `base.cats` 尚无 `势力组织` 分类时，代码调用了全仓未定义的 `uid('c')`，会直接抛出 `ReferenceError: uid is not defined`。
   - **修复要求**：改为既有分类 ID 工厂 **`newId('cat|势力组织')`**（对齐 `02-store.js:873`）；并在 `_test/test-v2.mjs` `§41` 补 1 条「`base.cats` 缺 `势力组织` 分类时调用 `migrateGeoToOrg` 自动补建分类并成功迁移」的断言。

2. **`script/src/07-ui-pages.js:940-952`（P1 · 玩家宏名 `<user>` 与地理路径漏识别）** — `fbGeoToOrgTarget` 自写了 `findExact(tok)` 按标题精确匹配，无法识别真机高频写法 `= <user>｜霍金斯中学｜隶属｜甲称:学生`（当玩家已改名时）以及地理路径 `霍金斯镇 > 霍金斯中学` 或分类前缀写法，导致反馈卡漏显「移至势力组织并重试」按钮。
   - **修复要求**：改为优先调用与 `weRelV2` 同源的 `weRelResolve(b, aTok)` / `weRelResolve(b, bTok)`（校验 `res && res.ok` 后取 `{ cat: res.cat, item: res.item }`）；在 `_test/test-v2.mjs` `§41` 补 1 条「`= <user>｜霍金斯镇 > 霍金斯中学｜隶属｜甲称:学生` 命中 `fbGeoToOrgTarget`」的断言。

3. **`script/src/07-ui-pages.js:969` & `script/src/08-maint.js:831`（P2 · 防止直接修改 `readBase()` 缓存对象）** — `readBase()` 返回的是 `baseInfoCache.info.base` 缓存引用，应先深拷贝 `const base = JSON.parse(JSON.stringify(readBase()));` 再传入 `migrateGeoToOrg`（与 `02-store.js:803` `mergeItems` 保持一致），避免异常路径污染缓存。

## Summary
T-011 整体四重防线完成度很高、测试扎实，但走查发现 `02-store.js:1296` 调用了不存在的 `uid('c')`（P0）、`fbGeoToOrgTarget` 未复用 `weRelResolve` 漏识别 `<user>` / 地理路径（P1）及 `readBase()` 缓存未先深拷贝（P2）；3 项均为几行级外科修复，改完重跑构建与测试即可通过。
