# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-012（v6.18.0）成熟期优化第一期——长局性能与稳定性治理（2A 滚动基线压缩 + `readBaseStableSig`、2B 副 API FIFO 队列/指数退避/`metaRef0` 修复/悬浮球红点、2C `activeBase` O(N) 索引 + 流式节流与增量 DOM 清洗）
- **当前状态**：**CHANGES_REQUESTED · T-012 Round 3（Round 2 复验发现 3 处收尾小 Bug，约 15 行即可修复）**；`VERSION` / `manifest.json` = **`6.18.0`**
- **最近更新**：2027-01-01

## 已完成（近期里程碑）
- `5036917` → `ebc919f` → `3e9350c`：**T-012（v6.18.0）Round 1–2**：2A/2B/2C 主体与 Round 1 三项修复落地（`test-v2` 616/0）
- 本轮：Planner Round 2 复验发现 3 处极小收尾缺陷（详见 `_agents/handoff/review.md`）：① `index.js:1726-1745` 纯删节点跳过后因 `!ids.length` 仍触发全量重扫；② `10-subapi.js:2643` 防抖窗连续两楼到达时把早楼入队导致倒序覆盖；③ `test-extension.mjs` `14.1b` 在 `main` 模式下与 `bootAfterChatReady` 清红点冲突

## 下一步最小动作（Next Action）
1. 切到轻模型 Worker 会话发送「按 review 修复」，拉齐 `dev` 后按 `_agents/handoff/review.md` 修正这 3 处小缺陷（~15 行）并重新构建自测。
2. 推送 `checkpoint` 后切回 Planner 终验通过，随即推进第二期 `v6.19.0`（Token 预算与上下文治理）。

## 已拍板决策与避坑（勿推翻）
- 用户拍板：四期优化工程推进（第一期性能稳定性 → 第二期 Token 预算与体检 → 第三期工程化基建+桌面端退役 → 第四期文档精简与发版）；`桌面编辑器.html` 第三期正式退役。
- 红线：本期零改 `books/**`、`08-maint.js`、`README.md`、`桌面编辑器.html` 及未授权模块；严守 `废案.md §12`；全仓纯 LF；严禁对 `dev` force-push；`main` 禁推。
