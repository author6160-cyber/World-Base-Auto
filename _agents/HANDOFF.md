# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-012（v6.18.0）成熟期优化第一期——长局性能与稳定性治理（2A 滚动基线压缩 + `readBaseStableSig`、2B 副 API FIFO 队列/指数退避/`metaRef0` 修复/悬浮球红点、2C `activeBase` O(N) 索引 + 流式节流与增量 DOM 清洗）
- **当前状态**：**CHANGES_REQUESTED · T-012 Round 2（Planner Round 1 验收发现 3 项缺陷，待轻模型 Worker 按 `review.md` 修复）**；`VERSION` / `manifest.json` = **`6.18.0`**
- **最近更新**：2027-01-01

## 已完成（近期里程碑）
- `5036917` → `ebc919f`：**T-012（v6.18.0）Round 1**：落地 2A/2B/2C 主体与 `§42` 回归（`test-v2` 612/0、全部非 jsdom 测试 0 失败）
- 本轮：Planner Round 1 验收发现 3 项缺陷（详见 `_agents/handoff/review.md`）：① `mgrAfterMessage` 防抖覆盖丢层 & `orgBusy`/`maintBusy` 后未出队；② 悬浮球红点注册顺序晚于 `bootEditor()` 且缺状态缓存/首启同步；③ `startChatObserver` 纯删节点误触全量扫描 + `_test/test-extension.mjs` 漏补行为断言

## 下一步最小动作（Next Action）
1. 切到轻模型 Worker 会话发送「按 review 修复」，拉齐 `dev` 后逐项修复 `_agents/handoff/review.md` 的 3 项缺陷并补齐回归断言。
2. 重新执行 `node ext/build-ext.mjs` 与全量校验后更新 `report.md`、`state.json`（`READY_FOR_REVIEW`）并推送 `checkpoint`，再切回 Planner 复验。

## 已拍板决策与避坑（勿推翻）
- 用户拍板：采用四期优化工程推进（第一期性能稳定性 → 第二期 Token 预算与体检 → 第三期工程化基建+桌面端退役 → 第四期文档精简与发版）；`桌面编辑器.html` 日常基本不用，第三期正式退役（本期不触碰）。
- 红线：本期零改 `books/**`、`08-maint.js`、`README.md`、`桌面编辑器.html` 及未授权模块；严守 `废案.md §12`；全仓纯 LF；严禁对 `dev` force-push；`main` 禁推。
