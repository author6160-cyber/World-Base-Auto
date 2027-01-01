# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-012（v6.18.0）成熟期优化第一期——长局性能与稳定性治理（2A 滚动基线压缩 + `readBaseStableSig`、2B 副 API FIFO 队列/指数退避/`metaRef0` 修复/悬浮球红点、2C `activeBase` O(N) 索引 + 流式节流与增量 DOM 清洗）
- **当前状态**：**READY_FOR_REVIEW · T-012 Round 3（Worker 已修复 Round 2 review 全部 3 处收尾缺陷，待 Planner 终验）**；当前代码版本 **`6.18.0`**
- **最近更新**：2027-01-01

## 已完成（近期里程碑）
- `ebc919f` → `3e9350c`：**T-012 Round 1/2** 完成 2A/2B/2C 与 Round 1 缺陷修复（`616/0`）
- `1ecc2b5`：Planner Round 2 复验提出 3 处收尾缺陷（`CHANGES_REQUESTED`）
- 本轮：**T-012 Round 3** 完成全部 3 处收尾修复（`startChatObserver` 纯删短路、`mgrAfterMessage` 严格 FIFO、`test-extension.mjs 14.1` 真实首启回放 + `42.5e`/`42.10a` 守卫），`test-v2` **616 通过 / 0 失败**

## 下一步最小动作（Next Action）
1. 切回重模型 Planner 会话发送「验收」，完成 T-012 Round 3 终验（`APPROVED / DONE`）。

## 已拍板决策与避坑（勿推翻）
- 用户拍板：四期优化工程推进（第一期性能稳定性 → 第二期 Token 预算与体检 → 第三期工程化基建+桌面端退役 → 第四期文档精简与发版）；`桌面编辑器.html` 第三期正式退役。
- 红线：零改 `books/**`、`08-maint.js`、`README.md`、`桌面编辑器.html` 及未授权模块；严守 `废案.md §12`；全仓纯 LF；严禁对 `dev` force-push；`main` 禁推。
