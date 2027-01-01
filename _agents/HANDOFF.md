# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-015（v6.21.0）成熟期优化第四期（收官期）——拆分独立 `CHANGELOG.md`（补齐 v6.8–v6.21）、重构精简玩家向 `README.md`（≤15 KB 并清零已退役桌面端引用）、同步 `经验库/README.md`、升级 `test-drift.mjs §8` 文档守卫、备齐 `dev → main` 真机验收清单
- **当前状态**：**READY_FOR_DEV · T-015 Round 1**（Planner 已完成第四期方案与派单，待 Worker 接单落地 `v6.21.0` 并通过本地/CI `npm run test:strict` 31/31 全绿）；当前产物版本 `6.20.0` → 目标 **`6.21.0`**
- **最近更新**：2027-01-01

## 已完成（近期里程碑）
- `5036917` → `1c701e6`：**T-012（v6.18.0）** 第一期长局性能与稳定性治理（`APPROVED / DONE`）
- `d3a1e23` → `a4e9eba`：**T-013（v6.19.0）** 第二期 Token 预算分级压缩、动态规则瘦身（-45.6%）与高频体验打磨（`APPROVED / DONE`）
- `1e2393e` → `6f52a48`：**T-014 / T-014b（v6.20.0）** 第三期工程防退化基建、单源共享、模块拆薄、桌面端退役与 CI 门禁全绿闭环（`APPROVED / DONE`；`test:strict` 31/31 PASS / 1671 断言）

## 下一步最小动作（Next Action）
1. Worker 接单执行 `_agents/handoff/plan.md`（T-015，方案见 `_docs/方案-v6.21.0-文档精简与发版筹备.md`）：版本升 `6.21.0` 并同步产物、新建 `CHANGELOG.md`、精简重构 `README.md`（≤15 KB）、同步 `经验库/README.md`、新增 `test-drift.mjs §8` 文档守卫，本地 `npm run check && npm run test:strict` 31/31 全绿后推 `dev`。
2. T-015 验收通过后，由用户按方案 §三 真机验收清单实测；**待用户明确解禁 `main`** 后再按 §四 SOP 执行 `dev → main` 稳定发版合入。

## 已拍板决策与避坑（勿推翻）
- 四期优化路线图：第一期 `v6.18.0`（完成）→ 第二期 `v6.19.0`（完成）→ 第三期 `v6.20.0`（完成且 CI 全绿）→ 第四期 `v6.21.0`（进行中，收官期）。
- 红线：`桌面编辑器.html` 已正式退役（禁回潮，且不再出现在 `README.md`）；全仓纯 LF；严禁提交 `node_modules/` 或 `package-lock.json`；严禁对 `dev` force-push；`main` 禁推（未经明确解禁不得触碰）。
