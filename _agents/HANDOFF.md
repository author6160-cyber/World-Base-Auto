# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-012（v6.18.0）成熟期优化第一期——长局性能与稳定性治理（2A 滚动基线压缩 + `readBaseStableSig`、2B 副 API FIFO 队列/指数退避/`metaRef0` 修复/悬浮球红点、2C `activeBase` O(N) 索引 + 流式节流与增量 DOM 清洗）
- **当前状态**：**READY_FOR_REVIEW · T-012 Round 1（Worker 开发与自测完成，待重模型 Planner 验收）**；当前代码版本 **`6.18.0`**
- **最近更新**：2027-01-01

## 已完成（近期里程碑）
- `181034d` → `cb7ea3d`：**T-011（v6.17.0）** 机构 vs 地理防误建、关系报错标明分类与一键无损迁移（`APPROVED / DONE`）
- `5036917`：Planner 确立四期优化路线图并输出 `T-012` 执行计划 `_agents/handoff/plan.md`
- 本轮：Worker 落地 **T-012（v6.18.0）** 全部 2A / 2B / 2C 改动、同步构建产物与 `manifest.json`（`6.18.0`），补齐 `_test/test-v2.mjs` `§42`（**612 通过 / 0 失败**），报告已写入 `_agents/handoff/report.md`

## 下一步最小动作（Next Action）
1. 切回重模型 Planner 会话发送「验收」，审阅 `_agents/handoff/report.md` 与 `git diff`，确认后置 `APPROVED / DONE` 或输出返工意见。

## 已拍板决策与避坑（勿推翻）
- 用户拍板：四期优化工程推进（第一期性能稳定性 → 第二期 Token 预算与体检 → 第三期工程化基建+桌面端退役 → 第四期文档精简与发版）；`桌面编辑器.html` 第三期正式退役。
- 红线：零改 `books/**`、`README.md`、`桌面编辑器.html` 及未授权模块；严守 `废案.md §12`；全仓纯 LF；严禁对 `dev` force-push；`main` 禁推。
