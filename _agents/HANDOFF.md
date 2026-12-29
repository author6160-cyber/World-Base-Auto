# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（`main` 已发布 `v6.1.1` 并保持禁推；新需求从 `dev` 继续）
- **当前目标**：推进 **v6.5.0**（M0 模块化拆解 + Phase 0 P0 修复 + Phase 1 剧情引擎重构 + Phase 2 全插件 P1 治理 + Phase 3 性能/守卫/收尾）；上帝模式要求把 `<user>` 当普通角色对待
- **当前状态**：**进行中 · M0 已完成（26 支测试 + `--check` 全过），准备进入 Phase 0（P0 修复）**
- **最近更新**：2026-12-29

## v6.5.0 进度（dev）
- **M0 模块化拆解**（已完成）：`script/编辑器.src.js` 按原序零字节差异拆为 `script/src/00-header.js`–`13-templates-boot.js`（含 `09-panel.css`）；`ext/build-ext.mjs` 支持多产物组装与 `--check`（含 `RULES_TOKEN_BUDGET` 与 `books/世界基底-自动-世界书.json`）；`books/skeleton.json` 修复重复 `displayIndex: 0→1`；`books/build.mjs` 支持 `--check`
- **待做**：M1 Phase 0（P0 修复）→ M2 Phase 1（独立导演管线/6 态完结/线索露出/切口核销让戏/三档侵入度/联动唤醒/可编辑重策划）→ M3 Phase 2（副 API 底座/完整上帝模式/货币玩家/注入解析/维护/UI/index.js/桌面编辑器 P1 治理）→ M4 Phase 3（性能/死代码/守卫/v6.5.0 文档与收尾）

## 每阶段闸门
`node ext/build-ext.mjs && node ext/build-ext.mjs --check` + 全量 `_test/test-*.mjs` + `node _test/audit-injection.mjs` 0 失败 → `relay.mjs checkpoint` → 推 `dev`。
