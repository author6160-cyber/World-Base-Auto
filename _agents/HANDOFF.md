# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-014（v6.20.0）成熟期优化第三期——`ext/shared.js` 单源共享、巨型模块拆薄（`10-subapi.js` 拆 3 份、`11-sheets-export.js` 拆出事件层）、世界书构建统一、`_test/run-all.mjs` + `package.json` + CI 门禁、正式退役 `桌面编辑器.html` 与 `test-desktop.mjs`
- **当前状态**：**READY_FOR_DEV · T-014 Round 1（Planner 第三期规划完成，待轻模型 Worker 接单）**；当前代码版本 `6.19.0` → 目标 **`6.20.0`**
- **最近更新**：2027-01-01

## 已完成（近期里程碑）
- `5036917` → `1c701e6`：**T-012（v6.18.0）** 第一期长局性能与稳定性治理（`APPROVED / DONE`）
- `d3a1e23` → `a4e9eba`：**T-013（v6.19.0）** 第二期 Token 预算分级压缩、动态规则瘦身（-45.6%）与高频体验打磨（`APPROVED / DONE`，四期工程已完成 2/4）
- 本轮：Planner 输出第三期方案 `_docs/方案-v6.20.0-工程防退化基建与桌面端退役.md` 与执行计划 `_agents/handoff/plan.md`，置状态为 `READY_FOR_DEV`

## 下一步最小动作（Next Action）
1. 切到轻模型 Worker 会话发送「接单」，拉齐 `dev` 后按 `_agents/handoff/plan.md` 落地 `v6.20.0`（3A 单源共享与拆薄 + 构建统一、3B `run-all.mjs` / `package.json` / CI、4B 桌面端退役与守卫升级）。
2. 全量跑 `node _test/run-all.mjs` 与 `audit-injection.mjs` 校验 0 失败 0 退化后更新 `report.md`、`state.json`（`READY_FOR_REVIEW`）并推送 `checkpoint`，再切回 Planner 验收。

## 已拍板决策与避坑（勿推翻）
- 四期优化路线图：第一期 `v6.18.0`（完成）→ 第二期 `v6.19.0`（完成）→ 第三期 `v6.20.0`（本期）→ 第四期 `v6.21.0`（文档精简与 `dev → main` 稳定发版）；用户已拍板退役 `桌面编辑器.html`。
- 红线：本期零改 `books/frag/*.md`、`books/sub/*.md`、`README.md`、`style.css` 及未授权模块；严禁提交 `node_modules/`；全仓纯 LF；严禁对 `dev` force-push；`main` 禁推。
