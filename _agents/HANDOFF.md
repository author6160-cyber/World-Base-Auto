# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：Task **T-009（v6.15.0）**——第三期收官：#5 分视角关系图谱（SVG）+ 编年史阅读/导出 MD + 标准 ST 世界书导出 + #6 世界线续集继承与模板增量 Diff 回写
- **当前状态**：**READY_FOR_DEV · T-009（Round 1，待轻模型 Worker 接单开发）**；前两期 T-007（v6.13.0）与 T-008（v6.14.0）均已复验 `APPROVED`
- **最近更新**：2026-12-31

## 已完成（近期 commit）
- `a92e499`：T-008（v6.14.0）Round 2 复验通过（`APPROVED / DONE`；`test-ops-tools` 36/0）
- 本轮：Planner 完成第三期 **T-009（v6.15.0）** 方案归档（`_docs/方案-v6.15.0-关系图谱编年史导出世界书与续集模板同步.md`）与任务单（`_agents/handoff/plan.md`）

## 下一步最小动作（Next Action）
1. 轻模型 Worker 切入后执行 `node _agents/scripts/relay.mjs start dev` 拉齐 `dev`，完整阅读 `_agents/handoff/plan.md` 与 `_docs/方案-v6.15.0-关系图谱编年史导出世界书与续集模板同步.md`。
2. 新建 `script/src/08b-graph-export.js` 并按 Step 1–5 开发 v6.15.0，新增纯 Node 专项测试 `_test/test-assets-viz.mjs`，跑通构建校验、漂移测试与全量测试后写 `report.md` 并推 `checkpoint` 交 Planner 验收。

## 已拍板决策与避坑（勿推翻）
- 三期路线图：T-007（v6.13.0 已完成）→ T-008（v6.14.0 已完成）→ **T-009（v6.15.0 当前收官期）**。
- T-009 红线：关系图谱严格按 `role`/`org`/`relic`/`geo` 分视角（严守 `废案.md §10` 绝不 8 类混画）；前传编年史导入标 `legacy: true` 防空楼/删楼误降级；模板增量同步绝不删除模板既有条目；所有底栏按钮须有已注册委托键。
- 禁改清单：`books/*`、`桌面编辑器.html`、`index.js`、`style.css`、`01/02/03/04/05/10/10b/12`；`09-panel.css` 禁反引号/反斜杠；全仓纯 LF；`main` 禁推。
