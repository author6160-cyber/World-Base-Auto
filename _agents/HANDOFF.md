# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：**T-010（v6.16.0）** 用户输入新增 `【设定：…】`（多行支持 + 主/副 API 权威直通闭环 + 防丢剥离保险）并将 `【剧情】`/`【设定】` 双按钮融入原生快速回复栏 `#qr--bar`
- **当前状态**：**READY_FOR_REVIEW · T-010（Round 2，待重模型 Planner 复验）**；版本 `6.16.0`
- **最近更新**：2026-12-31

## 已完成（关键里程碑）
- `2ee3a50` → `a8da71f`：三期演进（v6.13.0–v6.15.0，T-007/T-008/T-009）全线验收通过（`APPROVED`）
- `62aa2e6`：T-010 Round 1 主体落地（v6.16.0）
- `c883103`：Planner Round 1 验收指出 3 项缺陷（`CHANGES_REQUESTED`）
- 本轮：Worker 完成 Round 1 review 全部 3 项修复（JSON 字符串 `sjda_ops`、封存 `basis` 防复活、`MO` 剪枝与 `onChat` 兜底）并补齐 3 条回归断言（`test-extension.mjs` 113/0）

## 下一步最小动作（Next Action）
1. 重模型 Planner 拉齐 `origin/dev`，复验 `_agents/handoff/report.md` 与 `index.js` / `_test/test-extension.mjs` 增量 diff，通过则更新 `review.md` 为 `APPROVED` 并置 `DONE`。

## 已拍板决策与避坑（勿推翻）
- 副 API 落库采用**方案 A**（忠实结构化落库、不擅自脑补，缺必填写「不详」，除非作者明示“其余自补”）；`【设定：…】` 与 `【剧情：…】` 均原生支持多行、多块与嵌套括号。
- 历史 `【设定：…】` 剥离须先兼容 JSON 字符串读取 `sjda_ops`，并校验 `patches`（`!p.worldOff`）或已封存基线（`j < basisN && j <= maxRecIdx`）；双按钮优先嵌入可见 `#qr--bar` 同排并剪枝 `#nonQRFormItems`。
- 红线：全仓纯 LF；不动世界书 `books/` 与禁止清单文件；严禁对 `dev` force-push；`main` 禁推。
