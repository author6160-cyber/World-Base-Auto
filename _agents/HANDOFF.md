# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-013（v6.19.0）成熟期优化第二期——`<world_auto>` 零配置静默 LOD 软预算 + 常驻大户体检转触发、`recordBlock()` 去重瘦身（≤460 字）、面板快捷筛选胶囊与诊断页一键复制脱敏排障报告
- **当前状态**：**READY_FOR_DEV · T-013 Round 1（Planner 第二期规划完成，待轻模型 Worker 接单）**；当前代码版本 `6.18.0` → 目标 **`6.19.0`**
- **最近更新**：2027-01-01

## 已完成（近期里程碑）
- `5036917` → `1c701e6`：**T-012（v6.18.0）** 第一期长局性能与稳定性治理（`APPROVED / DONE`，四期工程已完成 1/4）
- 本轮：Planner 输出第二期方案 `_docs/方案-v6.19.0-Token预算分级压缩与高频体验打磨.md` 与执行计划 `_agents/handoff/plan.md`，置状态为 `READY_FOR_DEV`

## 下一步最小动作（Next Action）
1. 切到轻模型 Worker 会话发送「接单」，拉齐 `dev` 后按 `_agents/handoff/plan.md` 落地 `v6.19.0`（1A 静默 LOD + 常驻大户体检、1B `recordBlock` 瘦身、4C 快捷筛选胶囊 + 脱敏报告、`§43` 与 `test-ops-tools` 回归测试）。
2. 自测通过后写精简 `report.md`（≤60 行）、置 `READY_FOR_REVIEW` 并推送 `checkpoint`，再切回 Planner 验收。

## 已拍板决策与避坑（勿推翻）
- 四期优化路线图：第一期 `v6.18.0`（已完成）→ 第二期 `v6.19.0`（本期）→ 第三期 `v6.20.0`（工程化基建 + 正式退役 `桌面编辑器.html`）→ 第四期 `v6.21.0`（文档精简与 `dev → main` 稳定发版）。
- 红线：本期零改 `books/**`、`index.js`、`style.css`、`桌面编辑器.html`、`README.md`；`09-panel.css` 禁反引号/反斜杠且括号闭合；严守 `废案.md §12`；全仓纯 LF；严禁对 `dev` force-push；`main` 禁推。
