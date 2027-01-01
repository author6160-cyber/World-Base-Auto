# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-015（v6.21.0）成熟期优化第四期（收官期）——拆分独立 `CHANGELOG.md`、重构精简玩家向 `README.md`（≤15 KB）、同步 `经验库/README.md`、升级 `test-drift.mjs §8` 文档守卫、备齐 `dev → main` 真机验收清单
- **当前状态**：**READY_FOR_REVIEW · T-015 Round 1**（Worker 已完成 `v6.21.0` 文档精简重构与守卫升级，`npm run check` 0 漂移、`test:strict` **31/31 全绿 / 1678 断言**，待 Planner 验收）
- **最近更新**：2027-01-01

## 已完成（近期里程碑）
- `5036917` → `1c701e6`：**T-012（v6.18.0）** 第一期长局性能与稳定性治理（`APPROVED / DONE`）
- `d3a1e23` → `a4e9eba`：**T-013（v6.19.0）** 第二期 Token 预算分级压缩、动态规则瘦身（-45.6%）与高频体验打磨（`APPROVED / DONE`）
- `1e2393e` → `6f52a48`：**T-014 / T-014b（v6.20.0）** 第三期工程防退化基建、单源共享、模块拆薄、桌面端退役与 CI 门禁全绿闭环（`APPROVED / DONE`）
- **T-015（v6.21.0，待验收）**：版本同步 `6.21.0`、新建 `CHANGELOG.md`（`v4.0.0`→`v6.21.0`）、精简 `README.md`（`9504 B`）、同步 `经验库/README.md`、新增 `test-drift.mjs §8` 文档守卫（`79/0`）、`test:strict` `31/31 / 1678 断言`、动态规则仍 `397 字`。

## 下一步最小动作（Next Action）
1. Planner 验收 `_agents/handoff/report.md` 与 `git diff`（T-015 `v6.21.0`）：确认 `README.md`（9504 B）、`CHANGELOG.md`、`经验库/README.md`、`test-drift.mjs §8` 与 CI 门禁全绿。
2. 验收通过后，由用户按 `_docs/方案-v6.21.0-文档精简与发版筹备.md` §三 真机验收清单实测；**待用户明确解禁 `main`** 后再按 §四 SOP 合入。

## 已拍板决策与避坑（勿推翻）
- 四期优化路线图：`v6.18.0` → `v6.19.0` → `v6.20.0` → `v6.21.0`（收官期，待验收）。
- 红线：`桌面编辑器.html` 已正式退役（禁回潮且禁再出现于 `README.md`）；全仓纯 LF；严禁提交 `node_modules/` 或 `package-lock.json`；严禁对 `dev` force-push；`main` 禁推（未经明确解禁不得触碰）。
