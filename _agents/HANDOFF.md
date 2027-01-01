# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-012（v6.18.0）成熟期优化第一期——长局性能与稳定性治理（2A 滚动基线压缩 + `readBaseStableSig`、2B 副 API FIFO 队列/指数退避/`metaRef0` 修复/悬浮球红点、2C `activeBase` O(N) 索引 + 流式节流与增量 DOM 清洗）
- **当前状态**：**DONE · v6.18.0（T-012 Round 3 终验通过 APPROVED）**；`VERSION` / `manifest.json` = **`6.18.0`**
- **最近更新**：2027-01-01

## 已完成（近期里程碑）
- `5036917` → `ebc919f` → `c302f57` → `3e9350c` → `1ecc2b5` → `e4fbd80`：**T-012（v6.18.0）** 第一期长局性能与稳定性治理全部落地并通过 Round 3 终验（`test-v2` 616/0、`test-ops-tools` 38/0、`test-worldbook` 44/0、`test-drift` 58/0、`audit-injection` 0 退化）
- 本轮：Planner 终验通过（`APPROVED / DONE`），四期优化工程已完成 1/4

## 下一步最小动作（Next Action）
1. 可在酒馆 `dev` 分支点「更新（Update）」真机实测 v6.18.0；或直接通知 Planner 开启**第二期 `T-013`（v6.19.0）规划**：`<world_auto>` 零配置分级软预算 + 常驻大户体检、`recordBlock` 与 `03-写入格式.md` 去重瘦身、面板快捷筛选胶囊与一键脱敏排障报告。
2. 如实测遇到小 Bug/微调可直接找轻模型 Worker 快速直修。

## 已拍板决策与避坑（勿推翻）
- 四期优化路线图（`_docs/方案-v6.18.0-长局性能稳定性优化与四期路线图.md`）：第一期 `v6.18.0`（已完成）→ 第二期 `v6.19.0`（Token 预算与高频体验）→ 第三期 `v6.20.0`（工程化基建 + 正式退役 `桌面编辑器.html`）→ 第四期 `v6.21.0`（文档精简与 `dev → main` 稳定发版）。
- 红线：严守 `废案.md §12`；全仓纯 LF；严禁对 `dev` force-push；`main` 禁推（未经明确解禁不得触碰）。
