# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（`main` 已发布 `v6.1.1` 并保持禁推；新需求从 `dev` 继续）
- **当前目标**：推进 **v6.5.0**（M0 模块化拆解 + Phase 0 P0 修复 + Phase 1 剧情引擎重构 + Phase 2 全插件 P1 治理 + Phase 3 性能/守卫/收尾）；上帝模式要求把 `<user>` 当普通角色对待
- **当前状态**：**进行中 · M0 与 Phase 0（P0 修复）已完成（26 支测试 + `--check` 全过），准备进入 Phase 1（剧情引擎重构）**
- **最近更新**：2026-12-29

## v6.5.0 进度（dev）
- **M0 模块化拆解**（`3b093f7`）：`script/编辑器.src.js` 零字节差异拆为 `script/src/00-header.js`–`13-templates-boot.js`（含 `09-panel.css`）；`ext/build-ext.mjs` 多产物组装/`--check` + `RULES_TOKEN_BUDGET`；修复 `books/skeleton.json` 重复 `displayIndex`；`books/build.mjs` `--check`
- **Phase 0 P0 修复**（已完成）：修复 `09-panel.css` `@media` 漏闭括号与作用域；大总结弹窗 `data-sjda-sumedit-ta` 冲突；`data-sjda-f-sub` 改走 `UI.formDraft` 不直写丢字段；`?` 提问增量去重防冲掉 `挡`；`weRebuild` 重放 `opts.replay` 不受实时开关干扰；单卡重新生成回滚与无区块/全失败回滚 commit；`mergeBase` 玩家单实例/引用重映射/对称关系去重/基数保护/模板排除玩家；剧情 `已完结` 终态 + 过程级快照（上限 30）+ 纯 `@` 撤销；`maintApply` `beforeRaw` 防并发覆盖与延迟快照；`orgRun` 防并发覆盖；移除后台 `openSettingsSheet` 强刷；`CHAT_CHANGED` 跨聊天取消旧定时与清浮层草稿；`openPanel` 监听/RO 释放；`teardown` 清 `mgrTimer`；补充 `test-v2 §31` 与 `test-ui-v2 5aa`
- **待做**：M2 Phase 1（剧情引擎重构）→ M3 Phase 2（全插件 P1 治理）→ M4 Phase 3（性能/死代码/守卫/v6.5.0 文档与收尾）

## 每阶段闸门
`node ext/build-ext.mjs && node ext/build-ext.mjs --check` + 全量 `_test/test-*.mjs` + `node _test/audit-injection.mjs` 0 失败 → `relay.mjs checkpoint` → 推 `dev`。
