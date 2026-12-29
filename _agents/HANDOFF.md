# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（`main` 已发布 `v6.1.1` 并保持禁推；新需求从 `dev` 继续）
- **当前目标**：推进 **v6.5.0**（M0 模块化拆解 + Phase 0 P0 修复 + Phase 1 剧情引擎重构 + Phase 2 全插件 P1 治理 + Phase 3 性能/守卫/收尾）；上帝模式要求把 `<user>` 当普通角色对待
- **当前状态**：**进行中 · M0、Phase 0、Phase 1 全部完成并通过全量 26 支测试（含真实 jsdom 0 SKIP，test-v2 507/0、test-ui-v2 356/0），准备进入 Phase 2（全插件 P1 治理）**
- **最近更新**：2026-12-29

## v6.5.0 进度（dev）
- **M0 模块化拆解**（`3b093f7`）：`script/编辑器.src.js` 零字节差异拆为 `script/src/00-header.js`–`13-templates-boot.js`（14 文件）；`ext/build-ext.mjs` 多产物组装/`--check` + `RULES_TOKEN_BUDGET`；修复 `books/skeleton.json` 重复 `displayIndex`；`books/build.mjs --check`
- **Phase 0 P0 修复**（`6f009bd`）：CSS `@media` 闭合与作用域、大总结弹窗冲突、`UI.formDraft`、`?` 不冲 `挡`、`opts.replay`、单卡重生成回滚、`mergeBase` 玩家单实例/引用重映射/对称去重/基数保护、剧情 `已完结` + 过程快照（30）、`maintApply` `beforeRaw`、`orgRun` 并发检查、跨聊天定时器取消、`openPanel` 清理、`teardown` 清 `mgrTimer`
- **Phase 1 剧情引擎重构**（本次 checkpoint）：独立轻量导演管线（默认 `plotSplit: true`，可配 `plotProfile`/`plotModel`，保留合并模式兼容）；最小 `exposed`/`exposedFloor` 标记（不恢复验证状态机）；`@ 本轮切口`/`usedCuts` 轮转核销、`@ 本轮留白`、`countdown` 递减提权、`focus` 主推置顶、真三档侵入度、`下一步剧情` 协同降级、剧情联动唤醒（≤4 不占配额）、实时 `plotLeadLabel`、可编辑总编剧预览 + 打回重策划（`rejected`）；引擎页非副 API 引导/`maxActive`/同步状态/留白条/内联真相切换/可点击露出徽标/已结束折叠；`plotSyncFloor` 去重护栏与轻量补丁；新增 `test-v2 §32` 与 `test-ui-v2 5w/5aa` 修复
- **待做**：M3 Phase 2（全插件 P1 治理）→ M4 Phase 3（性能/死代码/守卫/v6.5.0 文档与收尾）

## 每阶段闸门
`node ext/build-ext.mjs && node ext/build-ext.mjs --check` + 全量 `_test/test-*.mjs`（含 `ST_JSDOM_URL` 0 SKIP）+ `node _test/audit-injection.mjs` 0 失败 → `relay.mjs checkpoint` → 推 `dev`。
