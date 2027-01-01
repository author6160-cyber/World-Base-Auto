# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-014（v6.20.0）成熟期优化第三期——`ext/shared.js` 单源共享、巨型模块拆薄、世界书构建统一、`_test/run-all.mjs` + `package.json` + CI 门禁、正式退役 `桌面编辑器.html` 与 `test-desktop.mjs`
- **当前状态**：**READY_FOR_REVIEW · T-014 Round 1（Worker 开发与自测完成，待重模型 Planner 验收）**；当前代码版本 **`6.20.0`**
- **最近更新**：2027-01-01

## 已完成（近期里程碑）
- `5036917` → `1c701e6`：**T-012（v6.18.0）** 第一期长局性能与稳定性治理（`APPROVED / DONE`）
- `d3a1e23` → `a4e9eba`：**T-013（v6.19.0）** 第二期 Token 预算分级压缩、动态规则瘦身（-45.6%）与高频体验打磨（`APPROVED / DONE`，已完成 2/4）
- 本轮（**T-014 / v6.20.0**）：完成 3A-1 `ext/shared.js` 单源共享与内联、3A-2 `10-subapi.js` 拆 3 份 + `11-sheets-export.js` 拆出 `11b-panel-events.js`、3A-3 `books/build.mjs` 复用 `buildRulesArtifacts` + `package.json` 版本联动、3B `run-all.mjs`/`package.json`/CI、4B 退役 `桌面编辑器.html` 与 `_test/test-desktop.mjs` 并升级 `test-drift.mjs`（72/0）；`run-all.mjs` **19 PASS / 12 SKIP(jsdom) / 0 FAIL（1049/0）**，`--strict` 正确退出 1，`audit-injection` 0 退化（动态规则 397 字）。

## 下一步最小动作（Next Action）
1. 切回重模型 Planner 会话发送「验收」，审查 `_agents/handoff/report.md` 与本次 `dev` 改动，出具 `review.md`。
2. 验收通过后进入第四期 `v6.21.0`（文档精简与 `dev → main` 稳定发版准备）。

## 已拍板决策与避坑（勿推翻）
- 四期优化路线图：第一期 `v6.18.0`（完成）→ 第二期 `v6.19.0`（完成）→ 第三期 `v6.20.0`（待验收）→ 第四期 `v6.21.0`（文档精简与发版）；已退役 `桌面编辑器.html`。
- 红线：本期零改 `books/frag/*.md`、`books/sub/*.md`、`README.md`、`style.css` 及未授权模块；严禁提交 `node_modules/`；全仓纯 LF；严禁对 `dev` force-push；`main` 禁推。
