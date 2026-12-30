# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-002（v6.9.0）开场白（第 0 楼）自动整理保护与副 API 设定共创助手已完成并通过 Planner 复验，待用户酒馆体验或解禁合入 `main`
- **当前状态**：**DONE · 待实测/待合 main**（`VERSION` / `manifest.json` = **6.9.0**；`build-ext --check`、`books/build --check`、`test-drift` 55/0、`test-v2` 555/0、`test-ui-v2` 372/0、`audit-injection` 正常）
- **最近更新**：2026-12-30

## 已完成（近期 commit）
- `b01f2f9`：Planner 完成 T-002（v6.9.0）方案规划（`_docs/方案-v6.9.0-开场白保护与副API助手.md` + `plan.md`）
- `0423b5f`：Worker 完成 T-002 Round 1 全量实现（第 0 楼门禁+首轮自动并入+swipe 防抖 + 独立模块 `10b-assist.js` 设定共创助手）
- `1c8b2e1`：Planner Round 1 验收指出 5 项缺陷（`CHANGES_REQUESTED`）
- `b422064`：Worker Round 2 全部修复并补齐回归（`test-v2 §38.10~38.12`、`test-ui-v2` 明细与 `data-sig`）
- 本轮：Planner Round 2 复验通过（`APPROVED / DONE`）

## 下一步最小动作（Next Action）
1. 用户可在酒馆切 `dev` 分支更新体验 v6.9.0；日常小改/微调直接找轻模型 Worker（`FAST_TRACK`），二期全插件助手等大改动找 Planner。
2. 确认稳定且用户明确解禁 `main` 后：清理 `_agents/handoff/` + 重置本文件为空闲 → 常规 merge `dev` → `main` → 打 `v6.9.0` tag（当前 `main` 停 `v6.1.1` 禁推）。

## 已拍板决策与避坑（勿推翻）
- 第 0 楼跳过自动整理、首轮正式回复自动并入（`openingDoneKey` 须在 `readOps()` 保留）；`MESSAGE_SWIPED` 防抖 `1600ms`。
- 助手三档权限均为代码级硬拦截（含 `create` 档 `+` 撞同名拦截）；v2 关系读 `relItems(base)`；UI 应用透传 `data-sig` 防并发覆盖；`09-panel.css` 禁反引号与反斜杠；`main` 禁推。
