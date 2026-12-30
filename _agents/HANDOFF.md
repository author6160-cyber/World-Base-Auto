# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-001（v6.8.0）按 `_agents/handoff/review.md` 完成第 2 轮 5 项验收问题修复（方案见 `_docs/方案-v6.8.0-下一步剧情与副API优化.md`）
- **当前状态**：**CHANGES_REQUESTED（T-001 Round 2，待轻模型 Worker 按 review 修复）**；当前代码基线 `v6.8.0`（`955ef5c`）
- **最近更新**：2026-12-30

## 已完成（近期 commit）
- `5d86405`：推送 T-001 方案至 `dev` 并升级双模型云端沙盒接力技能
- `955ef5c`：Worker 完成 T-001 Round 1 实现（全量 26 支 1557 项 0 失败）
- 本轮（Planner 验收）：深度审查发现 5 处内部逻辑缺陷，已写入 `_agents/handoff/review.md` 并置为 `CHANGES_REQUESTED`（Round 2）

## 下一步最小动作（Next Action）
1. 轻模型 Worker 拉齐 `dev`（`node _agents/scripts/relay.mjs start dev`），读取 `_agents/handoff/review.md` 逐项修复 5 个问题：
   - `10-subapi.js:1808-1830` 关系字段改读 `it.rel.a/b`；`1840` 改用 `on === false` 并补锁定/禁整标签；
   - `04-story-inject.js:388-407` 场景回退仅在 `lastLog` 失效时回退尾部连续段，避免中间楼层误覆盖末楼；
   - `10-subapi.js:2115-2137` 重试后补 `floor_changed` 校验（截断放宽至 1200），去掉 `baseEditedWhileWaiting` 的 `!opts.force`；
   - `04-story-inject.js:1453` `CHAT_CHANGED` 清空 `UI.nextKeepDraft/nextPrev/mgrDetail`；`11-sheets-export.js` 补就地刷新徽标与预览框。
2. 重建产物（`node ext/build-ext.mjs`），补齐回归断言，跑全量校验，更新 `_agents/handoff/report.md` 与 `state.json`（`READY_FOR_REVIEW`）后推送 `dev`。

## 已拍板决策与避坑（勿推翻）
- 副 API 保持模式 A 单次双分区协议、默认关整库整理；`main` 禁推；全仓纯 LF；`VERSION` / `CAT_DEFS` / `CAT_DEFAULT_PROMPTS` 保持 2 空格缩进。
- 校验：`node ext/build-ext.mjs --check`、`node books/build.mjs --check`、`node _test/test-drift.mjs`、全量 `_test/test-*.mjs`、`node _test/audit-injection.mjs`。
