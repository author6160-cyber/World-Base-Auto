# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：Task **T-006（v6.12.0）**——剧情分卷大总结（不可变 L1 分卷 + 可选 L2 合卷森林 + 无痛局部降级）与事件流水优化（消除 8 条截断黑洞、留尾防断崖、保真压缩 Prompt）
- **当前状态**：**READY_FOR_DEV · T-006 Round 1（规划已落盘，待轻模型 Worker 接单实现）**；当前代码基线 `VERSION` = `6.11.0`，目标升至 `6.12.0`
- **最近更新**：2026-12-30

## 已完成（近期 commit）
- `0a8fe75`：T-005（v6.11.0）前端 UI 整体优化与悬浮球入口 Round 2 复验通过（APPROVED / DONE）
- 本轮：Planner 完成 T-006（v6.12.0）完整架构规划，归档 `_docs/方案-v6.12.0-剧情分卷大总结与事件流水优化.md` 并写入 `_agents/handoff/plan.md`

## 下一步最小动作（Next Action）
1. 轻模型 Worker 先执行 `node _agents/scripts/relay.mjs status` 对齐 `origin/dev`，阅读 `_agents/handoff/plan.md` 与 `_docs/方案-v6.12.0-剧情分卷大总结与事件流水优化.md` 后按步骤实施。
2. 完成后跑通 `node ext/build-ext.mjs --check`、`node books/build.mjs --check`、`node _test/test-drift.mjs` 及全量 `_test/test-*.mjs`（含新增 `_test/test-story-volumes.mjs`），写 `_agents/handoff/report.md` 并将 `state.json` 置为 `READY_FOR_REVIEW` 后推送 `checkpoint`。

## 已拍板决策与避坑（勿推翻）
- 用户拍板：**1.A 开启可选二级合卷 L2**（默认满 4 卷且留最新 2 卷时合并最旧 4 卷，原 L1 全保留可查看，支持关闭及手动合卷）+ **2 默认每 30 轮 / 未归卷满 20 条兜底 / 自动留尾 3 条不压**（三项可调，`events=0` 仅按轮数）+ **3 自动总结默认关**。
- 红线：不改 `books/*`、`桌面编辑器.html`、`index.js`、`style.css`、`01/02/08/10b/12`；`[data-sjda-story] > .sjda-pfcard` 严格保持 4 直子；`09-panel.css` 禁反引号/反斜杠；全仓纯 LF；严禁触碰 `main`。
