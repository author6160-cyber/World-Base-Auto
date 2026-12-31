# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：**T-010（v6.16.0）** 用户输入新增 `【设定：…】` 主/副 API 双端闭环与原生快速回复栏 `#qr--bar` 融合
- **当前状态**：**CHANGES_REQUESTED · T-010（Round 2，待轻模型 Worker 按 `review.md` 修复 3 项问题）**；`VERSION` / `manifest.json` = `6.16.0`
- **最近更新**：2026-12-31

## 已完成（关键里程碑）
- `b936ba3`：T-010 方案归档与规划；`62aa2e6`：Worker Round 1 主体落地（15 文件，全量校验通过）
- 本轮：Planner Round 1 验收发现 3 项缺陷（1 P0 + 1 P1 + 1 P2），已写入 `_agents/handoff/review.md`

## 下一步最小动作（Next Action）
1. 轻模型 Worker 同步 `origin/dev`，读取 `_agents/handoff/review.md` 修复 3 项问题：`index.js:1438-1441` 解析字符串形态 `sjda_ops`、`index.js:1446-1454` 处理 `weMarkBasis` 清空 `patches` 后封存基线判定、`index.js:1790-1799` 过滤 `#nonQRFormItems` 高频变更 + `onChat` 补 `syncPlotQuickBar()`。
2. 在 `_test/test-extension.mjs` 补齐 JSON 字符串 `sjda_ops`、`basis` 封存与初始空 `basis` 回归断言，跑完 `ext/build-ext.mjs --check`、`test-drift.mjs`、`test-extension.mjs`（带 jsdom）与 `test-v2.mjs` 后提交推送交回复验。

## 已拍板决策与避坑（勿推翻）
- `chatMetadata.sjda_ops` 真机为 `JSON.stringify` 字符串（`kvSlot.write`），扩展层读取必兼容 `string` 与 `object`。
- 红线：全仓纯 LF；不动世界书 `books/` 与禁止清单文件；严禁对 `dev` force-push；`main` 禁推。
