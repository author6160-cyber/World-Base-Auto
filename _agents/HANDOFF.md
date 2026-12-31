# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：**T-011（v6.17.0）** 机构 vs 地理防误建四重防线（主/副 API+助手+拆解提示词 + 报错标明分类 + 反馈卡「移至势力组织并重试」+ 本地体检扫存量误建）
- **当前状态**：**READY_FOR_DEV · T-011（Round 1，待轻模型 Worker 接单开发）**；当前已落地 `6.16.0` → 目标 `6.17.0`
- **最近更新**：2026-12-31

## 已完成（近期里程碑）
- `b936ba3` → `904e674`：**T-010（v6.16.0）** 用户输入 `【设定：…】` 双端闭环 + `#qr--bar` 双按钮融合（`APPROVED / DONE`）
- 本轮：针对第 29 楼实测反馈（`霍金斯中学` 误建进 `地理环境` 导致 `隶属` 拦截），Planner 完成 T-011 归档方案与任务单

## 下一步最小动作（Next Action）
1. 轻模型 Worker 拉齐 `origin/dev`，读取 `_agents/handoff/plan.md` 与归档方案，按 Step 1–5 落地 v6.17.0（`00-header.js` / `books/frag/03-写入格式.md` / `01-schema.js` / `02-store.js` / `04-story-inject.js` / `07-ui-pages.js` / `08-maint.js` / `10-subapi.js` / `11-sheets-export.js` / `12-we-engine.js`）。
2. 先跑 `node books/build.mjs` 再跑 `node ext/build-ext.mjs`，全量跑 `test-worldbook` / `test-cats` / `test-drift` / `test-ops-tools` / `test-v2` 等测试通过后写 `report.md` 并推送 `checkpoint` 交回验收。

## 已拍板决策与避坑（勿推翻）
- 绝不放宽 `REL_DEFS.affil` 到 `地理环境`，也绝不对 `+ 地理环境` 做硬拦截；`books/frag/03-写入格式.md` 严禁 ASCII 双引号且必须与 `01-schema.js` `CAT_DEFAULT_PROMPTS` 逐字一致。
- 红线：全仓纯 LF；`09-panel.css` 禁反引号/反斜杠；严禁对 `dev` force-push；`main` 禁推。
