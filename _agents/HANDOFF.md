# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-001（v6.8.0）优化剧情页「下一步剧情」模块与副 API 设定/剧情写入（方案见 `_docs/方案-v6.8.0-下一步剧情与副API优化.md` 与 `_agents/handoff/plan.md`）
- **当前状态**：**READY_FOR_DEV（T-001 Round 1，待轻模型 Worker 接单开发）**；当前代码基线为 `v6.7.1`
- **最近更新**：2026-12-30

## 已完成（近期 commit）
- `bcf9d51`：v6.7.1 审计修复 9 项 + 玩家/观察模式提示词增强（全量 26 支 1534 项 0 失败）
- `9659ff0`：安装 `dual-model-handoff` 并升级 `git-agent-relay` 与 `_skills-export/`
- 本轮（待推）：T-001 完整实施规划落盘至 `_docs/方案-v6.8.0-下一步剧情与副API优化.md` 与 `_agents/handoff/`；升级 `dual-model-handoff` / `git-agent-relay` 支持云端独立沙盒 `_agents/handoff/` Git 接力并同步 `_skills-export/` 与个人技能库

## 下一步最小动作（Next Action）
1. 轻模型 Worker 窗口先同步 `dev`（`node _agents/scripts/relay.mjs start dev`），读取 `_agents/handoff/state.json` 与 `_agents/handoff/plan.md`（同 `_docs/方案-v6.8.0-下一步剧情与副API优化.md`）。
2. 严格按 `plan.md` Step 1–5 在 `dev` 分步实现 v6.8.0（可按小步多打 `checkpoint`），更新 `_agents/handoff/report.md`（≤60 行）与 `state.json`（`READY_FOR_REVIEW`）并推送 `dev`。
3. 切回 Planner 窗口执行「验收」；验收通过且用户酒馆实测确认、明确解禁 `main` 后再合 `main` 打 tag。

## 已拍板决策与避坑（勿推翻）
- 副 API 坚持**模式 A（单次调用 · `<world_edit>` + `<story_edit>` 双分区，向下兼容旧格式）**，不做双调用；每轮顺手整理整库默认关闭（配置页留开关）。
- `长期规划` 严格**作者锁定**（AI 禁写，只更新 `规划进展`）；下一步剧情保留单条「整段」与旧数据兼容、`nextLast` 绝不自动注入。
- 剧情页副 API 摘要条用 `.sjda-mgrbar`（**勿用 `.sjda-pfcard`**），保留既有测试文案锚点；仅更新 `test-v2.mjs` 中计划明确指出的 2 处旧断言（约 L1767、L2518）。
- `VERSION` / `CAT_DEFS` / `CAT_DEFAULT_PROMPTS` 保持 2 空格缩进；全仓纯 LF；`main` 禁推。
- 校验：`node ext/build-ext.mjs --check`、`node books/build.mjs --check`、`node _test/test-drift.mjs`、全量 `_test/test-*.mjs`、`node _test/audit-injection.mjs`。
