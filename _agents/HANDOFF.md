# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（`main` 禁推；停 `v5.3.5`）
- **当前目标**：**v6.0.0「记忆能力补齐 + 精简」**（需求已全部拍板：`_docs/需求-记忆补齐与精简.md`）
- **当前状态**：`P1 已完成（删特殊系统）；下一阶段 P2 字段整合（下一步计划 → 下一步剧情）`
- **最近更新**：2026-12-28

## 已完成（P1 · 删特殊系统）
- 删除 `script/特殊系统.src.js`、`ext/special.js`、`books/frag/04/05`、`_test/test-special-*` 3 支
- 世界书改 **3 条**（2773 字 ≤ 7000，tokenBudget 7200）；`index.js` 去 `bootSpecial` / `enableSpecial` / 抽屉入口 / 冲突书；`ext/build-ext.mjs` 只产 rules + editor
- 编辑器去「导演指令」联动（`activeDirectorText` / `isDirectorHit` / 导演命中徽标 / 注入页点名行）；旧 `tsxt_*` 注入槽列入 `RULE_SLOTS` 启动时清空
- 测试 **25 支 1248 项 0 失败**；`build-ext --check`、`test-drift` 通过

## 待实现（按序）
- **P2** 字段整合：删 角色/玩家 `下一步计划` 全链路；新增 `sjda_story` 与「下一步剧情」（剧情页顶部栏、仅作者、一次性、AI 回复落地清空；玩家 `当前动作` 并入资料编辑页）——决策：**旧值直接丢弃**
- **P3** 分类：`sjda_cats` 按聊天、03 分段（全启用逐字等于原 03）、停用闸门、管理员字段表、设定页「分类」浮层
- **P4** 剧情页（新页签，插「设定」后）：场景卡（时间/地点/在场/备注）+ 事件流水（`@ 事件` 绑 mkey、删楼清）+ 大总结（手动 + 自动每 20 轮默认关）+ 注入块
- **P5** 整库维护：整理/修复/简化/重建（仅按分类）、预览 diff、新基线 + 快照撤销
- **P6** 收尾：版本 `6.0.0`、README/经验库、全量回归、酒馆验收

## 每阶段闸门
`node ext/build-ext.mjs --check` + 全量 `_test/test-*.mjs` + `test-drift` 0 失败 → `relay.mjs checkpoint` → 按 `_docs/GitHub推送方案.md` 推 `dev`。
