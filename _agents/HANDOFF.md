# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（`main` 已发布 `v6.1.1` 并保持禁推；新需求从 `dev` 继续）
- **当前目标**：无进行中任务（v6.1.1 已发布）
- **当前状态**：**空闲 · v6.1.1 已发布（main = dev = v6.1.1，tag `v6.1.1`）**
- **最近更新**：2026-12-28

## v6.1.1 已发布内容
- v6.0.0：删特殊系统（规则 3 条）；下一步计划 → 下一步剧情；分类提示词 + 分类停用；剧情页（当前场景 / 事件流水 / 大总结）；整库维护
- v6.1.0：人物 + 玩家 `习惯 / 性癖` 可选字段；动物只有 `习惯`、无 `性癖`
- v6.1.1：事件流水行移动端竖排修复；注入页新增「剧情注入」块（当前场景 / 剧情纪事原文 + 配额 / 条目数说明）
- 版本 `manifest.json` / 编辑器 `VERSION` = **6.1.1**；世界书 3 条 2803 字 ≤ 7000（`tokenBudget` 7200）

## 验证
- 全量 **26 支 1384 项 0 失败**（`test-v2` 434 / `test-ui-v2` 302 / `test-desktop` 199 / `test-worldbook` 44 / `test-cats` 23 / `test-drift` 31 等）
- `node ext/build-ext.mjs --check` 通过；`node _test/audit-injection.mjs` 正常（加载 v6.1.1）

## 下一步（等用户）
1. 新需求在 `dev` 开发（`main` 保持禁推；验收 + 用户明确解禁后再合入 `main` 打新 tag）
2. 酒馆安装扩展分支留空用 `main`（v6.1.1），填 `dev` 可实测进行中改动

## 每阶段闸门
`node ext/build-ext.mjs --check` + 全量 `_test/test-*.mjs` + `test-drift` 0 失败 → `relay.mjs checkpoint` → 按 `_docs/GitHub推送方案.md` 推 `dev`。
