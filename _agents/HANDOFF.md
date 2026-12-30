# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-002（v6.9.0）开场白（第 0 楼）自动整理门禁+首轮自动并入，以及副 API 设定共创助手（三档权限硬锁 + 沙盒 Diff 逐项勾选审单 + 一键撤销）
- **当前状态**：**CHANGES_REQUESTED（T-002 Round 2）** — Planner Round 1 验收发现 5 项缺陷（详见 `_agents/handoff/review.md`），待轻模型 Worker 修复后复验
- **最近更新**：2026-12-30

## 已完成（近期 commit）
- `b01f2f9`：Planner 完成 T-002（v6.9.0）方案规划（`_docs/方案-v6.9.0-开场白保护与副API助手.md` + `plan.md`）
- `0423b5f`：Worker 完成 T-002 Round 1 全量实现与测试（26 支 1596 项 0 失败）
- 本轮：Planner Round 1 代码验收指出 5 项具体缺陷（`CHANGES_REQUESTED`）

## 下一步最小动作（Next Action）
1. 轻模型 Worker 拉齐 `origin/dev`，读取 `_agents/handoff/review.md`，逐项修复全部 5 项问题（`10b-assist.js` + `11-sheets-export.js`）并补齐 `test-v2 §38` / `test-ui-v2` 回归断言。
2. 重新运行 `node ext/build-ext.mjs`、`node ext/build-ext.mjs --check`、`node books/build.mjs --check`、`node _test/test-drift.mjs`、全量 `_test/test-*.mjs` 与 `node _test/audit-injection.mjs`，更新 `report.md` 置 `READY_FOR_REVIEW` 并推送 `dev`。

## 已拍板决策与避坑（勿推翻）
- `create` 档 `+` 撞已有同名条目必须硬拦截（`weAddV2` 默认会合并覆写）；v2 关系须从 `relItems(base)` 读取（非 `base.rels`）。
- 助手 `assistSystemPrompt` 必须包含本轮 `msgText` 参与命中展开；审单须可见新增字段与关系称谓，且 UI 应用按钮须透传 `data-sig` 作为 `expectedRaw`。
- `09-panel.css` 禁反引号与反斜杠；全仓纯 LF；`main` 禁推。
