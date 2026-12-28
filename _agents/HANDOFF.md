# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（`main` 禁推；停 `v5.3.5`）
- **当前目标**：**v6.1.1 修复：剧情事件行挤压 + 注入页剧情注入块**（含 v6.1.0 习惯 / 性癖 + v6.0.0；需求：`_docs/需求-角色习惯与性癖.md`、`_docs/修复-剧情页事件与注入可见性.md`；统一验收 `_docs/验收-v6.0.0.md`）
- **当前状态**：**空闲 · v6.1.1 已完成，待用户酒馆统一验收**
- **最近更新**：2026-12-28

## v6.1.1 已完成（dev）
- 事件流水行移动端竖排修复（`.sjda-diracts` 移动端规则收窄到 `.sjda-dirrow`）；注入页新增「剧情注入」块（展示当前场景 / 剧情纪事原文 + 配额 / 条目数说明）
- 版本 `manifest.json` / 编辑器 `VERSION` = **6.1.1**
- 人物 + 玩家：`习惯` / `性癖` 可选字段（`line`、非必填，爱好之后）；AI 可写；提示词 03 / 管理员段 / 字段表 / 注入 / 玩家资料页 / 桌面 / check-world 同步
- 动物：只有 `习惯`，**没有 `性癖`**（~ / + 都按字段不在模板里挡下）
- 版本 `manifest.json` / 编辑器 `VERSION` = **6.1.0**；世界书 3 条 2803 字 ≤ 7000（`tokenBudget` 7200）

## 验证
- 全量 **26 支 1384 项 0 失败**（`test-v2` 434 / `test-ui-v2` 302 / `test-desktop` 199 / `test-worldbook` 44 / `test-cats` 23 / `test-drift` 31 等）
- `node ext/build-ext.mjs --check` 通过；`node _test/audit-injection.mjs` 正常（加载 v6.1.1）

## 下一步（等用户）
1. 酒馆真机验收（分支选 `dev`）：v6.1.0 习惯/性癖 + v6.0.0 按 `_docs/验收-v6.0.0.md`
2. 验收通过 + 用户明确解禁后：`git checkout main && git merge --ff-only dev` → 打附注 tag `v6.1.1` → 推 `main` 与 tag（`main` 之后仍保持禁推）

## 每阶段闸门
`node ext/build-ext.mjs --check` + 全量 `_test/test-*.mjs` + `test-drift` 0 失败 → `relay.mjs checkpoint` → 按 `_docs/GitHub推送方案.md` 推 `dev`。
