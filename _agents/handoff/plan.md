# Task T-004: 输入框 `【剧情】` 混写与自然因果开关 + 快捷按钮 + P0 缺陷全量修复（v6.10.0）

> 完整归档方案见：`_docs/方案-v6.10.0-剧情标记自然因果与P0缺陷修复.md`（与本任务单同步；所有细节决策已锁定，请按步骤逐项落地并补齐回归测试）。

## 1. Goal（目标）
在 `dev` 分支落地 **v6.10.0**：
1. **输入框 `【剧情：…】` 混写体系 + `自然因果` 小开关 + 仿原生快捷插入按钮**：
   - 主 AI 提示词区分「标记外扮演」与 `【剧情：…】`（兼容 `[剧情：…]` / `[剧情:...]`）：标记内为**必落地、不可打断**的导演裁定（可写他人/环境简略走向并允许扩写续写，也可写 `<user>` 必须完成的防打断行动，第一/第三人称通用）；
   - 玩家页「叙事视角」卡片新增按聊天存储的小开关 **「允许行动受阻（自然因果）」**（`sjda_playcausal`，默认关，仅玩家/观察模式生效）：开启后对**标记外**行动启用「默认顺利 + 基底/场景因果锚定 + 禁凭空刁难 + 标记免疫」双向护栏；
   - `index.js` 在输入框上方挂载仿酒馆原生快速回复样式的 `【剧情】` 按钮（无选区光标处插 `【剧情：|】`，有选区包裹，可开关隐显）；
   - `worldBaseAutoInterceptor` 浅克隆剥离历史用户楼层（`< lastUserIdx`）的旧标记，保留最新用户楼层且不清空纯标记消息；副 API 明确设定/金钱/物品/事件一律以 **【AI 正文】最终实际落地结果** 为准。
2. **闭环 12 项 P0 高危缺陷**：导出保留停用条目/关系、`weResolveCat` 封堵 `角色·人物` 穿透权限与 `orgLock`/`lock` 硬锁、切聊天竞态防跨写 `sjda_ops`、`@ 事件` 留空时间地点、`mgrRunFloor(force)` 失败无损与 0 改动防重跑、条目表单防丢草稿、`goalProgress` 排除玩家、`weDelV2` 回收站同组防挤出、`relUpsert` 防自环、`readBase` 缓存保护与 `fbRetry`/`weRescan` 同步、`10b-assist.js` 加固、`08-maint.js` 修复迁移与模板/导入/`check-world.mjs`/`index.js` 收口。

## 2. Key Decisions & Contracts（接口契约与护栏）
- **保留既有测试锚点**：
  - `PLAY_MODE_PROMPT.player` 保留 `充分展开`、`积极参与`、`不得替 <user> 做有实质后果的决定`、`不写 <user> 的心理独白`；
  - `PLAY_MODE_PROMPT.observer` 保留 `有独立意志的角色`、`自主发起对话`、`彻底不可逆的重大人生抉择`；
  - `playModeBarHtml()` 的 `[data-sjda-playmode]` 保持严格 3 颗按钮（`自然因果` 用独立 `checkbox[data-sjda-playcausal="1"]`）。
- **新增配置与存储键**：
  - 聊天元数据：`PLAY_CAUSAL_KEY = 'sjda_playcausal'`（默认 `false`，`false` 删键）；
  - 扩展设置 `index.js` `DEFAULT_SETTINGS`：`plotQuickBtn: true`、`stripOldPlotTags: true`。
- **仿原生快捷按钮挂载**：挂载独立容器 `#sjda-plot-qr-bar`（插在 `#form_sheld` 内 `#nonQRFormItems` 之前，找不到则 `#send_form` 之前，**绝不寄生在 `#qr--bar` 内部**）；导出纯函数 `insertPlotTagAtSelection(value, selStart, selEnd)` 与 `stripPlotDirectives(text)`。
- **助手签名兼容**：`10b-assist.js` 用轻量哈希 `assistBaseSig(base)`（如 `len:djb2`）取代全库 JSON 存入 `proposal.baseSig` 与按钮 `data-sig`；`assistApplyProposal` 校验 `opts.expectedRaw` 时同时兼容哈希或原始 `weStable` 串，确保既有 `test-ui-v2` 断言零回归。
- **禁止改动（Out of Scope）**：不改 `books/frag/*.md`、`books/sub/*.md`、`桌面编辑器.html`；`09-panel.css` **严禁反引号或反斜杠**；全仓纯 LF；**严禁触碰 `main` 分支**。

## 3. Ordered Steps（执行步骤）

