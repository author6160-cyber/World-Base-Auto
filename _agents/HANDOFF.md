# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：**T-010（v6.16.0）** 用户输入新增 `【设定：…】`（多行支持 + 主/副 API 权威直通闭环 + 防丢剥离保险）并将 `【剧情】`/`【设定】` 双按钮融入原生快速回复栏 `#qr--bar`
- **当前状态**：**READY_FOR_DEV · T-010（Round 1，待轻模型 Worker 接单开发）**；当前已落地版本 `6.15.0` → 目标 `6.16.0`
- **最近更新**：2026-12-31

## 已完成（关键里程碑）
- `2ee3a50` → `a8da71f`：三期演进（v6.13.0–v6.15.0，T-007/T-008/T-009）全线验收通过（`APPROVED`）
- 本轮：Planner 完成 T-010 方案归档（`_docs/方案-v6.16.0-用户输入设定标签与原生快速回复栏融合.md`）与执行任务单（`_agents/handoff/plan.md`）

## 下一步最小动作（Next Action）
1. 轻模型 Worker 执行 `node _agents/scripts/relay.mjs status` 对齐 `origin/dev`，读取 `_agents/handoff/plan.md` 与归档方案，按 Step 1–5 落地 v6.16.0（`00-header.js` / `index.js` / `style.css` / `04-story-inject.js` / `05-ui-core.js` / `07-ui-pages.js` / `10-subapi.js` + 构建与单测）。
2. 全量验证命令：`node ext/build-ext.mjs --check`、`node books/build.mjs --check`、`node _test/test-drift.mjs` 与 `for f in _test/test-*.mjs; do node "$f" || exit 1; done`，全部 0 失败后写 `report.md` 并推送 `checkpoint` 交回 Planner 验收。

## 已拍板决策与避坑（勿推翻）
- 副 API 落库采用**方案 A**（忠实结构化落库、不擅自脑补，缺必填写「不详」，除非作者明示“其余自补”）；`【设定：…】` 与 `【剧情：…】` 均原生支持多行、多块与嵌套括号。
- 历史 `【设定：…】` 剥离须先校验对应 AI 楼层已成功落库（`sjda_ops.patches[key]` 存在且 `!p.worldOff`）；`【剧情】` 与 `【设定】` 两颗按钮紧邻并排，优先嵌入可见 `#qr--bar` 同排并挂轻量自愈 Observer。
- 红线：全仓纯 LF；不动世界书 `books/` 与禁止清单文件；严禁对 `dev` force-push；`main` 禁推。
