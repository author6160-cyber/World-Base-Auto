# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-013（v6.19.0）成熟期优化第二期——`<world_auto>` 零配置静默 LOD 软预算 + 常驻大户体检转触发、`recordBlock()` 去重瘦身（730→397 字）、面板快捷筛选胶囊与诊断页一键复制脱敏排障报告
- **当前状态**：**DONE · v6.19.0（T-013 Round 2 终验通过 APPROVED，四期工程已完成 2/4）**；`VERSION` / `manifest.json` = **`6.19.0`**
- **最近更新**：2027-01-01

## 已完成（近期里程碑）
- `5036917` → `1c701e6`：**T-012（v6.18.0）** 第一期长局性能与稳定性治理（`APPROVED / DONE`）
- `d3a1e23` → `f33505a` → `cdebd55` → `993e40f`：**T-013（v6.19.0）** 第二期 Token 预算分级压缩、动态规则瘦身（-45.6%）与筛选胶囊/脱敏报告全部落地并通过 Round 2 终验（`test-v2` 623/0、`test-ops-tools` 42/0、`test-worldbook` 44/0、`test-drift` 58/0）

## 下一步最小动作（Next Action）
1. 可在酒馆 `dev` 分支点「更新」真机实测 v6.19.0；或直接通知 Planner 开启**第三期 `T-014`（v6.20.0）规划**：抽 `ext/shared.js` 消灭双端重复纯函数、拆薄巨型模块、统一世界书构建、补 `_test/run-all.mjs` + `package.json`（含 `jsdom`）+ GitHub Actions CI，并正式退役移除 `桌面编辑器.html` 与 `test-desktop.mjs`。
2. 如实测遇到小 Bug/微调可直接找轻模型 Worker 快速直修。

## 已拍板决策与避坑（勿推翻）
- 四期优化路线图：第一期 `v6.18.0`（已完成）→ 第二期 `v6.19.0`（已完成）→ 第三期 `v6.20.0`（工程化基建 + 正式退役 `桌面编辑器.html`）→ 第四期 `v6.21.0`（文档精简与 `dev → main` 稳定发版）。
- 红线：严守 `废案.md §12`；全仓纯 LF；严禁对 `dev` force-push；`main` 禁推（未经明确解禁不得触碰）。