1. **版本与扩展层（`script/src/00-header.js`、`index.js`、`style.css`）**
   - `VERSION` 升至 `'6.10.0'`。
   - `index.js` 导出 `stripPlotDirectives(text)` 与 `insertPlotTagAtSelection(value, selStart, selEnd)`；`DEFAULT_SETTINGS` 增加 `plotQuickBtn: true`、`stripOldPlotTags: true`，抽屉增两项复选框。
   - `worldBaseAutoInterceptor` 对 `< lastUserIdx` 的历史用户消息浅克隆剥离 `【剧情：…】`（若剥离后 `cleaned.trim() === ''` 则保留原文本防空消息）。
   - 实现 `#sjda-plot-qr-bar` 与 `[data-sjda-insert-plot="1"]` 挂载/点击插入并派发 `input` 事件/`APP_READY` 重试/卸载移除；`style.css` 补紧凑样式。
   - 修复 `teardownExtension` 不再重置 `formatterHookedObj` 防重复挂钩；`isUnmodifiedManagedWorldbook` 传空分类配置 `{}` 比对。

2. **叙事视角、自然因果开关、剧情解析与关系基础修复（`03-render-player.js`、`04-story-inject.js`、`05-ui-core.js`、`11-sheets-export.js`）**
   - `03-render-player.js`：实现 `PLAY_CAUSAL_KEY` / `playCausalSlot` / `readPlayCausal()` / `writePlayCausal()`。
   - `04-story-inject.js`：
     - `playPerspectiveText()` 全模式追加 `【剧情：…】` 必落地防打断/允许扩写/第一第三人称通用规则；`player`/`observer` 且 `readPlayCausal()` 开启时追加「自然因果」双向护栏（玩家模式首条改「把 `<user>` 发起的言行与试探充分展开」）；
     - 修复 `storyAtParse`（`L449-L471`）：`事件` 分支保留空段支持 `@ 事件｜｜地点｜正文` / `@ 事件｜｜｜正文`；
     - 修复 `relUpsert` `setLabels`（`L825-L826`）：移除制造自环的 `e.rel.b = ...` 错行并按真实端点拼 `e.title`；
     - 修复 `MESSAGE_EDITED`（`L1504`）兼容字符串数字 `mesId`；`CHAT_CHANGED`（`L1451-L1477`）同步中止 `maintAbortCtrl`、清 `maintBusy`/`mgrTimer`/`orgSchedTimer`/`mgrPending`。
   - `05-ui-core.js` + `11-sheets-export.js`：`playModeBarHtml()` 在非上帝模式追加 `data-sjda-playcausal="1"` 复选框及 1 行 `【剧情：…】` 速览提示并绑定 `change`。

3. **数据防丢、表单草稿、导出导入与模板修复（`02-store.js`、`05-ui-core.js`、`07-ui-pages.js`、`11-sheets-export.js`、`12-we-engine.js`、`13-templates-boot.js`）**
   - `11-sheets-export.js`：
     - `portableOfBase` 直接遍历 `relCatOf(base).items` 导出全部合法关系（含停用条目与 `on: false` 边，边停用带 `停用: true`，`place` 边仍折叠）；`parseImportEx` 还原关系 `停用: true`；
     - `playerToPortable` / `playerFromPortable` 补齐 `触发词` / `粘性`；
     - `applyImportExtra(extra, merge)` 在 `merge === true` 时不覆盖现有 `sjda_cats` / `sjda_playmode`；
     - `goalProgress`（`L448`）补上 `!isPlayerItem(it)`；
     - 全局 `input`/`change` 实时同步条目表单输入进 `UI.formDraft`（带 `_catId`/`_itemId` 作用域），`itemFormHtml` 优先回填，退出/保存/删除/导入/切条目时清草稿与 `UI.subDraft`/`UI.parentDraft`。
   - `02-store.js` + `13-templates-boot.js`：
     - `mergeBase` 合并补入玩家空字段时递增计数；
     - `pushSnapshot`（`02-store.js:605`）与 `applyTemplateIfEmpty`（`13-templates-boot.js:323`）改为 `!countItems(cur) && !playerOf(cur)`；
     - `tplBackupObj` / `tplBackupParse` / `tplBackupApply` 补齐 `cats` 往返，`tplPortableOf` 补 `版本: 2`。
   - `12-we-engine.js` + `07-ui-pages.js`：
     - `weApply` 无 `opts.base` 时深拷贝 `readBase()` 防污染缓存；`weDelV2` 返回 `group` 并传给 `dropRelsFor` 防关系挤出回收站；
     - `fbRetry` / `weRescan` 正常推进基线（不抑制 `weMarkBasis`）。

