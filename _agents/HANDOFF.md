# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-012（v6.18.0）成熟期优化第一期——长局性能与稳定性治理（2A 滚动基线压缩 + `readBaseStableSig`、2B 副 API FIFO 队列/指数退避/`metaRef0` 修复/悬浮球红点、2C `activeBase` O(N) 索引 + 流式节流与增量 DOM 清洗）
- **当前状态**：**READY_FOR_REVIEW · T-012 Round 2（Worker 已修复 review 全部 3 项缺陷，待重模型 Planner 复验）**；当前代码版本 **`6.18.0`**
- **最近更新**：2027-01-01

## 已完成（近期里程碑）
- `ebc919f`：**T-012 Round 1** 完成 2A/2B/2C 开发与 `§42` 回归（`612/0`）
- `c302f57`：Planner Round 1 验收提出 3 项缺陷（`CHANGES_REQUESTED`）
- 本轮：**T-012 Round 2** 修复全部 3 项缺陷（副 API 防抖入队与锁释放出队、红点状态缓存与提前挂载、观察器纯删跳过），补齐 `42.5d`–`42.5f`、`42.10b` 及 `test-extension.mjs §14`（`test-v2` **616 通过 / 0 失败**）

## 下一步最小动作（Next Action）
1. 切回重模型 Planner 会话发送「验收」，复验 Round 2 修复与 `_agents/handoff/report.md`，通过后置 `APPROVED / DONE`。

## 已拍板决策与避坑（勿推翻）
- 用户拍板：四期优化工程推进（第一期性能稳定性 → 第二期 Token 预算与体检 → 第三期工程化基建+桌面端退役 → 第四期文档精简与发版）；`桌面编辑器.html` 第三期正式退役。
- 红线：零改 `books/**`、`08-maint.js`、`README.md`、`桌面编辑器.html` 及未授权模块；严守 `废案.md §12`；全仓纯 LF；严禁对 `dev` force-push；`main` 禁推。
