# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-014b（v6.20.0）修复 GitHub Actions `test:strict` 门禁失败（`_test/test-extension.mjs` 节流等待 + `_test/test-ui-v2.mjs` 夹具/旧断言漂移）并优化 `_test/run-all.mjs` 失败摘录
- **当前状态**：**READY_FOR_REVIEW · T-014b Round 1（Worker 修复完成，`npm run check && npm run test:strict` 31/31 全绿 1671/0，待 Planner 验收）**；`VERSION` / `manifest.json` / `package.json` = **`6.20.0`**
- **最近更新**：2027-01-01

## 已完成（近期里程碑）
- `5036917` → `1c701e6`：**T-012（v6.18.0）** 第一期长局性能与稳定性治理（`APPROVED / DONE`）
- `d3a1e23` → `a4e9eba`：**T-013（v6.19.0）** 第二期 Token 预算分级压缩、动态规则瘦身（-45.6%）与高频体验打磨（`APPROVED / DONE`）
- `1e2393e` → `6ef07d9`：**T-014（v6.20.0）** 第三期工程防退化基建、单源共享、模块拆薄与桌面端正式退役
- 本轮（**T-014b**）：零改业务源码，修复 `test-extension.mjs`（补 `await 120ms` 等 80ms 流式节流，**122/0**）与 `test-ui-v2.mjs`（`openP()`→`openCur()`、补 `sleep`、`dom.window.Event`→`parentWin.Event`、同步 `v6.13.0` `技能`/`秘密` 字段顺序，**373/0**）；增强 `run-all.mjs` 失败关键行摘录；全量 `npm run test:strict` **31 PASS / 0 SKIP / 0 FAIL（1671/0）**。

## 下一步最小动作（Next Action）
1. 切回重模型 Planner 会话发送「验收」，核查 `_agents/handoff/report.md` 及 GitHub Actions `dev` 分支转绿结果。
2. 验收通过后开启第四期（收官期）`T-015`（v6.21.0）规划：拆分 `CHANGELOG.md`、精简玩家向 `README.md`（≤15 KB）与发版筹备。

## 已拍板决策与避坑（勿推翻）
- 四期优化路线图：第一期 `v6.18.0`（完成）→ 第二期 `v6.19.0`（完成）→ 第三期 `v6.20.0`（T-014b 待验收）→ 第四期 `v6.21.0`（文档精简与发版筹备）。
- 红线：`桌面编辑器.html` 已正式退役（禁回潮）；全仓纯 LF；严禁提交 `node_modules/` 或 `package-lock.json`；严禁对 `dev` force-push；`main` 禁推（未经明确解禁不得触碰）。
