# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：Task **T-008（v6.14.0）**——第二期运维工具包：#2 开局冷启动拆解 + #3 零 LLM 本地体检与双条目无损合并 + #4 副 API 漏层检测与按需区间补录
- **当前状态**：**READY_FOR_REVIEW · T-008（Round 1，待重模型 Planner 验收）**；方案见 `_docs/方案-v6.14.0-冷启动拆解本地体检合并与漏层补录.md`，汇报见 `_agents/handoff/report.md`
- **最近更新**：2026-12-31

## 已完成（近期 commit）
- `2ee3a50`：T-007（v6.13.0）Round 2 复验通过（`APPROVED / DONE`）
- `895ed44`：Planner 立项输出 T-008（v6.14.0）任务单 `_agents/handoff/plan.md`
- 本轮：Worker 完成 Step 1–5 开发、构建与回归（`build --check`、`test-drift` 0 失败、`test-ops-tools` **30/0**、全量 `test-*.mjs` 0 失败），提交待验收

## 下一步最小动作（Next Action）
1. 重模型 Planner 切入后执行 `node _agents/scripts/relay.mjs status` 拉齐 `dev`，审阅 `_agents/handoff/report.md` 与 `git diff`，决定 `APPROVED / DONE` 或 `CHANGES_REQUESTED`。
2. 验收通过后进入第三期 T-009（v6.15.0：#5 图谱/编年史导出/标准世界书导出 + #6 续集继承/模板回写）。

## 已拍板决策与避坑（勿推翻）
- 三期路线图：T-007（已完成）→ **T-008（当前）** → T-009（v6.15.0）。
- 禁改清单：`books/*`、`桌面编辑器.html`、`index.js`、`style.css`、`01-schema.js`、`03-render-player.js`、`12-we-engine.js`、`13-templates-boot.js`；`09-panel.css` 禁反引号/反斜杠；全仓纯 LF；`main` 禁推。
