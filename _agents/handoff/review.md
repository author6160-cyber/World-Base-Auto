# Review: T-001 (Round 1)

- **Verdict**: CHANGES_REQUESTED

## Checked Criteria
- [x] 下一步剧情支持 `nextLast` 恢复上次、`keep` 持续保留、`actor` 角色主体、行内插拍、批量拆拍、注入预览、未保存徽标，并兼容旧单段数据（`04-story-inject.js`、`05-ui-core.js`、`test-v2 §36/§37`、`test-ui-v2 5ae`）。
- [x] 副 API 单次调用双分区协议（`<world_edit>` + `<story_edit>`，向下兼容旧格式）、前情/本轮硬隔离、默认关闭每轮顺手整理整库、`weApply` 跳过行不挤占关系配额、`@ 事件` 70 字截断与相似度去重、未总结 12 条自动触发大总结、剧情页顶部 `.sjda-mgrbar` 摘要条。
- [x] 构建与守卫验证通过（`build-ext --check`、`books/build --check`、`test-drift` 54/0、`test-v2` 527/0）。
- [ ] **存在 5 处内部逻辑缺陷（含 1 处 P0 关系上下文丢失 Bug），需返工修复后复验**。

## Issues & Required Fixes
1. **`script/src/10-subapi.js:1808-1830`（P0 — 分层上下文读取关系字段错误，导致所有关系被剥离）**
   - `mgrTieredBaseContext` 在 L1811 与 L1824 读取 `it.a` / `it.b`，但本仓库关系条目的端点实际存在 **`it.rel.a` / `it.rel.b`**（对照同文件 `orgCatalog` L532）。导致 1 跳相邻关系扩展永不触发，且 `subBase` 把所有已有关系全部过滤掉，默认模式下副 API 完全看不到既有关系。
   - **修复要求**：改为读取 `String((it.rel && it.rel.a) || '')` 与 `String((it.rel && it.rel.b) || '')`（1 跳扩展与 `subBase` 过滤两处同修）；并在 `_test/test-v2.mjs §37` 新增断言，验证默认分层模式下 `activeText` 含在场角色已有关系，且能通过关系 1 跳把关联条目带入活跃区。

2. **`script/src/10-subapi.js:1840`（P1 — 精简目录停用字段名写错且漏标锁定/禁整）**
   - L1840 写了 `x.item.off ? '（停用）' : ''`，但条目停用字段是 **`x.item.on === false`**（对照 `orgCatalog` L514–516），且漏标 `锁定`（`x.item.lock === true`）与 `禁整`（`orgLockOf(x.item)`）。
   - **修复要求**：按 `orgCatalog` 同口径拼接标签（停用分类 / `x.item.on === false` / `x.item.lock === true` / `orgLockOf(x.item)`），并在 `_test/test-v2.mjs §37` 补断言验证精简目录正确标出停用、锁定、禁整。

3. **`script/src/04-story-inject.js:388-407`（P1 — 删/编中间楼层会误把当前场景回退到旧楼层之前）**
   - `storyPruneDeadSceneLog`（L391–396）与 `storyRollbackSceneForKeys`（L402–406）只要命中任意死楼层/待清 key，就直接用 `dead[0].prev` / `hits[0].prev` 覆盖 `st.scene`。当第 2、3、4 楼依次改过场景而用户仅编辑/清理了中间第 2 楼时，会把第 4 楼的当前场景误回退到第 2 楼之前。
   - **修复要求**：两函数均改为「**仅当 `logArr` 尾部最新一条 (`lastLog`) 失效/命中时**，从尾向前找到连续失效/命中段的第一条，将 `st.scene` 回退至其 `prev`；若 `lastLog` 仍存活（只删/编了历史中间楼层），只清理对应死日志项、不动当前 `st.scene`」。保留原有 `userEdited` 守卫，并在 `_test/test-v2.mjs §37` 补 3 楼场景测试（改中间楼不覆盖末楼场景；删末楼正确回退）。

4. **`script/src/10-subapi.js:2115-2137`（P1 — 纠偏重试漏检 `floor_changed` 且强制重跑未保护等待期手改）**
   - L2119–2123 纠偏重试 `await orgCallModel` 后缺少 `floor_changed` 校验（等待重试期间楼层若被删/swipe 会误落盘）；截断 `String(rawTxt).slice(0, 400)` 偏短易丢失多行内容。
   - L2136 `const baseEditedWhileWaiting = !opts.force && weStable(curBaseNow) !== baseSig0;`：`baseSig0` 已在 `opts.force` 预回滚后采集（L2107），保留 `!opts.force &&` 会导致用户在手动重跑等待期间改设定被旧 `forcedBase` 覆盖。
   - **修复要求**：重试返回后补齐 `arr = ctx().chat || []; if (!arr[id] || weKey(arr[id]) !== key) return { ok: false, why: 'floor_changed' };`，重试输入截断放宽至 `1200`；L2136 去掉 `!opts.force &&`。

5. **`script/src/04-story-inject.js:1453` & `script/src/11-sheets-export.js:1837,1863-1870`（P2 — 切聊天漏清 UI 草稿态 + 编辑草稿不即时刷新徽标与预览）**
   - `CHAT_CHANGED`（`04-story-inject.js:1453`）漏清 `UI.nextKeepDraft = null; UI.nextPrev = false; UI.mgrDetail = false;`，切聊天会串状态。
   - `11-sheets-export.js` 监听 `beat-text`（`input`）与 `beat-type` / `beat-actor`（`change`）只调 `syncNextDraftFromDom()`，未就地刷新未保存徽标与已展开的 `[data-sjda-nextprevbox]` 预览内容。
   - **修复要求**：在 `CHAT_CHANGED` 清空上述 3 个 `UI` 字段；新增轻量就地更新函数 `refreshNextDraftUi()`（只更新 `[data-sjda-nbstatus]` 文本/样式与已存在的 `[data-sjda-nextprevbox]` 的 `textContent`，**不整页 `rerender()` 免丢输入框焦点**），在 `beat-text` / `beat-type` / `beat-actor` 事件里调用，并补充 UI 回归断言。

## Summary
整体架构与功能完整度很高、测试全绿，但静态审计发现 5 处内部逻辑缺陷（尤其是 `mgrTieredBaseContext` 读错 `it.rel.a/b` 导致分层模式下所有关系被剥离）。请按上述 5 条逐项修复、重建产物（`node ext/build-ext.mjs`）、补齐对应回归测试、跑全量验证并推送 `dev` 后交回复验。
