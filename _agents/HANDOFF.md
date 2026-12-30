# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-002（v6.9.0）开场白（第 0 楼）自动整理门禁+首轮自动并入，以及副 API 设定共创助手（三档权限硬锁 + 沙盒 Diff 逐项勾选审单 + 一键撤销）
- **当前状态**：**READY_FOR_REVIEW（T-002 Round 1）** — Worker 已完成实现、构建与全量验证（26 支 1596 项 0 失败 0 SKIP），待 Planner 验收
- **最近更新**：2026-12-30

## 已完成（近期 commit）
- `8c09a21`：T-001（v6.8.0）Round 2 Planner 复验通过（APPROVED / DONE）
- `b01f2f9`：T-002（v6.9.0）Planner 方案规划（`_docs/方案-v6.9.0-开场白保护与副API助手.md` + `_agents/handoff/plan.md`）
- 本轮：Worker 完成 T-002 实现、修复 3 处实测缺陷、补齐 `§38` 与 UI 用例，结果见 `_agents/handoff/report.md`

## 下一步最小动作（Next Action）
1. Planner 切回重模型会话，执行 `node _agents/scripts/relay.mjs status` 拉齐 `origin/dev`。
2. 阅读 `_agents/handoff/report.md` 与 `git diff --stat`，按 `plan.md` 逐项验收并写入 `review.md`。

## 已拍板决策与避坑（勿推翻）
- 本期助手只做「设定创作/编辑 + 设定方向共创 + 审单勾选 + 一键撤销」，权限为 JS 代码级硬拦截；`readOps()` 必须保留 `openingDoneKey`。
- 第 0 楼开场白跳过自动整理，首轮正式回复自动并入未入库的第 0 楼；`MESSAGE_SWIPED` 防抖 `1600ms`。
- 助手模块独立为 `script/src/10b-assist.js`；`09-panel.css` 禁反引号与反斜杠；全仓纯 LF；`main` 禁推。
