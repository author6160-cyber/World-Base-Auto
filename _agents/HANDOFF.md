# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：Task **T-006（v6.12.0）**——剧情分卷大总结（不可变 L1 分卷 + 可选 L2 合卷森林 + 无痛局部降级）与事件流水优化
- **当前状态**：**CHANGES_REQUESTED · T-006 Round 2（Planner Round 1 验收发现 3 项 P1 + 2 项 P2 缺陷，待轻模型 Worker 按 `review.md` 修复）**；`VERSION` / `manifest.json` = `6.12.0`
- **最近更新**：2026-12-31

## 已完成（近期 commit）
- `1983307`：T-006（v6.12.0）方案规划完成（归档于 `_docs/方案-v6.12.0-剧情分卷大总结与事件流水优化.md`）
- `be11be7`：T-006 Round 1 实现完成（分卷森林、事件流水、剧情卷宗 UI 与专项回归）
- 本轮：Planner Round 1 验收完成（`CHANGES_REQUESTED`，详见 `_agents/handoff/review.md`）

## 下一步最小动作（Next Action）
1. 轻模型 Worker 先同步 `origin/dev`，阅读 `_agents/handoff/review.md` 逐项修复 5 项缺陷（L2 过时复活守卫、L2 子卷修复入口与受损拦截、自动封卷失败不推进 `autoSumAt`、`storySortSums` 全序比较、去重头部编辑按钮）。
2. 重跑 `node ext/build-ext.mjs` 与全量校验/测试（含新增的 L2 过时/拦截与自动封卷失败重试回归），更新 `report.md` 置回 `READY_FOR_REVIEW` 并推送 `checkpoint`。

## 已拍板决策与避坑（勿推翻）
- 用户拍板：**1.A 开启可选二级合卷 L2** + **2 默认每 30 轮 / 20 条兜底 / 留尾 3 条可调** + **3 自动总结默认关**。
- 红线：不改 `books/*`、`桌面编辑器.html`、`index.js`、`style.css`、`01/02/08/10b/12`；`09-panel.css` 禁反引号/反斜杠；全仓纯 LF；严禁触碰 `main`。
