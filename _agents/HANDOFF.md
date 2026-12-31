# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：Task **T-009（v6.15.0）**——第三期收官：#5 分视角关系图谱（SVG）+ 编年史阅读/导出 MD + 标准 ST 世界书导出 + #6 世界线续集继承与模板增量 Diff 回写
- **当前状态**：**READY_FOR_REVIEW · T-009（Round 1 开发与自测完成，待重模型 Planner 验收）**
- **最近更新**：2026-12-31

## 已完成（近期 commit）
- `a92e499`：T-008（v6.14.0）Round 2 复验通过（`APPROVED / DONE`；`test-ops-tools` 36/0）
- `69d2f1e`：T-009（v6.15.0）规划完成（`_docs/方案-v6.15.0-关系图谱编年史导出世界书与续集模板同步.md`）
- 本轮：Worker 完成 T-009 全部开发与自测（新建 `08b-graph-export.js` 与 `test-assets-viz.mjs`，构建 `6.15.0` 产物同步，`test-assets-viz` 37/0，`test-drift` 58/0，全量测试 0 失败）。

## 下一步最小动作（Next Action）
1. 重模型 Planner 切入后拉齐 `dev`，阅读 `_agents/handoff/report.md` 并逐条核对 `plan.md` 验收标准。
2. 通过后将 `state.json` 置为 `DONE`（三期路线图全部收官）；若需修改则置为 `CHANGES_REQUESTED` 并列出精确 `file:line`。

## 已拍板决策与避坑（勿推翻）
- `storySelectChronicle(st)` 返回字段为 `sums`（非 `nodes`），`08b-graph-export.js` 已按实际实现对齐。
- 禁改清单：`books/*`、`桌面编辑器.html`、`index.js`、`style.css`、`01/02/03/04/05/10/10b/12` 均零改动；`09-panel.css` 无反引号/反斜杠；全仓纯 LF；`main` 禁推。
