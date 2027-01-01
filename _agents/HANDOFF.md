# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-012（v6.18.0）成熟期优化第一期——长局性能与稳定性治理（2A 滚动基线压缩 + `readBaseStableSig`、2B 副 API FIFO 队列/指数退避/`metaRef0` 修复/悬浮球红点、2C `activeBase` O(N) 索引 + 流式节流与增量 DOM 清洗）
- **当前状态**：**READY_FOR_DEV · T-012 Round 1（Planner 规划完成，待轻模型 Worker 接单）**；当前代码版本 `6.17.0` → 目标 **`6.18.0`**
- **最近更新**：2027-01-01

## 已完成（近期里程碑）
- `181034d` → `cb7ea3d`：**T-011（v6.17.0）** 机构 vs 地理防误建四重防线、关系报错标明分类与一键无损迁移（`APPROVED / DONE`）
- 本轮：Planner 确立成熟期四期优化路线图（`_docs/方案-v6.18.0-长局性能稳定性优化与四期路线图.md`），输出第一期 `T-012` 执行计划 `_agents/handoff/plan.md`，置状态为 `READY_FOR_DEV`

## 下一步最小动作（Next Action）
1. 切到轻模型 Worker 会话发送「接单」，先拉齐 `dev`，按 `_agents/handoff/plan.md` 与 `_docs/方案-v6.18.0-长局性能稳定性优化与四期路线图.md` 落地 `v6.18.0`（2A/2B/2C + `§42` 回归测试 + `ext/build-ext.mjs` 构建同步）。
2. 自测通过后写精简 `_agents/handoff/report.md`（≤60 行）、置 `READY_FOR_REVIEW` 并推送 `checkpoint`，再切回 Planner 验收。

## 已拍板决策与避坑（勿推翻）
- 用户拍板：采用四期优化工程推进（第一期性能稳定性 → 第二期 Token 预算与体检 → 第三期工程化基建+桌面端退役 → 第四期文档精简与发版）；`桌面编辑器.html` 日常基本不用，第三期正式退役（本期不触碰）。
- 红线：本期零改 `books/**`、`README.md`、`桌面编辑器.html` 及未授权模块；严守 `废案.md §12`（不增底层调参开关/楼层状态条）；全仓纯 LF；严禁对 `dev` force-push；`main` 禁推。
