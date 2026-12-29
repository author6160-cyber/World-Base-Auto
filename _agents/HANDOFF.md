# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（`main` 已发布 `v6.1.1` 并保持禁推；严禁动 `main`）
- **当前目标**：推进 **v6.5.0**（M0 + Phase 0 + Phase 1 + Phase 2 + Phase 3）；上帝模式要求把 `<user>` 当普通角色对待
- **当前状态**：**进行中 · M0/Phase 0/Phase 1 已全绿推送（26/26 含真实 jsdom 0 SKIP）；Phase 2 前半 WIP 已同步构建落盘，完整方案已写入 [`_docs/方案-v6.5.0-剧情引擎与全插件优化.md`](../_docs/方案-v6.5.0-剧情引擎与全插件优化.md)，待其他 Agent 接手**
- **最近更新**：2026-12-29

## 已完成（对应 commit）
- **M0 模块化拆解**（`3b093f7`）：拆解 `script/src/00–13`（14 文件），强化 `ext/build-ext.mjs` 与 `books/build.mjs --check`，导出 `RULES_TOKEN_BUDGET=7200`
- **Phase 0 P0 修复**（`6f009bd`）：CSS `@media` 闭合与作用域、大总结 `sumedit-ta`、`UI.formDraft`、`?` 不冲 `挡`、`opts.replay`、单卡重生成回滚、`mergeBase` 单玩家/去重/基数保护、剧情 `已完结` + 过程快照（30）、`maintApply` `beforeRaw`、跨聊天定时器取消、`openPanel` 清理、`teardown` 清 `mgrTimer`
- **Phase 1 剧情引擎重构**（`fe91d32`）：独立导演管线 `plotSyncFloor`（默认 `plotSplit:true`，可配 `plotProfile`/`plotModel`）、最小 `exposed`/`exposedFloor`、`@ 本轮切口`/`usedCuts` 轮转、`@ 本轮留白`、`countdown`/`focus`/真三档侵入度/`下一步剧情` 协同/联动唤醒（≤4）/实时主角名/可编辑重策划；**26/26 0 失败 0 SKIP**（`test-v2` 507/0、`test-ui-v2` 356/0、`test-desktop` 199/0、`test-extension` 68/0）
- **Phase 2 前半 WIP**（本次 checkpoint）：`08-maint.js`（取消/进度/单批容错/锁定禁止/跨条目误报/`修复` 关系迁移/`remainReport`/`<details>` 全文 diff）、`10-subapi.js`（`maxTokens`/`timeoutSec`/OpenAI `choices[0]`/超时重试/括号配对 `orgParseJson`/`orgBuildBatch` 跳锁/`orgRun` 报错不推 `n`/删边显名）、`11-sheets-export.js`（`orgpick` 传 `mgrIsSub()`、绑 `orgmaxtok`/`orgtimeout`/`maintcancel`）、`03-render-player.js`（上帝模式角色内附金钱/负债/随身、`normPlayerItem` 保标记、`parseMoneyExpr` 千位逗号）、`04-story-inject.js`（`storyResolvePresent` 上帝模式纳主角、`playPerspectiveText` 改名替换、`injectCore` `hasAnyWorldContent`）

## 下一步最小动作（Next Action）
1. 先读 [`_docs/方案-v6.5.0-剧情引擎与全插件优化.md`](../_docs/方案-v6.5.0-剧情引擎与全插件优化.md) 第 4 节，执行 `git status` 与 `relay.mjs status`。
2. 完成 **Phase 2 剩余项（2.1–2.6）**：`10-subapi.js`（`orgSheetHtml` 输入、`maintBusy` 锁、上帝模式提示词）→ `05-ui-core.js`/`12-we-engine.js`/`07-ui-pages.js` → 注入/触发/`we*` → 面板/反馈/方向/回收站/导出模板 → `index.js`/`style.css`/`桌面编辑器.html` → 补 `test-v2 §33` → 全量门禁 → checkpoint。
3. 完成 **Phase 3**：性能缓存、死 CSS/handler 清理 + a11y、`test-drift.mjs`/`audit-injection.mjs` 守卫、`00-header.js` 改 `VERSION = '6.5.0'` → `build-ext.mjs` → README + `_docs/需求-剧情引擎v2与全插件优化.md` → 全量 26+ 测试（含 `ST_JSDOM_URL` 0 SKIP）→ checkpoint。

## 已拍板决策与避坑（勿推翻）
- 上帝模式：`<user>` 是普通角色，用户不扮演它；严守 `test-v2 §29C`（零 `【玩家】`/`｜玩家`/`【玩家维护】`、保留防删）。
- 剧情引擎：`plotSplit: true` 默认拆分独立导演；线索仅保留最小 `exposed`/`exposedFloor`。
- 避坑：`VERSION`/`CAT_DEFS`/`CAT_DEFAULT_PROMPTS` 保持 2 空格缩进；`normRelItem` 生成随机 id（并发校验比原始字符串）；`test-cats.mjs` 要求全启用逐字一致；`books/frag/*.md` 禁 ASCII `"`；全仓纯 LF；`main` 禁推。
- 校验：交接前 `build-ext.mjs` / `--check` 过，`test-drift` 31/0，`test-v2` 507/0（Phase 1 全量 26/26 含 jsdom 0 SKIP）。
