# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-013（v6.19.0）成熟期优化第二期——`<world_auto>` 零配置静默 LOD 软预算 + 常驻大户体检转触发、`recordBlock()` 去重瘦身（730→397 字，-45.6%）、面板快捷筛选胶囊与诊断页一键复制脱敏排障报告
- **当前状态**：**READY_FOR_REVIEW · T-013 Round 1（Worker 开发与自测完成，待重模型 Planner 验收）**；当前代码版本 **`6.19.0`**
- **最近更新**：2027-01-01

## 已完成（近期里程碑）
- `5036917` → `1c701e6`：**T-012（v6.18.0）** 第一期长局性能与稳定性治理（`APPROVED / DONE`，1/4）
- `d3a1e23`：Planner 输出第二期方案与 `T-013` 执行计划
- 本轮：**T-013（v6.19.0）** 完成 1A/1B/4C 全部改动、构建产物同步与测试（`test-ops-tools` **41/0**、`test-v2` **623/0**、`audit-injection` 动态规则 **730 → 397 字**）

## 下一步最小动作（Next Action）
1. 切回重模型 Planner 会话发送「验收」，审阅 `_agents/handoff/report.md` 与 `git diff`，确认后置 `APPROVED / DONE`。

## 已拍板决策与避坑（勿推翻）
- 四期优化路线图：第一期 `v6.18.0`（已完成）→ 第二期 `v6.19.0`（待验收）→ 第三期 `v6.20.0`（工程化基建 + 退役 `桌面编辑器.html`）→ 第四期 `v6.21.0`（文档精简与 `dev → main` 稳定发版）。
- 红线：零改 `books/**`、`index.js`、`style.css`、`桌面编辑器.html`、`README.md` 及未授权模块；`09-panel.css` 禁反引号/反斜杠；严守 `废案.md §12`；全仓纯 LF；严禁对 `dev` force-push；`main` 禁推。
