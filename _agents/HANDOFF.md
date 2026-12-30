# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-003（v7.0.0）落地「长篇剧情蓝图 + 伏笔按需唤醒 + 副 API 事实核销 + 分卷归档记忆 + 编剧共创审单流」（方案见 `_docs/方案-v7.0.0-长篇剧情蓝图与编剧共创.md` 与 `_agents/handoff/plan.md`）
- **当前状态**：**READY_FOR_REVIEW（T-003 v7.0.0 开发与自测完成，待 Planner 验收）**（全量 26 支测试 0 失败 0 SKIP）
- **最近更新**：2026-12-30

## 已完成（近期 commit）
- `0230a73`：T-002（v6.9.0）Round 2 复验通过（APPROVED / DONE）
- `2a42555`：Planner 完成 T-003（v7.0.0）方案规划
- 本轮：Worker 完成 T-003（v7.0.0）全部模块、`test-v2 §39`（567/0）、`test-ui-v2`（378/0）、`test-drift`（56/0）、`audit-injection §H` 及全部 26 支测试（0 失败 / 0 SKIP），写入 `_agents/handoff/report.md`

## 下一步最小动作（Next Action）
1. 切重模型 Planner 会话发送「验收」，拉齐 `origin/dev` 后审阅 `_agents/handoff/report.md` 与 `git diff`，验收并写入 `review.md`。

## 已拍板决策与避坑（勿推翻）
- 新模块命名为 `script/src/06-blueprint.js`（`bp*` 命名、`sjda_blueprint`），**严禁创建 `06-plot-engine.js` 或使用 `test-drift.mjs` 禁止的 9 个旧剧情引擎符号**。
- 零倒计时/零自动推进；`secret` 物理隔离永不进主 AI；剧情页蓝图用 `.sjda-bpbox`（**严禁 `.sjda-pfcard`** 以保 4 卡顺序断言）；`长期规划` 仅编剧审单传 `allowAuthorPlan: true` 放行，主 AI / 日常副 API 仍硬拦；`09-panel.css` 禁反引号与反斜杠；`main` 禁推。
