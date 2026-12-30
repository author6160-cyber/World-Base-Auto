# Review: T-002 (Round 1)

- **Verdict**: CHANGES_REQUESTED

## Checked Criteria
- [x] 开场白（第 0 楼）自动整理门禁、`openingDoneKey` 持久化（`12-we-engine.js`）与撤销清理、首轮自动并入与前情去重、`MESSAGE_SWIPED` 1600ms 防抖、配置页 `data-sjda-mgrskip0` 与等待开局状态提示（`10-subapi.js`、`04-story-inject.js`、`05-ui-core.js`、`07-ui-pages.js`、`11-sheets-export.js`）
- [x] `orgCallModel` 多轮 `opts.messages` 透传与 `generateRaw` 兜底（`10-subapi.js:1056-1127`）
- [x] 顶栏「助手」+ 设定方向页「💬 聊需求共创」入口、抽屉样式无反引号/反斜杠、`CHAT_CHANGED` 隔离、`__sjdaAssist*` 钩子与版本同步 `6.9.0`
- [ ] 助手三档权限硬拦截存在 `create` 档 `+` 同名覆写绕过（见问题 1）
- [ ] 助手上下文装配漏读 v2 真实关系且漏扫本轮用户消息（见问题 2、3）
- [ ] 同批新建条目+建设方向基线偏差、审单未展示新增字段/关系明细及 UI 确认应用未传 `expectedRaw` 防覆盖（见问题 4、5）

## Issues & Required Fixes
1. **`script/src/10b-assist.js:299-307`**（`assistFilterWorldOp`）— **HIGH（`create` 档权限绕过）**：`weAddV2`（`12-we-engine.js:558-575`）对 `+ 分类｜已有标题｜...` 默认执行已有条目的字段合并覆写。当前 `assistFilterWorldOp` 在 `sym === '+'` 分支未检查目标是否已存在，导致 `create`（设定创作，应严禁修改旧设定）模式下模型输出 `+ 角色｜已有角色｜...` 可直接修改已有条目。
   - **修复要求**：在 `sym === '+'` 分支解析分类（`weResolveCat`）与标题，定位是否已存在同名条目（普通分类用 `weLocateItem(base, c, t)`，树形地理兼容路径末段或 `weFindGeoByPath`）；若 `perm === 'create'` 且已存在，直接硬拦截并返回明确原因（如「当前处于「设定创作」模式，条目「…」已存在，禁止用 + 覆盖修改」）；若 `perm === 'edit'` 且命中 `lock === true` 或玩家条目，也提前在 `assistFilterWorldOp` 拦截。在 `_test/test-v2.mjs §38` 补充 `+` 撞同名条目在 `create` 档被拦截的断言。
2. **`script/src/10b-assist.js:141-150` & `171-187`**（`assistHitItemsText`、`assistRelsText`）— **HIGH（现有关系上下文永远为空）**：v2 `sjda_base` 没有 `base.rels`，所有关系存在 `relItems(base)`（即 `relCatOf(base).items`）的 `it.rel = { kind, a, b, ab, ba }` 中。当前 `assistRelsText` 读 `base.rels` 与 `r.type`，导致真机 `【现有关系】` 永远输出「（暂无关系）」；`assistHitItemsText` 的 `subBase` 也丢弃了 `it.rel`。
   - **修复要求**：`assistRelsText(base)` 改为读取 `relItems(base)`（用 `(REL_DEFS[r.kind] && REL_DEFS[r.kind].label) || r.kind` 及 `r.ab` / `r.ba` 渲染）；`assistHitItemsText` 构造 `subBase` 时参照 `mgrTieredBaseContext`（`10-subapi.js:1821-1826`）保留端点都在 `ids` 内的 `it.rel` 条目。在 `§38` 补充断言验证 `systemPrompt` 包含库内真实关系。
3. **`script/src/10b-assist.js:640-644`**（`assistSend`）— **HIGH（本轮用户消息未参与条目命中展开）**：`assistSystemPrompt(perm, baseNow, goalsNow, ch.msgs)` 在把本轮 `msgText` 拼入对话前就被调用，导致首轮对话或首次提及某老角色/地点时，`assistHitItemsText` 无法展开该条目正文。
   - **修复要求**：将包含本轮 `msgText` 的 `turnMsgs`（`ch.msgs.concat([{ role: 'user', content: msgText }])`）传给 `assistSystemPrompt`，并在 `§38` 补充首轮提及已有条目时 `systemPrompt` 展开该条目完整字段的断言。
4. **`script/src/10b-assist.js:433, 450`**（`assistApplyDirOpsToList`）— **MEDIUM（同批新建条目 + 建设方向进度基线偏低）**：第 450 行调用了读旧库的 `goalCatCount(...)`，未基于传入的 `base`（即 `work`）计算，导致同一提案内刚新增的条目被错算为新建设方向的已完成进度。
   - **修复要求**：新增 `assistCatCount(base, catName, subName)`（与 `goalCatCount` 同口径但读参数 `base`），在 `assistApplyDirOpsToList` 中使用它计算 `base`。
5. **`script/src/10b-assist.js:502, 715-753` & `script/src/11-sheets-export.js:2116`**（审单明细与并发防覆盖）— **MEDIUM**：
   - `weFormatOpLabel(...).brief` 不含字段值与关系称谓，且 `assistProposalCardHtml` 只展示 `prev.diff.changed`，未展示新增条目字段与关系明细，用户在审单时看不到新建项内容；
   - UI 的 `data-sjda-assistapply` 按钮与 `11-sheets-export.js:2116` 未把预览时刻的 `weStable(baseNow)` 作为 `expectedRaw` 传给 `assistApplyProposal`，导致后台整理/手动改库后点击应用不会触发防覆盖重算。
   - **修复要求**：① `assistPreviewProposal` 保留 `fmt.body`（在勾选行附简洁摘要，并在 `<details>` 中同时展示新增条目 `prev.diff.added`、修改字段 `prev.diff.changed` 与关系变化 `prev.diff.relsAdded`/`relsRemoved`）；② `data-sjda-assistapply` 按钮带上 `data-sig="${esc(weStable(baseNow))}"`，`11-sheets-export.js` 点击时读取该 `data-sig` 并传入 `assistApplyProposal(v, sig ? { expectedRaw: sig } : {})`；补齐相应测试断言（含 `stale` 拦截用例）。

## Summary
开场白第 0 楼保护与首轮并入整体实现扎实；但副 API 助手模块存在 3 项高优逻辑/权限缺陷（`create` 档 `+` 撞同名可改旧条目、v2 现有关系未读取、本轮消息未参与命中展开）及 2 项中优审单/基线缺陷。请按上述 5 条精确修复、重跑 `node ext/build-ext.mjs` 与全量测试后交回 Round 2 复验。
