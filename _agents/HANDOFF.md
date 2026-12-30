# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-002（v6.9.0）开场白（第 0 楼）自动整理门禁+首轮自动并入，以及副 API 设定共创助手（三档权限硬锁 + 沙盒 Diff 逐项勾选审单 + 一键撤销）
- **当前状态**：**READY_FOR_DEV（T-002 Round 1）** — Planner 已完成规划并落盘 `_agents/handoff/plan.md` 与 `_docs/方案-v6.9.0-开场白保护与副API助手.md`，待轻模型 Worker 接单开发
- **最近更新**：2026-12-30

## 已完成（近期 commit）
- `8c09a21`：T-001（v6.8.0）Round 2 Planner 复验通过（APPROVED / DONE，全量 26 支 1565 项 0 失败）
- 本轮：Planner 接管并完成 T-002（v6.9.0）架构设计与任务单（`_docs/方案-v6.9.0-开场白保护与副API助手.md` + `_agents/handoff/plan.md`）

## 下一步最小动作（Next Action）
1. 轻模型 Worker 执行 `node _agents/scripts/relay.mjs status` 拉齐 `origin/dev`，读取 `_agents/handoff/plan.md` 按 Step 1~6 实现 T-002（v6.9.0）。
2. 完成 `node ext/build-ext.mjs --check`、`node books/build.mjs --check`、`node _test/test-drift.mjs`、全量 `_test/test-*.mjs`（含 `§38` 与 UI 新增用例）、`node _test/audit-injection.mjs` 后写 `report.md` 置 `READY_FOR_REVIEW` 并推送 `dev`。

## 已拍板决策与避坑（勿推翻）
- 本期助手只做「设定创作/编辑 + 设定方向共创 + 审单勾选 + 一键撤销」，暂不做全插件（剧情/玩家账目/删除条目/分类停用），权限为 JS 代码级硬拦截。
- 第 0 楼开场白跳过自动整理，首轮正式回复自动并入未入库的第 0 楼（前情不重复）；`MESSAGE_SWIPED` 防抖 `1600ms`（`MESSAGE_RECEIVED` 保持 `500ms`）。
- 助手模块独立拆为 `script/src/10b-assist.js`（挂在 `ext/build-ext.mjs`）；`09-panel.css` 禁反引号与反斜杠；全仓纯 LF；`main` 禁推。
