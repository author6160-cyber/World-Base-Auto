# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：**T-011（v6.17.0）** 机构 vs 地理防误建四重防线、报错标明分类与一键无损迁移
- **当前状态**：**CHANGES_REQUESTED · T-011（Round 2，待轻模型 Worker 按 `review.md` 修复 3 项问题）**；`VERSION` / `manifest.json` = `6.17.0`
- **最近更新**：2026-12-31

## 已完成（关键里程碑）
- `181034d`：T-011 规划；`d697137`：Worker Round 1 主体落地（20 文件，核心测试全绿）
- 本轮：Planner Round 1 验收发现 3 项缺陷（1 P0 + 1 P1 + 1 P2），已写入 `_agents/handoff/review.md`

## 下一步最小动作（Next Action）
1. 轻模型 Worker 拉齐 `origin/dev`，按 `_agents/handoff/review.md` 修复 3 项：`02-store.js:1296` 将未定义的 `uid('c')` 改为 `newId('cat|势力组织')`、`07-ui-pages.js:940-952` 复用 `weRelResolve` 支持 `<user>` 与地理路径、`07-ui-pages.js:969` & `08-maint.js:831` 深拷贝 `readBase()` 防污染缓存。
2. 在 `_test/test-v2.mjs` 补 2 条断言，重跑 `node ext/build-ext.mjs` 与全量校验后写 `report.md` 推送 `checkpoint` 交回复验。

## 已拍板决策与避坑（勿推翻）
- 绝不放宽 `REL_DEFS.affil`；`books/frag/03-写入格式.md` 严禁 ASCII 双引号；分类 ID 工厂统一用 `newId('cat|...')`。
- 红线：全仓纯 LF；`09-panel.css` 禁反引号/反斜杠；严禁对 `dev` force-push；`main` 禁推。