4. **权限硬锁、副 API 稳健化与整库维护修复（`12-we-engine.js`、`10-subapi.js`、`08-maint.js`）**
   - `12-we-engine.js`：`weUpdV2` 将 `it.lock === true` 移至 `isPlayerItem` 之前；`weRelV2`/`weRelDelV2` 拦截锁定端点；`weAddV2`/`weUpdV2` 禁止 AI 写入 `锁定` 控制项。
   - `10-subapi.js`：
     - `mgrOrgLockBlock` 改用 `weResolveCat` + 传 `sub` 给 `weLocateItem`，关系同时查 `lock` 与 `orgLock`，删地理递归查后代 `orgLock`；
     - `mgrSystemPrompt` & `mgrFloorDialogueParts` 明确设定/金钱/物品/事件一律以 **【AI 正文】最终实际落地结果** 为准；
     - 新增 `mgrSameChat(chatKey0, metaRef0)` 保护 `mgrRunFloor`/`mgrRunDirections`/`orgRun` 正常路径与 `catch` 分支防跨聊天污写；
     - `mgrRunFloor(force: true)` 不再提前抹除旧补丁/旧故事，待有效返回后再原子覆盖；0 改动楼层写 `noop: true` 补丁防重复调用；
     - `orgIsTransientErr` 补上 `e.name === 'TimeoutError' || /超时/.test(msg)`。
   - `08-maint.js`：修复模式跨分类迁移改为先删旧条目再应用 `migRels`（或 `migRels` 带显式分类前缀，且 `place` 无甲称带 `｜位置`）；`maintReportTidy` 仅对 `canRelCat(x.cat)` 报孤儿；`maintPreviewRun` 守卫 `ctrl` 引用防误清 `maintBusy`；`closeSheet` 关闭维护加载态时中止 `maintAbortCtrl`。

5. **副 API 助手加固、样式与体检器对齐（`10b-assist.js`、`09-panel.css`、`13-templates-boot.js`、`_test/check-world.mjs`）**
   - `10b-assist.js`：
     - `assistFilterWorldOp` / `assistFilterDirOp` 改用 `weResolveCat` + `sub` 传参；
     - `assistSystemPrompt` 补齐 `<world_edit>` 行格式、控制项、8 种关系方向表与精简示例；
     - 新增 `assistBaseSig(base)` 轻量哈希取代全库 JSON（`assistApplyProposal` 兼容哈希与 `weStable` 串，并校验 `goals`）；
     - `assistPreviewProposal` 对勾选操作按批次走 `weApply`（保 `reparentPass` 与先 `=` 后 `+`），`assistProposalCardHtml` 对已应用提案免重算；`paintAssistSheet` 勾选重绘保留滚动位置；
     - `assistSend` 失败/中止撤回孤儿 user 消息并恢复 `assistDraftInput`，守卫 `ctrl` 引用，`turnMsgs` 附精简提案回执；
     - `assistUndoLast` 仅 `worldChanged` 时还原 `base`（防破坏楼层补丁），库有新改动时弹 `confirm`；`assistClear` 清 `sjda_assist_snap`。
   - `09-panel.css`：`.sjda-assistcard` `var(--sjda-surface)` → `var(--sjda-bg)`；补 `.sjda-playcausal` 样式（禁反引号/反斜杠）。
   - `13-templates-boot.js`：`teardown()` 中止 `assistAbortCtrl` 与 `maintAbortCtrl`。
   - `_test/check-world.mjs`：`FIELDS['角色']['人物']`（L36）与玩家 `allowF`（L162）补 `长期规划`、`规划进展`。

6. **构建与回归测试**
   - 运行 `node ext/build-ext.mjs` 同步全部产物与 `manifest.json`（`6.10.0`）。
   - 在 `_test/test-extension.mjs`、`_test/test-v2.mjs`（新增 `§39`）、`_test/test-ui-v2.mjs` 补齐所有新功能与 12 项 P0 修复的回归断言，并验证 `_test/check-world.mjs` 对含 `长期规划`/`规划进展` 导出通过。

## 4. Verification Commands（验证命令与预期输出）
- `node ext/build-ext.mjs --check` — 全部产物 = 源，`manifest.json` = `6.10.0`，退出码 0。
- `node books/build.mjs --check` — 世界书产物一致，退出码 0。
- `node _test/test-drift.mjs` — 0 失败（纯 LF、CSS 括号闭合、版本/符号无漂移）。
- `for f in _test/test-*.mjs; do node "$f" || exit 1; done` — 全部 26 支测试 **0 失败 0 SKIP**。
- `node _test/audit-injection.mjs` — 正常加载 v6.10.0。

## 5. Acceptance Criteria（验收标准）
- [ ] 输入框上方显示仿原生 QR 样式 `【剧情】` 按钮（可开关隐藏），无选区光标落进 `【剧情：|】`，有选区一键包裹；卸载干净清除。
- [ ] 叙事视角含 `【剧情：…】` 必落地/防打断/允许扩写/人称兼容规则；玩家/观察模式新增「允许行动受阻（自然因果）」小开关（默认关），开启后生效且标记内免疫阻力、禁凭空刁难。
- [ ] `worldBaseAutoInterceptor` 仅剥离历史用户楼层 `【剧情：…】`（保留最新楼层且不清空纯标记消息）；副 API 明确以 AI 正文实际落地结果为准。
- [ ] 12 项 P0 缺陷全部修复并通过新增回归测试（含 `check-world.mjs` 与 `index.js`）。
- [ ] 全部验证命令 0 失败，全仓纯 LF，未触碰 `main`。

## 6. Escalation / Stop Conditions（熔断条件）
- 同一根因报错连续修复 2 次仍失败；
- 发现需改 `books/frag/*.md` / `books/sub/*.md` 或与既有核心测试产生不可调和冲突；
- 需引入计划外依赖。
