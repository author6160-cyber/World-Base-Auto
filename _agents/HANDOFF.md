# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：Task **T-009（v6.15.0）**——第三期收官：#5 分视角关系图谱（SVG）+ 编年史阅读/导出 MD + 标准 ST 世界书导出 + #6 世界线续集继承与模板增量 Diff 回写
- **当前状态**：**CHANGES_REQUESTED · T-009（Round 1 验收发现 5 项缺陷，待轻模型 Worker Round 2 修复）**
- **最近更新**：2026-12-31

## 已完成（近期 commit）
- `69d2f1e`：T-009（v6.15.0）方案规划完成
- `512d40f`：Worker Round 1 完成 `08b-graph-export.js` 与 37 项专项测试
- 本轮：Planner Round 1 代码验收发现 5 项缺陷（含 `saveTextAsFile` 未定义 P0 崩溃，见 `_agents/handoff/review.md`），退回 Round 2 修复

## 下一步最小动作（Next Action）
1. 轻模型 Worker 切入后先拉齐 `dev`（`node _agents/scripts/relay.mjs start dev`），逐项修复 `_agents/handoff/review.md` 中的 5 项问题（`saveTextAsFile` → `saveTextFile(filename, text)`、模板语义级秘密对比与无向关系规范化、不污染 `sticky: 0` 与清空秘密、合并前传卷号顺延与图谱摘要键、补齐专项回归）。
2. 重新执行 `node ext/build-ext.mjs` 与全量校验测试，更新 `report.md` 并将 `state.json` 置回 `READY_FOR_REVIEW`，推送 `checkpoint` 交 Planner 复验。

## 已拍板决策与避坑（勿推翻）
- 三期路线图：T-007（v6.13.0 已完成）→ T-008（v6.14.0 已完成）→ **T-009（v6.15.0 当前 Round 2）**。
- 禁改清单：`books/*`、`桌面编辑器.html`、`index.js`、`style.css`、`01/02/03/04/05/10/10b/12`；`09-panel.css` 禁反引号/反斜杠；全仓纯 LF；`main` 禁推。
