# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-001（v6.8.0）下一步剧情模块与副 API 设定/剧情写入优化已完成并通过 Planner 复验，待用户酒馆体验或解禁合入 `main`
- **当前状态**：**DONE · 待实测/待合 main**（`VERSION` / `manifest.json` = **6.8.0**；`build-ext --check`、`books/build --check`、`test-drift` 54/0、`test-v2` 533/0、全量 26 支 **1565 项 0 失败 0 SKIP**）
- **最近更新**：2026-12-30

## 已完成（近期 commit）
- `5d86405`：推送 T-001 方案（`_docs/方案-v6.8.0-下一步剧情与副API优化.md`）并升级 `dual-model-handoff` / `git-agent-relay` 云端沙盒接力模式
- `955ef5c`：Worker 完成 T-001 Round 1 全量实现（下一步剧情恢复上次/持续保留/角色主体/插拍/批量拆拍/预览 + 副 API 单次双分区/前情硬隔离/分层上下文/场景增量与回退/大总结 12 条触发/摘要条）
- `43c03ac`：Planner Round 1 验收指出 5 项内部逻辑缺陷（`CHANGES_REQUESTED`）
- `1604adf`：Worker Round 2 全部修复并补齐回归（`test-v2 §37 H/I/J`、`test-ui-v2 5ae`）
- 本轮：Planner Round 2 复验通过（`APPROVED / DONE`）

## 下一步最小动作（Next Action）
1. 用户可在酒馆切 `dev` 分支更新体验 v6.8.0；若发现细节问题，日常小改直接找轻模型 Worker（`FAST_TRACK`），大改动找 Planner。
2. 确认稳定且用户明确解禁 `main` 后：清理 `_agents/handoff/` + 重置本文件为空闲 → 常规 merge `dev` → `main` → 打 `v6.8.0` tag（当前 `main` 停 `v6.1.1` 禁推）。

## 已拍板决策与避坑（勿推翻）
- 副 API 坚持模式 A（单次调用 `<world_edit>` + `<story_edit>` 双分区，向下兼容旧格式）；每轮顺手整理整库默认关闭（配置页留开关）。
- `长期规划` 严格作者锁定；`nextLast` 绝不自动注入；剧情页摘要条用 `.sjda-mgrbar`（勿用 `.sjda-pfcard`）。
- `VERSION` / `CAT_DEFS` / `CAT_DEFAULT_PROMPTS` 保持 2 空格缩进；全仓纯 LF；`main` 禁推。
- 校验：`node ext/build-ext.mjs --check`、`node books/build.mjs --check`、`node _test/test-drift.mjs`、全量 `_test/test-*.mjs`、`node _test/audit-injection.mjs`。
